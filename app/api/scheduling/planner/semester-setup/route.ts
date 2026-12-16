import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { hasMinRole } from '@/lib/permissions';
import { blockMatchesCourse, courseMatchFilterParts, templateInstructorIds } from '@/lib/template-instructors';
import { todayPacific } from '@/lib/lab-day-event-replan';

/**
 * GET /api/scheduling/planner/semester-setup?semester_id=...
 *
 * READ-ONLY context for /admin/semester-setup. Writes nothing. Everything
 * the page shows as a helper line or default comes from here and from real
 * rows; no date is invented.
 *
 * Returns:
 *   semesters            every semester (for resolving which one a date lands in)
 *   semester             the one being set up
 *   previous_last_class_day   latest class date among non-test groups in the
 *                        semester that ends just before this one starts
 *   last_year            first/last class date of the semester that started
 *                        about a year before this one, when blocks exist
 *   groups               active, non-test, non-external, non-archived groups
 *                        with program, current semester, and what this
 *                        semester already holds for them
 *   groups[].stages / stage_here   the group's cohort_semester_stages rows (every term) and the one for this term
 *   stages_ready         false when the stage table could not be read (the page then says so)
 *   all_group_numbers    program + number of EVERY non-test group (inactive and archived included)
 *   templates            course template rows (for the date preview), with default_instructor_ids
 *                        and block_type / start_time / end_time (lab block lines for BUILD C)
 *   lab_templates        lab_day_templates rows with station counts (for "Also place labs")
 *   program_rosters      count of program_default_instructors rows per program abbreviation (upper-cased, the same match syncLabDayEvent uses), for the lab preview's calendar line
 *   instructors          id + name of those default instructors
 *   no_class_ranges      active school-wide no-class date ranges (pmi_no_class_dates), no_class_ready false until that table exists, no_class_error true when the read failed for any other reason
 *
 * Writes go through the existing routes (cohorts, planner/programs,
 * planner/semesters/[id], planner/generate); this route adds none.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth();
    if (auth instanceof NextResponse) return auth;
    if (!hasMinRole(auth.user.role, 'admin')) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }

    const supabase = getSupabaseAdmin();
    const { data: semesters, error: sErr } = await supabase
      .from('pmi_semesters')
      .select('id, name, start_date, end_date, is_active')
      .order('start_date', { ascending: true });
    if (sErr) throw sErr;
    const all = semesters ?? [];

    const wanted = new URL(request.url).searchParams.get('semester_id');
    // Default: the next semester that has no program schedules yet.
    let semester = wanted ? all.find(s => s.id === wanted) : undefined;
    if (!semester) {
      const { data: used } = await supabase.from('pmi_program_schedules').select('semester_id').eq('is_active', true);
      const usedIds = new Set((used ?? []).map(r => r.semester_id as string));
      semester = all.find(s => s.is_active && !usedIds.has(s.id)) ?? all[all.length - 1];
    }
    if (!semester) return NextResponse.json({ error: 'No semesters on file' }, { status: 404 });

    // Groups.
    const { data: cohortRows, error: cErr } = await supabase
      .from('cohorts')
      .select(
        'id, cohort_number, current_semester, is_active, is_test, is_archived, is_external_program, status, program:programs!cohorts_program_id_fkey(id, name, abbreviation)'
      )
      .eq('is_active', true)
      .eq('is_test', false)
      .eq('is_archived', false)
      .eq('is_external_program', false)
      .order('cohort_number', { ascending: true });
    if (cErr) throw cErr;

    const cohortIds = (cohortRows ?? []).map(c => c.id as string);
    const [{ data: schedules }, { data: overrides }] = await Promise.all([
      supabase
        .from('pmi_program_schedules')
        .select('id, cohort_id, class_days')
        .eq('semester_id', semester.id)
        .eq('is_active', true),
      supabase
        .from('cohort_semester_overrides')
        .select('cohort_id, start_date, end_date')
        .eq('semester_id', semester.id),
    ]);

    // Stage rows (group G is semester N in term T): the record each row's semester number comes from.
    const { data: stageData, error: stageErr } = await supabase
      .from('cohort_semester_stages')
      .select('cohort_id, semester_id, stage_number, start_date, end_date, is_estimate')
      .in('cohort_id', cohortIds.length > 0 ? cohortIds : ['00000000-0000-0000-0000-000000000000']);
    const stagesByCohort = new Map<string, Array<{ semester_id: string; stage_number: number; start_date: string; end_date: string; is_estimate: boolean }>>();
    for (const r of stageData ?? []) {
      const list = stagesByCohort.get(r.cohort_id as string) ?? [];
      list.push({
        semester_id: r.semester_id as string,
        stage_number: r.stage_number as number,
        start_date: r.start_date as string,
        end_date: r.end_date as string,
        is_estimate: !!r.is_estimate,
      });
      stagesByCohort.set(r.cohort_id as string, list);
    }

    const scheduleByCohort = new Map((schedules ?? []).map(s => [s.cohort_id as string, s]));
    const overrideByCohort = new Map((overrides ?? []).map(o => [o.cohort_id as string, o]));

    // Existing block counts per program schedule in this semester.
    const scheduleIds = (schedules ?? []).map(s => s.id as string);
    const blockCountBySchedule = new Map<string, number>();
    if (scheduleIds.length > 0) {
      const { data: blocks } = await supabase
        .from('pmi_schedule_blocks')
        .select('program_schedule_id')
        .eq('semester_id', semester.id)
        .in('program_schedule_id', scheduleIds);
      for (const b of blocks ?? []) {
        const id = b.program_schedule_id as string;
        blockCountBySchedule.set(id, (blockCountBySchedule.get(id) ?? 0) + 1);
      }
    }

    const groups = (cohortRows ?? []).map(c => {
      const program = Array.isArray(c.program) ? c.program[0] : c.program;
      const sched = scheduleByCohort.get(c.id as string);
      const ov = overrideByCohort.get(c.id as string);
      return {
        cohort_id: c.id as string,
        cohort_number: Number(c.cohort_number),
        current_semester: (c.current_semester as number | null) ?? null,
        status: c.status as string,
        program_id: program?.id ?? null,
        program_name: program?.name ?? null,
        program_abbreviation: program?.abbreviation ?? null,
        scheduled_here: !!sched,
        class_days: (sched?.class_days as number[] | undefined) ?? null,
        existing_block_count: sched ? blockCountBySchedule.get(sched.id as string) ?? 0 : 0,
        own_start: (ov?.start_date as string | undefined) ?? null,
        own_end: (ov?.end_date as string | undefined) ?? null,
        // The group's own stage rows, every term. The page picks this term's row; null = not recorded.
        stages: stagesByCohort.get(c.id as string) ?? [],
        stage_here: (stagesByCohort.get(c.id as string) ?? []).find(x => x.semester_id === semester.id) ?? null,
      };
    });

    // Every non-test group the programs have ever had, active or not, archived
    // or not. Used only for the next group number and the duplicate check.
    const { data: everyGroup, error: eErr } = await supabase
      .from('cohorts')
      .select('cohort_number, program:programs!cohorts_program_id_fkey(abbreviation)')
      .eq('is_test', false);
    if (eErr) throw eErr;
    const allGroupNumbers = (everyGroup ?? []).map(c => {
      const program = Array.isArray(c.program) ? c.program[0] : c.program;
      return { program_abbreviation: (program?.abbreviation as string | null) ?? null, cohort_number: Number(c.cohort_number) };
    });

    // Previous semester's last class day (non-test groups only).
    const previous = [...all]
      .filter(s => s.end_date < semester!.start_date)
      .sort((a, b) => (a.end_date < b.end_date ? 1 : -1))[0];
    let previousLast: string | null = null;
    if (previous) previousLast = await lastClassDay(supabase, previous.id);

    // Same semester last year: the semester whose start is closest to a year earlier (within 60 days).
    const target = new Date(semester.start_date + 'T00:00:00Z');
    target.setUTCFullYear(target.getUTCFullYear() - 1);
    const lastYearSem = all
      .filter(s => s.id !== semester!.id)
      .map(s => ({ s, d: Math.abs(new Date(s.start_date + 'T00:00:00Z').getTime() - target.getTime()) / 86400000 }))
      .filter(x => x.d <= 60)
      .sort((a, b) => a.d - b.d)[0]?.s;
    let lastYear: { name: string; first: string; last: string } | null = null;
    if (lastYearSem) {
      const last = await lastClassDay(supabase, lastYearSem.id);
      const first = await firstClassDay(supabase, lastYearSem.id);
      if (first && last) lastYear = { name: lastYearSem.name, first, last };
    }

    const { data: templates, error: tErr } = await supabase
      .from('pmi_course_templates')
      .select('program_type, semester_number, course_code, course_name, duration_type, day_index, is_online, default_instructor_ids, default_instructor_id, block_type, start_time, end_time');
    if (tErr) throw tErr;

    // Lab templates (for "Also place labs"): one row per template with its station count.
    const { data: labTplRows, error: ltErr } = await supabase
      .from('lab_day_templates')
      .select('id, program, semester, name, week_number, day_number, category, stations:lab_template_stations(id)')
      .not('program', 'is', null)
      .not('semester', 'is', null);
    if (ltErr) throw ltErr;
    const labTemplates = (labTplRows ?? []).map(t => ({
      id: t.id as string,
      program: t.program as string,
      semester: t.semester as number,
      name: (t.name as string | null) ?? null,
      week_number: (t.week_number as number | null) ?? null,
      day_number: (t.day_number as number | null) ?? null,
      category: (t.category as string | null) ?? null,
      station_count: Array.isArray(t.stations) ? t.stations.length : 0,
    }));

    // Default lab roster size per program (read-only). syncLabDayEvent adds this
    // roster as guests on every non-certification lab day, so the lab preview states it.
    const programRosters: Record<string, number> = {};
    {
      const { data: rosterRows, error: rosterErr } = await supabase
        .from('program_default_instructors')
        .select('user_id, program:programs!inner(abbreviation)');
      if (rosterErr) throw rosterErr;
      for (const r of (rosterRows ?? []) as unknown as Array<{ program: { abbreviation?: string } | Array<{ abbreviation?: string }> | null }>) {
        const pr = Array.isArray(r.program) ? r.program[0] : r.program;
        const abbr = (pr?.abbreviation ?? '').toUpperCase();
        if (abbr) programRosters[abbr] = (programRosters[abbr] ?? 0) + 1;
      }
    }

    // Names of the instructors the generator attaches to class days (each
    // template's default_instructor_ids), so the page can list them before Create.
    const instructorIds = Array.from(
      new Set((templates ?? []).flatMap(t => templateInstructorIds(t)))
    );
    let instructors: Array<{ id: string; name: string }> = [];
    if (instructorIds.length > 0) {
      const { data: people, error: pErr } = await supabase.from('lab_users').select('id, name').in('id', instructorIds);
      if (pErr) throw pErr;
      instructors = (people ?? []) as Array<{ id: string; name: string }>;
    }

    // Everyone who can be picked in a course's instructor drop-down (same list the Templates page uses).
    let allInstructors: Array<{ id: string; name: string }> = [];
    {
      const { data: people, error: aErr } = await supabase
        .from('lab_users')
        .select('id, name')
        .in('role', ['instructor', 'lead_instructor', 'admin', 'superadmin'])
        .eq('is_active', true)
        .order('name');
      if (aErr) throw aErr;
      allInstructors = (people ?? []) as Array<{ id: string; name: string }>;
    }

    // "Last time" per course: who was on the most recent real (non-test group)
    // class day of that course. Read-only; a failed read just shows no hint.
    const lastInstructors = await lastInstructorsByCourse(supabase, templates ?? []);

    // A name for every "last time" person, active or not, so the hint never says "unknown".
    const lastIds = Array.from(new Set(Object.values(lastInstructors).flatMap(l => l.instructor_ids)));
    let lastPeople: Record<string, { name: string; active: boolean }> = {};
    if (lastIds.length > 0) {
      const { data: lp } = await supabase.from('lab_users').select('id, name, is_active, role').in('id', lastIds);
      const open = new Set(['instructor', 'lead_instructor', 'admin', 'superadmin']);
      lastPeople = Object.fromEntries((lp ?? []).map(p => [p.id as string, { name: p.name as string, active: !!p.is_active && open.has(p.role as string) }]));
    }

    // Yearly holiday rules + one-year adjustments (BUILD D). Missing tables = none yet, not ready.
    let holidayRules: unknown[] = [];
    let holidayAdjustments: unknown[] = [];
    let holidaysReady = true;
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
      if (isMissing(hrErr) || isMissing(haErr)) {
        holidaysReady = false;
      } else if (hrErr || haErr) {
        holidaysError = true; // a failed read must not look like "no holidays"
        console.error('Holiday rules read failed:', hrErr ?? haErr);
      } else {
        holidayRules = hr ?? [];
        holidayAdjustments = ha ?? [];
      }
    }

    // School-wide no-class ranges. The table may not exist yet (additive
    // migration applied by Claude AI): treat that as "none, not ready".
    let noClassRanges: Array<{ id: string; start_date: string; end_date: string; label: string }> = [];
    let noClassReady = true;
    let noClassError = false;
    {
      const { data: ncd, error: ncErr } = await supabase
        .from('pmi_no_class_dates')
        .select('id, start_date, end_date, label')
        .eq('is_active', true)
        .order('start_date', { ascending: true });
      if (ncErr) {
        if (ncErr.code === '42P01' || ncErr.code === 'PGRST205' || /does not exist|schema cache/i.test(ncErr.message ?? '')) {
          noClassReady = false; // table missing: harmless, nothing to skip
        } else {
          // A real read failure must NOT look like "no ranges": the page
          // turns Preview and Create off until the dates load.
          noClassError = true;
          console.error('No-class dates read error:', ncErr);
        }
      } else {
        noClassRanges = (ncd ?? []) as typeof noClassRanges;
      }
    }

    return NextResponse.json({
      semesters: all,
      semester,
      previous_semester: previous ? { id: previous.id, name: previous.name } : null,
      previous_last_class_day: previousLast,
      last_year: lastYear,
      groups,
      stages_ready: !stageErr,
      all_group_numbers: allGroupNumbers,
      templates: templates ?? [],
      lab_templates: labTemplates,
      program_rosters: programRosters,
      instructors,
      all_instructors: allInstructors,
      last_instructors: lastInstructors,
      last_people: lastPeople,
      no_class_ranges: noClassRanges,
      no_class_ready: noClassReady,
      no_class_error: noClassError,
      holiday_rules: holidayRules,
      holiday_adjustments: holidayAdjustments,
      holidays_ready: holidaysReady,
      holidays_error: holidaysError,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('Semester setup context error:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

type Sb = ReturnType<typeof getSupabaseAdmin>;

/** Blocks of non-test groups only: block -> program schedule -> cohort.is_test = false. */
async function classDayEdge(supabase: Sb, semesterId: string, ascending: boolean): Promise<string | null> {
  const { data } = await supabase
    .from('pmi_schedule_blocks')
    .select(
      'date, program_schedule:pmi_program_schedules!pmi_schedule_blocks_program_schedule_id_fkey!inner(cohort:cohorts!pmi_program_schedules_cohort_id_fkey!inner(is_test))'
    )
    .eq('semester_id', semesterId)
    .eq('program_schedule.cohort.is_test', false)
    .not('date', 'is', null)
    .order('date', { ascending })
    .limit(1);
  return (data?.[0]?.date as string | undefined) ?? null;
}
const lastClassDay = (s: Sb, id: string) => classDayEdge(s, id, false);
const firstClassDay = (s: Sb, id: string) => classDayEdge(s, id, true);

