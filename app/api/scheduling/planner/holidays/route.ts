import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { hasMinRole } from '@/lib/permissions';

/**
 * Yearly holiday RULES + one-year adjustments for /admin/semester-setup (admin only).
 *   GET      { ready, rules, adjustments }  (active rows only)
 *   POST     { kind: 'rule', label, rule_type, month, day?|weekday?+nth?, include_next_day? }
 *            { kind: 'adjustment', rule_id, year, part?, action: 'off'|'move', moved_to? }
 *   PUT      { kind: 'rule', id, ...rule fields }   (switch off = is_active false)
 *   DELETE   ?kind=rule|adjustment&id=...  ARCHIVES (is_active = false); never hard-deletes
 * Tables: pmi_holiday_rules, pmi_holiday_adjustments (migration 20261214).
 * Until they exist, GET answers ready: false and writes say so plainly.
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const RULES = 'pmi_holiday_rules';
const ADJ = 'pmi_holiday_adjustments';
const RULE_COLS = 'id, label, rule_type, month, day, weekday, nth, include_next_day, is_active';
const ADJ_COLS = 'id, rule_id, year, part, action, moved_to, note, is_active';

function missingTable(err: { code?: string; message?: string } | null): boolean {
  return !!err && (err.code === '42P01' || err.code === 'PGRST205' || /does not exist|schema cache/i.test(err.message ?? ''));
}

async function adminOr403() {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return { res: auth } as const;
  if (!hasMinRole(auth.user.role, 'admin')) {
    return { res: NextResponse.json({ error: 'Access denied' }, { status: 403 }) } as const;
  }
  return { auth } as const;
}

const NOT_READY = NextResponse.json({ error: 'The holiday list has not been set up yet.' }, { status: 409 });

function validateRule(b: Record<string, unknown>) {
  const label = typeof b.label === 'string' ? b.label.trim() : '';
  if (!label) return { error: 'Give the holiday a name, for example "Labor Day".' } as const;
  if (label.length > 120) return { error: 'The name is too long (120 characters).' } as const;
  const type = b.rule_type;
  const month = Number(b.month);
  if (!Number.isInteger(month) || month < 1 || month > 12) return { error: 'Pick a month.' } as const;
  const include_next_day = b.include_next_day === true;
  if (type === 'fixed') {
    const day = Number(b.day);
    if (!Number.isInteger(day) || day < 1 || day > 31) return { error: 'Pick a day of the month.' } as const;
    return { value: { label, rule_type: 'fixed', month, day, weekday: null, nth: null, include_next_day } } as const;
  }
  const weekday = Number(b.weekday);
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) return { error: 'Pick a weekday.' } as const;
  if (type === 'nth_weekday') {
    const nth = Number(b.nth);
    if (!Number.isInteger(nth) || nth < 1 || nth > 5) return { error: 'Pick which one (1st to 5th).' } as const;
    return { value: { label, rule_type: 'nth_weekday', month, day: null, weekday, nth, include_next_day } } as const;
  }
  if (type === 'last_weekday') {
    return { value: { label, rule_type: 'last_weekday', month, day: null, weekday, nth: null, include_next_day } } as const;
  }
  return { error: 'Pick how the date works out (fixed date, nth weekday, or last weekday).' } as const;
}

export async function GET() {
  try {
    const gate = await adminOr403();
    if ('res' in gate) return gate.res;
    const supabase = getSupabaseAdmin();
    const { data: rules, error } = await supabase.from(RULES).select(RULE_COLS).eq('is_active', true).order('month').order('label');
    if (missingTable(error)) return NextResponse.json({ ready: false, rules: [], adjustments: [] });
    if (error) throw error;
    const { data: adjustments, error: aErr } = await supabase.from(ADJ).select(ADJ_COLS).eq('is_active', true).order('year');
    if (missingTable(aErr)) return NextResponse.json({ ready: false, rules: [], adjustments: [] });
    if (aErr) throw aErr;
    return NextResponse.json({ ready: true, rules: rules ?? [], adjustments: adjustments ?? [] });
  } catch (err: unknown) {
    console.error('Holidays GET error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unknown error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const gate = await adminOr403();
    if ('res' in gate) return gate.res;
    const body = await request.json();
    const supabase = getSupabaseAdmin();
    if (body.kind === 'adjustment') {
      const year = Number(body.year);
      const action = body.action;
      const part = body.part === 'next_day' ? 'next_day' : 'day';
      if (typeof body.rule_id !== 'string' || !body.rule_id) return NextResponse.json({ error: 'rule_id is required' }, { status: 400 });
      if (!Number.isInteger(year) || year < 2000 || year > 2100) return NextResponse.json({ error: 'Pick a year.' }, { status: 400 });
      if (action !== 'off' && action !== 'move') return NextResponse.json({ error: 'Choose switch off or move.' }, { status: 400 });
      if (action === 'move' && !(typeof body.moved_to === 'string' && DATE.test(body.moved_to))) {
        return NextResponse.json({ error: 'Pick the date to move it to.' }, { status: 400 });
      }
      // One live adjustment per holiday part per year: archive the old one, then add the new one.
      const { error: archErr } = await supabase
        .from(ADJ)
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq('rule_id', body.rule_id).eq('year', year).eq('part', part).eq('is_active', true);
      if (missingTable(archErr)) return NOT_READY;
      if (archErr) throw archErr;
      const { data, error } = await supabase
        .from(ADJ)
        .insert({
          rule_id: body.rule_id, year, part, action,
          moved_to: action === 'move' ? body.moved_to : null,
          note: typeof body.note === 'string' ? body.note.slice(0, 300) : null,
          created_by: gate.auth.user.email ?? null,
        })
        .select(ADJ_COLS)
        .single();
      if (missingTable(error)) return NOT_READY;
      if (error) throw error;
      return NextResponse.json({ adjustment: data }, { status: 201 });
    }
    const v = validateRule(body);
    if ('error' in v) return NextResponse.json({ error: v.error }, { status: 400 });
    const { data, error } = await supabase
      .from(RULES)
      .insert({ ...v.value, created_by: gate.auth.user.email ?? null })
      .select(RULE_COLS)
      .single();
    if (missingTable(error)) return NOT_READY;
    if (error) throw error;
    return NextResponse.json({ rule: data }, { status: 201 });
  } catch (err: unknown) {
    console.error('Holidays POST error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unknown error' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const gate = await adminOr403();
    if ('res' in gate) return gate.res;
    const body = await request.json();
    if (typeof body.id !== 'string' || !body.id) return NextResponse.json({ error: 'id is required' }, { status: 400 });
    const supabase = getSupabaseAdmin();
    // Switch a rule on or off without touching its other fields.
    if (typeof body.is_active === 'boolean' && body.label === undefined) {
      const { data, error } = await supabase
        .from(RULES).update({ is_active: body.is_active, updated_at: new Date().toISOString() })
        .eq('id', body.id).select(RULE_COLS).maybeSingle();
      if (missingTable(error)) return NOT_READY;
      if (error) throw error;
      if (!data) return NextResponse.json({ error: 'That holiday was not found.' }, { status: 404 });
      return NextResponse.json({ rule: data });
    }
    const v = validateRule(body);
    if ('error' in v) return NextResponse.json({ error: v.error }, { status: 400 });
    const { data, error } = await supabase
      .from(RULES).update({ ...v.value, updated_at: new Date().toISOString() })
      .eq('id', body.id).select(RULE_COLS).maybeSingle();
    if (missingTable(error)) return NOT_READY;
    if (error) throw error;
    if (!data) return NextResponse.json({ error: 'That holiday was not found.' }, { status: 404 });
    return NextResponse.json({ rule: data });
  } catch (err: unknown) {
    console.error('Holidays PUT error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unknown error' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const gate = await adminOr403();
    if ('res' in gate) return gate.res;
    const sp = new URL(request.url).searchParams;
    const id = sp.get('id');
    const table = sp.get('kind') === 'adjustment' ? ADJ : RULES;
    if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 });
    // Archive, never delete.
    const { data, error } = await getSupabaseAdmin()
      .from(table).update({ is_active: false, updated_at: new Date().toISOString() })
      .eq('id', id).eq('is_active', true).select('id').maybeSingle();
    if (missingTable(error)) return NOT_READY;
    if (error) throw error;
    if (!data) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    console.error('Holidays DELETE error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unknown error' }, { status: 500 });
  }
}
