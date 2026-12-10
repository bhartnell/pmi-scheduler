import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { hasMinRole } from '@/lib/permissions';

/**
 * School-wide no-class date ranges for /admin/semester-setup (admin only).
 *   GET     active ranges, earliest first
 *   POST    { start_date, end_date, label }
 *   PUT     { id, start_date, end_date, label }
 *   DELETE  ?id=...  ARCHIVES the range (is_active = false); never hard-deletes
 * Table: pmi_no_class_dates (migration 20261210). Until it exists, GET answers
 * ready: false and the write routes say so plainly.
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TABLE = 'pmi_no_class_dates';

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

function validate(body: { start_date?: unknown; end_date?: unknown; label?: unknown }) {
  const start = typeof body.start_date === 'string' ? body.start_date : '';
  const end = typeof body.end_date === 'string' ? body.end_date : '';
  const label = typeof body.label === 'string' ? body.label.trim() : '';
  if (!DATE.test(start) || !DATE.test(end)) return { error: 'Start and end dates are required (YYYY-MM-DD).' } as const;
  if (end < start) return { error: 'The end date is before the start date.' } as const;
  if (!label) return { error: 'Give the range a label, for example "Winter break".' } as const;
  if (label.length > 120) return { error: 'The label is too long (120 characters).' } as const;
  return { value: { start_date: start, end_date: end, label } } as const;
}

export async function GET() {
  try {
    const gate = await adminOr403();
    if ('res' in gate) return gate.res;
    const { data, error } = await getSupabaseAdmin()
      .from(TABLE)
      .select('id, start_date, end_date, label')
      .eq('is_active', true)
      .order('start_date', { ascending: true });
    if (missingTable(error)) return NextResponse.json({ ready: false, ranges: [] });
    if (error) throw error;
    return NextResponse.json({ ready: true, ranges: data ?? [] });
  } catch (err: unknown) {
    console.error('No-class dates GET error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unknown error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const gate = await adminOr403();
    if ('res' in gate) return gate.res;
    const v = validate(await request.json());
    if ('error' in v) return NextResponse.json({ error: v.error }, { status: 400 });
    const { data, error } = await getSupabaseAdmin()
      .from(TABLE)
      .insert({ ...v.value, created_by: gate.auth.user.email ?? null })
      .select('id, start_date, end_date, label')
      .single();
    if (missingTable(error)) {
      return NextResponse.json({ error: 'The no-class dates table has not been set up yet.' }, { status: 409 });
    }
    if (error) throw error;
    return NextResponse.json({ range: data }, { status: 201 });
  } catch (err: unknown) {
    console.error('No-class dates POST error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unknown error' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const gate = await adminOr403();
    if ('res' in gate) return gate.res;
    const body = await request.json();
    if (typeof body.id !== 'string' || !body.id) return NextResponse.json({ error: 'id is required' }, { status: 400 });
    const v = validate(body);
    if ('error' in v) return NextResponse.json({ error: v.error }, { status: 400 });
    const { data, error } = await getSupabaseAdmin()
      .from(TABLE)
      .update({ ...v.value, updated_at: new Date().toISOString() })
      .eq('id', body.id)
      .eq('is_active', true)
      .select('id, start_date, end_date, label')
      .maybeSingle();
    if (missingTable(error)) return NextResponse.json({ error: 'The no-class dates table has not been set up yet.' }, { status: 409 });
    if (error) throw error;
    if (!data) return NextResponse.json({ error: 'That range was not found.' }, { status: 404 });
    return NextResponse.json({ range: data });
  } catch (err: unknown) {
    console.error('No-class dates PUT error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unknown error' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const gate = await adminOr403();
    if ('res' in gate) return gate.res;
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 });
    // Archive, never delete.
    const { data, error } = await getSupabaseAdmin()
      .from(TABLE)
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('is_active', true)
      .select('id')
      .maybeSingle();
    if (missingTable(error)) return NextResponse.json({ error: 'The no-class dates table has not been set up yet.' }, { status: 409 });
    if (error) throw error;
    if (!data) return NextResponse.json({ error: 'That range was not found.' }, { status: 404 });
    return NextResponse.json({ archived: true });
  } catch (err: unknown) {
    console.error('No-class dates DELETE error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unknown error' }, { status: 500 });
  }
}
