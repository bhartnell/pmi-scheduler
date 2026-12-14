import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { hasMinRole } from '@/lib/permissions';
import { mapProgramKey } from '@/lib/program-key';
import { compareTemplate, differencesOf, type RanBlock, type TemplateLine } from '@/lib/template-check';

/**
 * GET /api/scheduling/planner/template-check?program_type=paramedic&semester_number=3
 *       [&compare_cohort_id=<group to compare with>] [&exclude_cohort_id=<the group being set up>]
 *
 * READ-ONLY. Compares a semester's course template (pmi_course_templates)
 * with what past groups really ran (their pmi_schedule_blocks). Writes
 * nothing; the page applies a difference through the existing templates
 * route (POST/PUT /api/scheduling/planner/templates), one row per press.
 *
 * candidates   past groups of the same program that really ran this semester
 *              (half or more of its non-lab courses appear as regular weekly
 *              classes), newest first. The newest is compared unless
 *              compare_cohort_id names another.
 * result       lib/template-check.ts compareTemplate() for the chosen group.
 *
 * Instructors shown are the block's instructor + additional instructor (older
 * groups often have none stored; the screen then shows none, not a guess).
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth();
    if (auth instanceof NextResponse) return auth;
    if (!hasMinRole(auth.user.role, 'admin')) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }
    const q = new URL(request.url).searchParams;
    const programType = mapProgramKey(q.get('program_type'));
    const semesterNumber = Number(q.get('semester_number'));
    if (!programType || !Number.isInteger(semesterNumber) || semesterNumber < 1) {
      return NextResponse.json({ error: 'program_type and semester_number are required' }, { status: 400 });
    }
    const compareId = q.get('compare_cohort_id');
    const excludeId = q.get('exclude_cohort_id');

    const supabase = getSupabaseAdmin();

    const { data: tplRows, error: tErr } = await supabase
      .from('pmi_course_templates')
      .select('id, program_type, semester_number, course_code, course_name, duration_type, day_index, start_time, end_time, block_type, is_online, default_instructor_ids')
      .eq('program_type', programType)
      .eq('semester_number', semesterNumber)
      .order('sort_order')
      .order('day_index');
    if (tErr) throw tErr;
    if (!tplRows || tplRows.length === 0) {
      return NextResponse.json({ template_count: 0, candidates: [], chosen: null, result: null });
    }

    const { data: progRows, error: pErr } = await supabase.from('programs').select('id, abbreviation');
    if (pErr) throw pErr;
    const programIds = (progRows ?? []).filter(p => mapProgramKey(p.abbreviation as string) === programType).map(p => p.id as string);
    if (programIds.length === 0) return NextResponse.json({ template_count: tplRows.length, candidates: [], chosen: null, result: null });

    const { data: cohorts, error: cErr } = await supabase
      .from('cohorts')
      .select('id, cohort_number, is_test, is_external_program, program:programs!cohorts_program_id_fkey(abbreviation)')
      .in('program_id', programIds)
      .eq('is_test', false)
      .eq('is_external_program', false);
    if (cErr) throw cErr;
    const pastCohorts = (cohorts ?? []).filter(c => c.id !== excludeId);
    if (pastCohorts.length === 0) return NextResponse.json({ template_count: tplRows.length, candidates: [], chosen: null, result: null });

    const { data: schedules, error: sErr } = await supabase
      .from('pmi_program_schedules')
      .select('id, cohort_id')
      .in('cohort_id', pastCohorts.map(c => c.id as string));
    if (sErr) throw sErr;
    const cohortOfSchedule = new Map((schedules ?? []).map(s => [s.id as string, s.cohort_id as string]));
    const scheduleIds = [...cohortOfSchedule.keys()];
    if (scheduleIds.length === 0) return NextResponse.json({ template_count: tplRows.length, candidates: [], chosen: null, result: null });

    // All blocks of those schedules, paged (the default row cap is 1000).
    const blockRows: Array<Record<string, unknown>> = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from('pmi_schedule_blocks')
        .select('program_schedule_id, course_name, title, block_type, date, specific_date, start_time, end_time, is_recurring, status, instructor_id, additional_instructor_id')
        .in('program_schedule_id', scheduleIds)
        .order('id')
        .range(from, from + 999);
      if (error) throw error;
      blockRows.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }

    const personIds = new Set<string>();
    for (const b of blockRows) {
      if (b.instructor_id) personIds.add(b.instructor_id as string);
      if (b.additional_instructor_id) personIds.add(b.additional_instructor_id as string);
    }
    for (const t of tplRows) for (const i of (t.default_instructor_ids as string[] | null) ?? []) personIds.add(i);
    const names = new Map<string, string>();
    if (personIds.size > 0) {
      const { data: people, error: uErr } = await supabase.from('lab_users').select('id, name').in('id', [...personIds]);
      if (uErr) throw uErr;
      for (const u of people ?? []) names.set(u.id as string, (u.name as string) ?? '');
    }

    const lines: TemplateLine[] = tplRows.map(t => ({
      id: t.id as string, program_type: t.program_type as string, semester_number: t.semester_number as number | null,
      course_code: t.course_code as string, course_name: t.course_name as string, duration_type: t.duration_type as string | null,
      day_index: t.day_index as number, start_time: t.start_time as string, end_time: t.end_time as string,
      block_type: t.block_type as string | null, is_online: t.is_online as boolean | null,
      instructor_names: (((t.default_instructor_ids as string[] | null) ?? []).map(i => names.get(i)).filter(Boolean)) as string[],
    }));

    const byCohort = new Map<string, RanBlock[]>();
    for (const b of blockRows) {
      const cid = cohortOfSchedule.get(b.program_schedule_id as string);
      if (!cid) continue;
      const who = [b.instructor_id, b.additional_instructor_id].map(i => (i ? names.get(i as string) : undefined)).filter(Boolean) as string[];
      const rb: RanBlock = {
        course_name: (b.course_name as string | null) ?? null, title: (b.title as string | null) ?? null,
        block_type: (b.block_type as string | null) ?? null,
        date: ((b.date as string | null) ?? (b.specific_date as string | null)) ?? null,
        start_time: b.start_time as string, end_time: b.end_time as string,
        is_recurring: (b.is_recurring as boolean | null) ?? null, status: (b.status as string | null) ?? null,
        instructor_names: who,
      };
      byCohort.set(cid, [...(byCohort.get(cid) ?? []), rb]);
    }

    const candidates = pastCohorts
      .map(c => {
        const blocks = byCohort.get(c.id as string) ?? [];
        const r = compareTemplate(lines, blocks);
        const prog = c.program as { abbreviation?: string } | { abbreviation?: string }[] | null;
        const abbr = (Array.isArray(prog) ? prog[0]?.abbreviation : prog?.abbreviation) ?? '';
        const dates = blocks.filter(b => b.date && b.status !== 'cancelled').map(b => b.date as string).sort();
        return {
          cohort_id: c.id as string,
          label: `${abbr} Group ${Math.round(Number(c.cohort_number))}`,
          eligible: r.eligible,
          matched_courses: r.matchedCourses,
          total_courses: r.totalCourses,
          last_date: dates.length ? dates[dates.length - 1] : null,
          result: r,
        };
      })
      .filter(c => c.eligible)
      .sort((a, b) => (b.last_date ?? '').localeCompare(a.last_date ?? ''));

    const chosen = candidates.find(c => c.cohort_id === compareId) ?? candidates[0] ?? null;
    return NextResponse.json({
      template_count: tplRows.length,
      candidates: candidates.map(({ result: _r, ...rest }) => ({ ...rest, difference_count: differencesOf(_r).length })),
      chosen: chosen ? { cohort_id: chosen.cohort_id, label: chosen.label, last_date: chosen.last_date } : null,
      result: chosen ? chosen.result : null,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('Template check error:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
