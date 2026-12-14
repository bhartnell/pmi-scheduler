import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { noClassForRange, holidaysInRange, type HolidayRule, type HolidayAdjustment } from '@/lib/holidays';

/**
 * GET ?start=YYYY-MM-DD&end=YYYY-MM-DD  (any signed-in user, read-only)
 * "The no-class days for this date range": hand-entered breaks + yearly
 * holidays (rules + one-year adjustments), from the one shared function in
 * lib/holidays.ts. Schedule views call this to show "No class - <label>".
 * Missing tables just mean none yet.
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function missingTable(err: { code?: string; message?: string } | null): boolean {
  return !!err && (err.code === '42P01' || err.code === 'PGRST205' || /does not exist|schema cache/i.test(err.message ?? ''));
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth();
    if (auth instanceof NextResponse) return auth;
    const sp = new URL(request.url).searchParams;
    const start = sp.get('start') ?? '';
    const end = sp.get('end') ?? '';
    if (!DATE.test(start) || !DATE.test(end) || end < start) {
      return NextResponse.json({ error: 'start and end (YYYY-MM-DD) are required' }, { status: 400 });
    }
    const supabase = getSupabaseAdmin();
    const { data: breaks, error: bErr } = await supabase
      .from('pmi_no_class_dates').select('start_date, end_date, label')
      .eq('is_active', true).lte('start_date', end).gte('end_date', start);
    if (bErr && !missingTable(bErr)) throw bErr;
    const { data: rules, error: rErr } = await supabase
      .from('pmi_holiday_rules')
      .select('id, label, rule_type, month, day, weekday, nth, include_next_day, is_active').eq('is_active', true);
    if (rErr && !missingTable(rErr)) throw rErr;
    const { data: adjustments, error: aErr } = await supabase
      .from('pmi_holiday_adjustments').select('rule_id, year, part, action, moved_to, is_active').eq('is_active', true);
    if (aErr && !missingTable(aErr)) throw aErr;
    const r = (rules ?? []) as HolidayRule[];
    const a = (adjustments ?? []) as HolidayAdjustment[];
    return NextResponse.json({
      ranges: noClassForRange(bErr ? [] : (breaks ?? []), rErr ? [] : r, aErr ? [] : a, start, end),
      holidays: rErr ? [] : holidaysInRange(r, aErr ? [] : a, start, end),
    });
  } catch (err: unknown) {
    console.error('No-class days GET error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unknown error' }, { status: 500 });
  }
}