/** Quote a value for a PostgREST or() filter so commas and parentheses in a course name are safe. */
const pgq = (v: string) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

export interface LastInstructorEntry {
  instructor_ids: string[];
  group: string | null;
  semester: string | null;
  date: string;
}

/**
 * For each course (key `course_code|course_name`), the people on its most recent
 * real class day on or before today. Real = a non-test group's block. The people
 * come from pmi_block_instructors, falling back to the block's own instructor_id /
 * additional_instructor_id when that table has none for the block. Never throws.
 */
async function lastInstructorsByCourse(
  supabase: Sb,
  templates: Array<{ course_code: string; course_name: string; is_online?: boolean | null }>
): Promise<Record<string, LastInstructorEntry>> {
  const out: Record<string, LastInstructorEntry> = {};
  try {
    const today = todayPacific();
    const courses = new Map<string, { code: string; name: string }>();
    for (const t of templates) {
      if (t.is_online) continue;
      courses.set(`${t.course_code}|${t.course_name}`, { code: t.course_code, name: t.course_name });
    }
    await Promise.all(
      Array.from(courses.entries()).map(async ([key, c]) => {
        // Generated class days are titled "<code> <name>" (or the template name when it already holds the code).
        const { data } = await supabase
          .from('pmi_schedule_blocks')
          .select(
            'id, date, course_name, title, instructor_id, additional_instructor_id, semester:pmi_semesters!pmi_schedule_blocks_semester_id_fkey(name), program_schedule:pmi_program_schedules!pmi_schedule_blocks_program_schedule_id_fkey!inner(cohort:cohorts!pmi_program_schedules_cohort_id_fkey!inner(cohort_number, is_test, program:programs(abbreviation))), block_instructors:pmi_block_instructors(instructor_id)'
          )
          .eq('program_schedule.cohort.is_test', false)
          .or(courseMatchFilterParts(c.code, c.name, pgq))
          .lte('date', today)
          .order('date', { ascending: false })
          .limit(10);
        const rows = (data ?? []) as unknown as Array<{ course_name: string | null; title: string | null }>;
        const b = rows.find(r => blockMatchesCourse(r, c.code, c.name)) as unknown as {
          date: string; instructor_id: string | null; additional_instructor_id: string | null;
          semester: { name?: string } | Array<{ name?: string }> | null;
          program_schedule: { cohort: { cohort_number: number; program: { abbreviation?: string } | Array<{ abbreviation?: string }> | null } | Array<{ cohort_number: number; program: { abbreviation?: string } | Array<{ abbreviation?: string }> | null }> } | null;
          block_instructors: Array<{ instructor_id: string }> | null;
        } | undefined;
        if (!b) return;
        let ids = (b.block_instructors ?? []).map(x => x.instructor_id);
        if (ids.length === 0) ids = [b.instructor_id, b.additional_instructor_id].filter(Boolean) as string[];
        ids = Array.from(new Set(ids));
        if (ids.length === 0) return;
        const sem = Array.isArray(b.semester) ? b.semester[0] : b.semester;
        const ps = b.program_schedule;
        const cohort = ps ? (Array.isArray(ps.cohort) ? ps.cohort[0] : ps.cohort) : null;
        const prog = cohort ? (Array.isArray(cohort.program) ? cohort.program[0] : cohort.program) : null;
        out[key] = {
          instructor_ids: ids,
          group: cohort ? `${prog?.abbreviation ?? ''} Group ${cohort.cohort_number}`.trim() : null,
          semester: sem?.name ?? null,
          date: b.date,
        };
      })
    );
  } catch (err) {
    console.error('Last-instructors read error (hint only):', err);
  }
  return out;
}
