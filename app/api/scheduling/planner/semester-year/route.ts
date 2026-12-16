import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { hasMinRole } from '@/lib/permissions';

/**
 * GET /api/scheduling/planner/semester-year
 *
 * READ-ONLY. Writes nothing. Everything the "Set up a year" grid on /admin/semester-setup
 * needs to lay out each group's WHOLE timeline (the dates themselves are worked out by the
 * pure rules in lib/semester-year-plan.ts):
 *   terms            every term (pmi_semesters), oldest first
 *   groups           active, non-test, non-archived, non-external groups with their program,
 *                    current semester, recorded stage rows (cohort_semester_stages, every term),
 *                    the weekdays of their most recent schedule, and the terms that already hold
 *                    class days for them
 *   on_ground        per program type, the semester numbers that have at least one on-ground template line
 *   no_class_ranges  active school-wide breaks (pmi_no_class_dates)
 *   holiday_rules / holiday_adjustments  the yearly holidays, read the same way the one-term screen
 *                    reads them, so the grid's week count and projection see a holiday's lost class day
 *
 * Terms are NOT made here. A missing term is made only by the existing route
 * POST /api/scheduling/planner/semesters, which only inserts a new row (a duplicate name is refused)
 * and never changes an existing term.
 */
export async function GET() {
  try {
    const auth = await requireAuth();
    if (auth instanceof NextResponse) return auth;
    if (!hasMinRole(auth.user.role, 'admin')) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }
    const supabase = getSupabaseAdmin();

    const { data: terms, error: tErr } = await supabase
      .from('pmi_semesters')
      .select('id, name, start_date, end_date, is_active')
      .order('start_date', { ascending: true });
    if (tErr) throw tErr;

    const { data: cohortRows, error: cErr } = await supabase
      .from('cohorts')
      .select('id, cohort_number, current_semester, program:programs!cohorts_program_id_fkey(id, abbreviation)')
      .eq('is_active', true)
      .eq('is_test', false)
      .eq('is_archived', false)
      // Graduated groups have no timeline left to set up (read-only filter; the groups are not changed).
      .eq('status', 'active')
      .eq('is_external_program', false)
      .order('cohort_number', { ascending: true });
    if (cErr) throw cErr;
    const ids = (cohortRows ?? []).map(c => c.id as string);
    const none = ['00000000-0000-0000-0000-000000000000'];

    const [stageRes, schedRes, tplRes, ncRes] = await Promise.all([
      supabase
        .from('cohort_semester_stages')
        .select('cohort_id, semester_id, stage_number, start_date, end_date, is_estimate, class_weeks')
        .in('cohort_id', ids.length > 0 ? ids : none),
      supabase
        .from('pmi_program_schedules')
        .select('cohort_id, semester_id, class_days')
        .eq('is_active', true)
        .in('cohort_id', ids.length > 0 ? ids : none),
      supabase.from('pmi_course_templates').select('program_type, semester_number, is_online'),
      supabase.from('pmi_no_class_dates').select('start_date, end_date, label').eq('is_active', true).order('start_date', { ascending: true }),
    ]);
    if (stageRes.error) throw stageRes.error;
    if (schedRes.error) throw schedRes.error;
    if (tplRes.error) throw tplRes.error;
    // A missing no-class table just means no breaks entered yet; any other failure must not look like "none".
    let ranges: Array<{ start_date: string; end_date: string; label: string }> = [];
    let noClassError = false;
    if (ncRes.error) {
      const missing = ncRes.error.code === '42P01' || ncRes.error.code === 'PGRST205' || /does not exist|schema cache/i.test(ncRes.error.message ?? '');
      if (!missing) noClassError = true;
    } else {
      ranges = (ncRes.data ?? []) as typeof ranges;
    }

    // Yearly holidays (read-only, same source as the one-term screen). A missing table = none yet;
    // a failed read is reported so it never looks like "no holidays".
    let holidayRules: unknown[] = [];
    let holidayAdjustments: unknown[] = [];
    let holidaysError = false;
    {
      const { data: hr, error: hrErr } = await supabase
        .from('pmi_holiday_rules')
        .select('id, label, rule_type, month, day, weekday, nth, include_next_day, is_active')
        .eq('is_active', true);
      const { data: ha, error: haErr } = await supabase
        .from('pmi_holiday_adjustments')
        .select('id, rule_id, year, part, action, moved_to, is_active')
        .eq('is_active', true);
      const isMissing = (e: { code?: string; message?: string } | null) =>
        !!e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message ?? ''));
      if (!isMissing(hrErr) && !isMissing(haErr)) {
        if (hrErr || haErr) {
          holidaysError = true;
          console.error('Holiday rules read failed:', hrErr ?? haErr);
        } else {
          holidayRules = hr ?? [];
          holidayAdjustments = ha ?? [];
        }
      }
    }

    const termStart = new Map((terms ?? []).map(t => [t.id as string, t.start_date as string]));
    const groups = (cohortRows ?? []).map(c => {
      const program = Array.isArray(c.program) ? c.program[0] : c.program;
      const id = c.id as string;
      const mine = (schedRes.data ?? []).filter(s => s.cohort_id === id);
      const latest = [...mine].sort((a, b) => ((termStart.get(b.semester_id as string) ?? '') > (termStart.get(a.semester_id as string) ?? '') ? 1 : -1))[0];
      return {
        cohort_id: id,
        cohort_number: Number(c.cohort_number),
        current_semester: (c.current_semester as number | null) ?? null,
        program_abbreviation: (program?.abbreviation as string | null) ?? null,
        stages: (stageRes.data ?? [])
          .filter(s => s.cohort_id === id)
          .map(s => ({
            semester_id: s.semester_id as string,
            stage_number: s.stage_number as number,
            start_date: s.start_date as string,
            end_date: s.end_date as string,
            is_estimate: !!s.is_estimate,
            class_weeks: (s.class_weeks as number | null) ?? null,
          })),
        class_days: (latest?.class_days as number[] | undefined) ?? null,
        terms_with_class_days: mine.map(s => s.semester_id as string),
      };
    });

    const onGround: Record<string, number[]> = {};
    for (const t of tplRes.data ?? []) {
      if (t.is_online || t.semester_number == null) continue;
      const k = String(t.program_type);
      onGround[k] = onGround[k] ?? [];
      if (!onGround[k].includes(t.semester_number as number)) onGround[k].push(t.semester_number as number);
    }

    return NextResponse.json({ terms: terms ?? [], groups, on_ground: onGround, no_class_ranges: ranges, no_class_error: noClassError, holiday_rules: holidayRules, holiday_adjustments: holidayAdjustments, holidays_error: holidaysError });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('Semester year read error:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
