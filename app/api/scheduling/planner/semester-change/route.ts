import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { hasMinRole } from '@/lib/permissions';
import { logAuditEvent } from '@/lib/audit';
import { noClassForRange, type HolidayAdjustment, type HolidayRule } from '@/lib/holidays';
import { ownDatesDiff, shiftDate, type NoClassRange } from '@/lib/semester-setup-plan';
import {
  buildChangePlan, firstDayCheck, fridayOfWeek, lastClassDay, oldDaysFromBlocks, summarize, type ChangeAnswer,
} from '@/lib/semester-change-plan';
import { cellWeekLine } from '@/lib/semester-year-cell';

/**
 * "Change a semester" (admin). Moves ONE group's not-started draft semester onto new class days and/or new
 * first/last days, in place. All the matching and the write happen in ONE Postgres function
 * (change_semester_dates, migration 20261217): all or nothing, nothing inserted or deleted, a dry flag that
 * writes nothing. The screen's BEFORE/AFTER and the write come from that same function.
 *
 * GET                          groups that can be changed (id + label)
 * GET ?cohort_id=              that group's terms: saved class days, semester number, dates, counts
 * POST { cohort_id, semester_id, new_week1_days, new_later_days?, first_day, last_day, dry?: true }
 *      dry (default true): returns the function's full answer, writes nothing.
 *      dry: false: the same call for real. Refused (nothing written) with the reasons if anything a person did
 *      would be affected.
 * POST { ..., record_only: true, first_day, last_day }   a term with no class days: saves its dates only.
 * POST { ..., suggest: true }  writes nothing and does not call the function: answers with the suggested last day, the
 *      class-week line the year grid shows, and whether the first day is the right weekday (see first_day_ok).
 * The first day must be the earliest class weekday of week 1 for the new days (else 400 with suggested_first_day).
 * The OLD class days are always read from the database here, never taken from the page.
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/;

async function adminOr403() {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return { res: auth } as const;
  if (!hasMinRole(auth.user.role, 'admin')) {
    return { res: NextResponse.json({ error: 'Access denied' }, { status: 403 }) } as const;
  }
  return { auth } as const;
}

const sortedUnique = (xs: unknown[]): number[] =>
  Array.from(new Set(xs.filter((x): x is number => Number.isInteger(x)))).sort((a, b) => a - b);

export async function GET(request: NextRequest) {
  try {
    const gate = await adminOr403();
    if ('res' in gate) return gate.res;
    const supabase = getSupabaseAdmin();
    const cohortId = new URL(request.url).searchParams.get('cohort_id');

    if (!cohortId) {
      const { data, error } = await supabase
        .from('cohorts')
        .select('id, cohort_number, current_semester, program:programs!cohorts_program_id_fkey(abbreviation)')
        .eq('is_active', true)
        .eq('is_test', false)
        .eq('is_archived', false)
        .eq('is_external_program', false)
        .order('cohort_number', { ascending: true });
      if (error) throw error;
      const groups = (data ?? []).map(c => {
        const p = c.program as { abbreviation?: string } | { abbreviation?: string }[] | null;
        const abbr = (Array.isArray(p) ? p[0]?.abbreviation : p?.abbreviation) ?? '';
        return { cohort_id: c.id as string, label: `${abbr} Group ${c.cohort_number}`.trim(), current_semester: c.current_semester as number | null };
      });
      return NextResponse.json({ groups });
    }

    const [schedRes, stageRes, semRes] = await Promise.all([
      supabase.from('pmi_program_schedules').select('id, semester_id, class_days').eq('cohort_id', cohortId).eq('is_active', true),
      supabase.from('cohort_semester_stages').select('semester_id, stage_number, start_date, end_date, has_class_days').eq('cohort_id', cohortId).order('stage_number'),
      supabase.from('pmi_semesters').select('id, name, start_date, end_date').order('start_date'),
    ]);
    for (const r of [schedRes, stageRes, semRes]) if (r.error) throw r.error;
    const sems = new Map((semRes.data ?? []).map(s => [s.id as string, s]));
    const today = new Date(Date.now() - 8 * 3600 * 1000).toISOString().slice(0, 10); // Pacific, close enough for a label; the function decides for real
    const terms = [];
    for (const st of stageRes.data ?? []) {
      const sched = (schedRes.data ?? []).find(s => s.semester_id === st.semester_id);
      let blockCount = 0;
      let firstClass: string | null = null;
      let lastClass: string | null = null;
      let labCount = 0;
      let publishedCount = 0;
      let cancelledCount = 0;
      if (sched) {
        const { data: bl, error: bErr } = await supabase
          .from('pmi_schedule_blocks').select('date, status').eq('program_schedule_id', sched.id).limit(5000);
        if (bErr) throw bErr;
        const live = (bl ?? []).filter(b => b.status !== 'cancelled' && b.date);
        blockCount = (bl ?? []).length;
        publishedCount = live.filter(b => b.status && b.status !== 'draft').length;
        cancelledCount = (bl ?? []).filter(b => b.status === 'cancelled').length;
        const ds = live.map(b => b.date as string).sort();
        firstClass = ds[0] ?? null;
        lastClass = ds[ds.length - 1] ?? null;
        const { count } = await supabase
          .from('lab_days').select('id', { count: 'exact', head: true })
          .eq('cohort_id', cohortId).eq('semester', st.stage_number).eq('is_archived', false);
        labCount = count ?? 0;
      }
      const sem = sems.get(st.semester_id as string);
      terms.push({
        semester_id: st.semester_id as string,
        term_name: (sem?.name as string | undefined) ?? 'Term',
        stage_number: st.stage_number as number,
        start_date: st.start_date as string,
        end_date: st.end_date as string,
        schedule_id: (sched?.id as string | undefined) ?? null,
        class_days: sched ? sortedUnique(sched.class_days as number[]) : [],
        has_class_days: !!sched,
        block_count: blockCount,
        first_class_day: firstClass,
        last_class_day: lastClass,
        lab_day_count: labCount,
        published_count: publishedCount,
        cancelled_count: cancelledCount,
        started: (firstClass ?? st.start_date) <= today,
      });
    }
    return NextResponse.json({ terms });
  } catch (err: unknown) {
    console.error('semester-change GET error:', err);
    return NextResponse.json({ error: 'Could not read this group.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const gate = await adminOr403();
    if ('res' in gate) return gate.res;
    const { user } = gate.auth;
    const body = await request.json();
    const cohortId = String(body?.cohort_id ?? '');
    const semesterId = String(body?.semester_id ?? '');
    const dry = body?.dry !== false;
    const suggest = body?.suggest === true;
    const recordOnly = body?.record_only === true;
    const firstDay = String(body?.first_day ?? '');
    const lastDay = String(body?.last_day ?? '');
    if (!cohortId || !semesterId) return NextResponse.json({ error: 'Pick a group and a term.' }, { status: 400 });
    if (!DATE.test(firstDay) || !DATE.test(lastDay) || lastDay < firstDay) {
      return NextResponse.json({ error: 'Give a first day and a last day (the last day not before the first).' }, { status: 400 });
    }
    const newWeek1 = sortedUnique(Array.isArray(body?.new_week1_days) ? body.new_week1_days : []).filter(d => d >= 0 && d <= 6);
    const newLater = sortedUnique(Array.isArray(body?.new_later_days) ? body.new_later_days : []).filter(d => d >= 0 && d <= 6);
    if (!recordOnly && newWeek1.length === 0) {
      return NextResponse.json({ error: 'Pick at least one class day.' }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const { data: cohort, error: cErr } = await supabase.from('cohorts').select('id, is_test').eq('id', cohortId).maybeSingle();
    if (cErr) throw cErr;
    if (!cohort) return NextResponse.json({ error: 'That group was not found.' }, { status: 404 });

    const [stageRes, semRes] = await Promise.all([
      supabase.from('cohort_semester_stages').select('stage_number').eq('cohort_id', cohortId).eq('semester_id', semesterId).maybeSingle(),
      supabase.from('pmi_semesters').select('start_date, end_date').eq('id', semesterId).maybeSingle(),
    ]);
    if (stageRes.error) throw stageRes.error;
    if (semRes.error) throw semRes.error;
    const stageNumber = stageRes.data?.stage_number as number | undefined;
    if (!stageNumber) {
      return NextResponse.json({ error: 'No semester number is recorded for this group in this term, so nothing was changed.' }, { status: 409 });
    }
    if (!semRes.data) return NextResponse.json({ error: 'That term was not found.' }, { status: 404 });

    // OLD class days: always read here from what is saved, never from the page. Week 1 = the SAVED class days in order;
    // later weeks = the weekdays the blocks of week 2 on are really on; every block weekday must be one of the saved days.
    let oldWeek1: number[] = [];
    let oldLater: number[] = [];
    if (!recordOnly) {
      const { data: sched, error: sErr } = await supabase
        .from('pmi_program_schedules').select('id, class_days').eq('cohort_id', cohortId).eq('semester_id', semesterId).eq('is_active', true).maybeSingle();
      if (sErr) throw sErr;
      if (!sched) return NextResponse.json({ error: 'This group has no class days in this term, so there is nothing to move.' }, { status: 409 });
      const { data: bl, error: bErr } = await supabase
        .from('pmi_schedule_blocks').select('day_of_week, week_number').eq('program_schedule_id', sched.id).limit(5000);
      if (bErr) throw bErr;
      const old = oldDaysFromBlocks(sortedUnique((sched.class_days as number[]) ?? []), (bl ?? []) as Array<{ week_number: number | null; day_of_week: number | null }>);
      if (!old.ok) return NextResponse.json({ error: old.error }, { status: 409 });
      oldWeek1 = old.week1;
      oldLater = old.later;
    }

    // The first day must be day 1 of the new week 1 (else week 1 is scrambled). `suggest` only reports it.
    const firstCheck = recordOnly ? null : firstDayCheck(firstDay, newWeek1);
    if (firstCheck && !firstCheck.ok && !suggest) {
      const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      return NextResponse.json({
        error: `The first day must be a ${names[firstCheck.expectedWeekday ?? 1]} for these class days (the first class day of the week). Use ${firstCheck.suggested}. Nothing was changed.`,
        suggested_first_day: firstCheck.suggested,
      }, { status: 400 });
    }

    // No-class days for the new window: breaks + yearly holidays, the same shared function the set-up screen uses.
    const windowEnd = shiftDate(firstDay, 7 * 30);
    const [ncRes, hrRes, haRes] = await Promise.all([
      supabase.from('pmi_no_class_dates').select('start_date, end_date, label').eq('is_active', true),
      supabase.from('pmi_holiday_rules').select('id, label, rule_type, month, day, weekday, nth, include_next_day, is_active').eq('is_active', true),
      supabase.from('pmi_holiday_adjustments').select('id, rule_id, year, part, action, moved_to, is_active').eq('is_active', true),
    ]);
    for (const r of [ncRes, hrRes, haRes]) if (r.error) throw r.error;
    const ranges = noClassForRange(
      (ncRes.data ?? []) as Array<{ start_date: string; end_date: string; label?: string | null }>,
      (hrRes.data ?? []) as unknown as HolidayRule[],
      (haRes.data ?? []) as unknown as HolidayAdjustment[],
      firstDay, windowEnd,
    ) as NoClassRange[];

    const own = ownDatesDiff(semRes.data.start_date as string, semRes.data.end_date as string, firstDay, lastDay).isOwn;
    const plan = buildChangePlan({
      oldWeek1Days: oldWeek1, oldLaterDays: oldLater,
      newWeek1Days: newWeek1, newLaterDays: newLater,
      firstDay, lastDay, ranges, ownDates: own, recordOnly,
    });

    // The same class-week line and suggested end the year grid shows (cellWeekLine), worked out from the corrected first day.
    const firstForLine = firstCheck && !firstCheck.ok && firstCheck.suggested ? firstCheck.suggested : firstDay;
    const newLaterForLine = newLater.length > 0 ? newLater : newWeek1;
    const line = recordOnly
      ? null
      : cellWeekLine({ first: firstForLine, last: lastDay, days: newWeek1, laterDays: newLaterForLine, ranges: ranges as NoClassRange[], prevEnd: null, weeksOff: 0 });
    const suggestedLast = recordOnly ? fridayOfWeek(firstDay) : (line?.suggestedEnd ?? null);
    const extra = {
      first_day_ok: firstCheck ? firstCheck.ok : true,
      suggested_first_day: firstCheck && !firstCheck.ok ? firstCheck.suggested : null,
      suggested_last_day: suggestedLast,
      week_line: line ? { text: line.countText, ok: line.ok, no_class_weeks: line.noClassWeeksText, holidays: line.holidayText } : null,
      plan_last_class_day: recordOnly ? null : lastClassDay(plan.cells),
    };
    if (suggest) return NextResponse.json({ suggest: true, ...extra });

    const call = async (isDry: boolean) => {
      const { data, error } = await supabase.rpc('change_semester_dates', {
        p_cohort_id: cohortId, p_semester_id: semesterId, p_stage_number: stageNumber, p_plan: plan,
        p_by: user.email, p_dry: isDry,
      });
      if (error) {
        if (error.code === 'PGRST202' || error.code === '42883') {
          const e = new Error('not_installed');
          throw e;
        }
        throw error;
      }
      return data as ChangeAnswer;
    };

    let answer = await call(true);
    // A lab day whose class day lands on a no-class date is ARCHIVED on that date (never deleted); the AFTER box says so.
    if (!dry && answer.ok) answer = await call(false);

    if (!dry && answer.ok) {
      await logAuditEvent({
        user: { id: user.id, email: user.email, role: user.role },
        action: 'update',
        resourceType: 'cohort',
        resourceId: cohortId,
        resourceDescription: `changed semester ${stageNumber}: ${firstDay} to ${lastDay}`,
        metadata: { kind: 'semester_change', semester_id: semesterId, batch_id: answer.batch_id, summary: summarize(answer) },
      });
    }
    return NextResponse.json({
      ...answer,
      ...extra,
      stage_number: stageNumber,
      old_class_days: { week1: oldWeek1, later: oldLater },
      new_class_days: plan.new_class_days,
      saved: !dry && answer.ok,
    }, { status: !dry && !answer.ok ? 409 : 200 });
  } catch (err: unknown) {
    if (err instanceof Error && err.message === 'not_installed') {
      return NextResponse.json({ error: 'Change a semester is not switched on yet (its database step has not been applied). Nothing was changed.' }, { status: 503 });
    }
    console.error('semester-change POST error:', err);
    return NextResponse.json({ error: 'Could not change this semester. Nothing was changed.' }, { status: 500 });
  }
}
