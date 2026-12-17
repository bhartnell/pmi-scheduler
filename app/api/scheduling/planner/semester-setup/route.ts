import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { hasMinRole } from '@/lib/permissions';
import { courseMatchFilterParts, templateInstructorIds } from '@/lib/template-instructors';
import {
  type SemRow, type LastInstructorEntry, pickSemester, pickPrevious, pickLastYear, groupStages, countBlocksBySchedule,
  buildGroups, buildAllGroupNumbers, buildLabTemplates, buildProgramRosters, distinctCourses, lastEntryForCourse, buildLastPeople,
} from '@/lib/semester-setup-context';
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
    const timing = process.env.SEMESTER_SETUP_TIMING === '1';
    const t0 = Date.now();
    // Optional server timing (off unless SEMESTER_SETUP_TIMING=1): one log line per read.
    const timed = async <T,>(label: string, p: PromiseLike<T>): Promise<T> => {
      const t = Date.now();
      const r = await p;
      if (timing) console.log(`[semester-setup timing] ${label}: ${Date.now() - t} ms`);
      return r;
    };

    const { data: semesters, error: sErr } = await timed('semesters', supabase
      .from('pmi_semesters')
      .select('id, name, start_date, end_date, is_active')
      .order('start_date', { ascending: true }));
    if (sErr) throw sErr;
    const all = (semesters ?? []) as SemRow[];

    const wanted = new URL(request.url).searchParams.get('semester_id');
    // Default: the next semester that has no program schedules yet.
    let usedIds = new Set<string>();
    if (!(wanted && all.find(s => s.id === wanted))) {
      const { data: used } = await timed('schedules_in_use', supabase.from('pmi_program_schedules').select('semester_id').eq('is_active', true));
      usedIds = new Set((used ?? []).map(r => r.semester_id as string));
    }
    const semester = pickSemester(all, wanted, usedIds);
    if (!semester) return NextResponse.json({ error: 'No semesters on file' }, { status: 404 });

    const previous = pickPrevious(all, semester);
    const lastYearSem = pickLastYear(all, semester);

    // Every read below is independent of the others except where noted, so they run together.
    // Each query keeps its own filters, order and limits exactly.
    const [
      cohortsRes, schedulesRes, overridesRes, everyGroupRes, templatesRes, labTplRes, rosterRes,
      allPeopleRes, hrRes, haRes, ncRes, previousLast, lastYearLast, lastYearFirst,
    ] = await Promise.all([
      timed('cohorts', supabase
        .from('cohorts')
        .select(
          'id, cohort_number, current_semester, is_active, is_test, is_archived, is_external_program, status, program:programs!cohorts_program_id_fkey(id, name, abbreviation)'
        )
        .eq('is_active', true)
        .eq('is_test', false)
        .eq('is_archived', false)
        .eq('is_external_program', false)
        .order('cohort_number', { ascending: true })),
      timed('schedules', supabase
        .from('pmi_program_schedules')
        .select('id, cohort_id, class_days')
        .eq('semester_id', semester.id)
        .eq('is_active', true)),
      timed('overrides', supabase
        .from('cohort_semester_overrides')
        .select('cohort_id, start_date, end_date')
        .eq('semester_id', semester.id)),
      // Every non-test group the programs have ever had, active or not. Used only for the next group number and the duplicate check.
      timed('every_group', supabase
        .from('cohorts')
        .select('cohort_number, program:programs!cohorts_program_id_fkey(abbreviation)')
        .eq('is_test', false)),
      timed('course_templates', supabase
        .from('pmi_course_templates')
        .select('program_type, semester_number, course_code, course_name, duration_type, day_index, is_online, default_instructor_ids, default_instructor_id, block_type, start_time, end_time')),
      timed('lab_templates', supabase
        .from('lab_day_templates')
        .select('id, program, semester, name, week_number, day_number, category, stations:lab_template_stations(id)')
        .not('program', 'is', null)
        .not('semester', 'is', null)),
      timed('program_roster', supabase
        .from('program_default_instructors')
        .select('user_id, program:programs!inner(abbreviation)')),
      timed('all_instructors', supabase
        .from('lab_users')
        .select('id, name')
        .in('role', ['instructor', 'lead_instructor', 'admin', 'superadmin'])
        .eq('is_active', true)
        .order('name')),
      timed('holiday_rules', supabase
        .from('pmi_holiday_rules')
        .select('id, label, rule_type, month, day, weekday, nth, include_next_day, is_active')
        .eq('is_active', true)),
      timed('holiday_adjustments', supabase
        .from('pmi_holiday_adjustments')
        .select('id, rule_id, year, part, action, moved_to, is_active')
        .eq('is_active', true)),
      timed('no_class_dates', supabase
        .from('pmi_no_class_dates')
        .select('id, start_date, end_date, label')
        .eq('is_active', true)
        .order('start_date', { ascending: true })),
      previous ? timed('previous_last_class_day', lastClassDay(supabase, previous.id)) : Promise.resolve(null),
      lastYearSem ? timed('last_year_last_class_day', lastClassDay(supabase, lastYearSem.id)) : Promise.resolve(null),
      lastYearSem ? timed('last_year_first_class_day', firstClassDay(supabase, lastYearSem.id)) : Promise.resolve(null),
    ]);

    // Errors that used to stop the answer still do, in the order they were checked before.
    if (cohortsRes.error) throw cohortsRes.error;
    if (everyGroupRes.error) throw everyGroupRes.error;
    if (templatesRes.error) throw templatesRes.error;
    if (labTplRes.error) throw labTplRes.error;
    if (rosterRes.error) throw rosterRes.error;
    if (allPeopleRes.error) throw allPeopleRes.error;
    const cohortRows = cohortsRes.data;
    const templates = templatesRes.data;

    // Reads that need the answers above (all run together too).
    const cohortIds = (cohortRows ?? []).map(c => c.id as string);
    const scheduleIds = (schedulesRes.data ?? []).map(s => s.id as string);
    // Names of the instructors the generator attaches to class days (each template's default_instructor_ids).
    const instructorIds = Array.from(new Set((templates ?? []).flatMap(t => templateInstructorIds(t))));
    const [stageRes, blocksRes, peopleRes, lastInstructors] = await Promise.all([
      // Stage rows (group G is semester N in term T): the record each row's semester number comes from.
      timed('stages', supabase
        .from('cohort_semester_stages')
        .select('cohort_id, semester_id, stage_number, start_date, end_date, is_estimate')
        .in('cohort_id', cohortIds.length > 0 ? cohortIds : ['00000000-0000-0000-0000-000000000000'])),
      // Existing block counts per program schedule in this semester.
      scheduleIds.length > 0
        ? timed('block_counts', supabase
            .from('pmi_schedule_blocks')
            .select('program_schedule_id')
            .eq('semester_id', semester.id)
            .in('program_schedule_id', scheduleIds))
        : Promise.resolve({ data: null }),
      instructorIds.length > 0
        ? timed('template_instructor_names', supabase.from('lab_users').select('id, name').in('id', instructorIds))
        : Promise.resolve({ data: null, error: null }),
      // "Last time" per course: who was on the most recent real (non-test group) class day of that course.
      timed('last_instructors', lastInstructorsByCourse(supabase, templates ?? [])),
    ]);
    const stageErr = stageRes.error;
    if (peopleRes.error) throw peopleRes.error;

    const groups = buildGroups(
      cohortRows, schedulesRes.data, overridesRes.data, groupStages(stageRes.data),
      countBlocksBySchedule(blocksRes.data), semester.id
    );
    const allGroupNumbers = buildAllGroupNumbers(everyGroupRes.data);
    const labTemplates = buildLabTemplates(labTplRes.data as unknown as Array<Record<string, unknown>>);
    const programRosters = buildProgramRosters(rosterRes.data as unknown as Array<Record<string, unknown>>);
    const instructors = (peopleRes.data ?? []) as Array<{ id: string; name: string }>;
    const allInstructors = (allPeopleRes.data ?? []) as Array<{ id: string; name: string }>;

    let lastYear: { name: string; first: string; last: string } | null = null;
    if (lastYearSem && lastYearFirst && lastYearLast) lastYear = { name: lastYearSem.name, first: lastYearFirst, last: lastYearLast };

    // A name for every "last time" person, active or not, so the hint never says "unknown".
    const lastIds = Array.from(new Set(Object.values(lastInstructors).flatMap(l => l.instructor_ids)));
    let lastPeople: Record<string, { name: string; active: boolean }> = {};
    if (lastIds.length > 0) {
      const { data: lp } = await timed('last_people', supabase.from('lab_users').select('id, name, is_active, role').in('id', lastIds));
      lastPeople = buildLastPeople(lp as unknown as Array<Record<string, unknown>>);
    }

    // Yearly holiday rules + one-year adjustments (BUILD D). Missing tables = none yet, not ready.
    let holidayRules: unknown[] = [];
    let holidayAdjustments: unknown[] = [];
    let holidaysReady = true;
    let holidaysError = false;
    {
      const hrErr = hrRes.error;
      const haErr = haRes.error;
      const isMissing = (e: { code?: string; message?: string } | null) =>
        !!e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message ?? ''));
      if (isMissing(hrErr) || isMissing(haErr)) {
        holidaysReady = false;
      } else if (hrErr || haErr) {
        holidaysError = true; // a failed read must not look like "no holidays"
        console.error('Holiday rules read failed:', hrErr ?? haErr);
      } else {
        holidayRules = hrRes.data ?? [];
        holidayAdjustments = haRes.data ?? [];
      }
    }

    // School-wide no-class ranges. The table may not exist yet: treat that as "none, not ready".
    let noClassRanges: Array<{ id: string; start_date: string; end_date: string; label: string }> = [];
    let noClassReady = true;
    let noClassError = false;
    {
      const ncErr = ncRes.error;
      if (ncErr) {
        if (ncErr.code === '42P01' || ncErr.code === 'PGRST205' || /does not exist|schema cache/i.test(ncErr.message ?? '')) {
          noClassReady = false; // table missing: harmless, nothing to skip
        } else {
          // A real read failure must NOT look like "no ranges": the page turns Preview and Create off until the dates load.
          noClassError = true;
          console.error('No-class dates read error:', ncErr);
        }
      } else {
        noClassRanges = (ncRes.data ?? []) as typeof noClassRanges;
      }
    }
    if (timing) console.log(`[semester-setup timing] TOTAL: ${Date.now() - t0} ms`);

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

export type { LastInstructorEntry };

/**
 * For each course (key `course_code|course_name`), the people on its most recent
 * real class day on or before today. Real = a non-test group's block. The people
 * come from pmi_block_instructors, falling back to the block's own instructor_id /
 * additional_instructor_id when that table has none for the block. Never throws.
 * Shaping lives in lib/semester-setup-context (lastEntryForCourse).
 */
async function lastInstructorsByCourse(
  supabase: Sb,
  templates: Array<{ course_code: string; course_name: string; is_online?: boolean | null }>
): Promise<Record<string, LastInstructorEntry>> {
  const out: Record<string, LastInstructorEntry> = {};
  try {
    const today = todayPacific();
    await Promise.all(
      Array.from(distinctCourses(templates).entries()).map(async ([key, c]) => {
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
        const entry = lastEntryForCourse(data, c.code, c.name);
        if (entry) out[key] = entry;
      })
    );
  } catch (err) {
    console.error('Last-instructors read error (hint only):', err);
  }
  return out;
}
