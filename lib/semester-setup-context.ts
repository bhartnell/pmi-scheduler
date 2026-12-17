/**
 * Pure shaping for GET /api/scheduling/planner/semester-setup. No reads here:
 * the route fetches rows (in parallel) and these functions turn rows into the
 * JSON the page has always received. Kept pure so tests can feed fixed rows.
 */
import { blockMatchesCourse } from './template-instructors.ts';

type Obj = Record<string, unknown>;

export interface SemRow { id: string; name: string; start_date: string; end_date: string; is_active: boolean }

/** The semester asked for, else the next active one with no program schedules, else the last one. */
export function pickSemester(all: SemRow[], wanted: string | null, usedIds: Set<string>): SemRow | undefined {
  let semester = wanted ? all.find(s => s.id === wanted) : undefined;
  if (!semester) semester = all.find(s => s.is_active && !usedIds.has(s.id)) ?? all[all.length - 1];
  return semester;
}

/** Semester that ends just before this one starts. */
export function pickPrevious(all: SemRow[], semester: SemRow): SemRow | undefined {
  return [...all]
    .filter(s => s.end_date < semester.start_date)
    .sort((a, b) => (a.end_date < b.end_date ? 1 : -1))[0];
}

/** Semester that started closest to a year before this one (within 60 days). */
export function pickLastYear(all: SemRow[], semester: SemRow): SemRow | undefined {
  const target = new Date(semester.start_date + 'T00:00:00Z');
  target.setUTCFullYear(target.getUTCFullYear() - 1);
  return all
    .filter(s => s.id !== semester.id)
    .map(s => ({ s, d: Math.abs(new Date(s.start_date + 'T00:00:00Z').getTime() - target.getTime()) / 86400000 }))
    .filter(x => x.d <= 60)
    .sort((a, b) => a.d - b.d)[0]?.s;
}

export type StageRow = { semester_id: string; stage_number: number; start_date: string; end_date: string; is_estimate: boolean };

export function groupStages(stageData: Obj[] | null | undefined): Map<string, StageRow[]> {
  const out = new Map<string, StageRow[]>();
  for (const r of stageData ?? []) {
    const list = out.get(r.cohort_id as string) ?? [];
    list.push({
      semester_id: r.semester_id as string,
      stage_number: r.stage_number as number,
      start_date: r.start_date as string,
      end_date: r.end_date as string,
      is_estimate: !!r.is_estimate,
    });
    out.set(r.cohort_id as string, list);
  }
  return out;
}

export function countBlocksBySchedule(blocks: Obj[] | null | undefined): Map<string, number> {
  const out = new Map<string, number>();
  for (const b of blocks ?? []) {
    const id = b.program_schedule_id as string;
    out.set(id, (out.get(id) ?? 0) + 1);
  }
  return out;
}

export function buildGroups(
  cohortRows: Obj[] | null | undefined,
  schedules: Obj[] | null | undefined,
  overrides: Obj[] | null | undefined,
  stagesByCohort: Map<string, StageRow[]>,
  blockCountBySchedule: Map<string, number>,
  semesterId: string
) {
  const scheduleByCohort = new Map((schedules ?? []).map(s => [s.cohort_id as string, s]));
  const overrideByCohort = new Map((overrides ?? []).map(o => [o.cohort_id as string, o]));
  return (cohortRows ?? []).map(c => {
    const program = (Array.isArray(c.program) ? c.program[0] : c.program) as Obj | undefined;
    const sched = scheduleByCohort.get(c.id as string);
    const ov = overrideByCohort.get(c.id as string);
    return {
      cohort_id: c.id as string,
      cohort_number: Number(c.cohort_number),
      current_semester: (c.current_semester as number | null) ?? null,
      status: c.status as string,
      program_id: (program?.id as string | undefined) ?? null,
      program_name: (program?.name as string | undefined) ?? null,
      program_abbreviation: (program?.abbreviation as string | undefined) ?? null,
      scheduled_here: !!sched,
      class_days: (sched?.class_days as number[] | undefined) ?? null,
      existing_block_count: sched ? blockCountBySchedule.get(sched.id as string) ?? 0 : 0,
      own_start: (ov?.start_date as string | undefined) ?? null,
      own_end: (ov?.end_date as string | undefined) ?? null,
      stages: stagesByCohort.get(c.id as string) ?? [],
      stage_here: (stagesByCohort.get(c.id as string) ?? []).find(x => x.semester_id === semesterId) ?? null,
    };
  });
}

export function buildAllGroupNumbers(everyGroup: Obj[] | null | undefined) {
  return (everyGroup ?? []).map(c => {
    const program = (Array.isArray(c.program) ? c.program[0] : c.program) as Obj | undefined;
    return { program_abbreviation: (program?.abbreviation as string | null | undefined) ?? null, cohort_number: Number(c.cohort_number) };
  });
}

export function buildLabTemplates(rows: Obj[] | null | undefined) {
  return (rows ?? []).map(t => ({
    id: t.id as string,
    program: t.program as string,
    semester: t.semester as number,
    name: (t.name as string | null) ?? null,
    week_number: (t.week_number as number | null) ?? null,
    day_number: (t.day_number as number | null) ?? null,
    category: (t.category as string | null) ?? null,
    station_count: Array.isArray(t.stations) ? t.stations.length : 0,
  }));
}

export function buildProgramRosters(rosterRows: Obj[] | null | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of (rosterRows ?? []) as Array<{ program: { abbreviation?: string } | Array<{ abbreviation?: string }> | null }>) {
    const pr = Array.isArray(r.program) ? r.program[0] : r.program;
    const abbr = (pr?.abbreviation ?? '').toUpperCase();
    if (abbr) out[abbr] = (out[abbr] ?? 0) + 1;
  }
  return out;
}

export interface LastInstructorEntry {
  instructor_ids: string[];
  group: string | null;
  semester: string | null;
  date: string;
}

type LastBlock = {
  date: string; instructor_id: string | null; additional_instructor_id: string | null;
  course_name: string | null; title: string | null;
  semester: { name?: string } | Array<{ name?: string }> | null;
  program_schedule: { cohort: { cohort_number: number; program: { abbreviation?: string } | Array<{ abbreviation?: string }> | null } | Array<{ cohort_number: number; program: { abbreviation?: string } | Array<{ abbreviation?: string }> | null }> } | null;
  block_instructors: Array<{ instructor_id: string }> | null;
};

/** The distinct, non-online courses of a template list, keyed `course_code|course_name`. */
export function distinctCourses(templates: Array<{ course_code: string; course_name: string; is_online?: boolean | null }>) {
  const courses = new Map<string, { code: string; name: string }>();
  for (const t of templates) {
    if (t.is_online) continue;
    courses.set(`${t.course_code}|${t.course_name}`, { code: t.course_code, name: t.course_name });
  }
  return courses;
}

/**
 * One course's entry from the rows its query returned (newest first, already
 * limited): the first row that really belongs to the course.
 */
export function lastEntryForCourse(rows: unknown[] | null | undefined, code: string, name: string): LastInstructorEntry | null {
  const list = (rows ?? []) as LastBlock[];
  const b = list.find(r => blockMatchesCourse(r, code, name));
  if (!b) return null;
  let ids = (b.block_instructors ?? []).map(x => x.instructor_id);
  if (ids.length === 0) ids = [b.instructor_id, b.additional_instructor_id].filter(Boolean) as string[];
  ids = Array.from(new Set(ids));
  if (ids.length === 0) return null;
  const sem = Array.isArray(b.semester) ? b.semester[0] : b.semester;
  const ps = b.program_schedule;
  const cohort = ps ? (Array.isArray(ps.cohort) ? ps.cohort[0] : ps.cohort) : null;
  const prog = cohort ? (Array.isArray(cohort.program) ? cohort.program[0] : cohort.program) : null;
  return {
    instructor_ids: ids,
    group: cohort ? `${prog?.abbreviation ?? ''} Group ${cohort.cohort_number}`.trim() : null,
    semester: sem?.name ?? null,
    date: b.date,
  };
}

export function buildLastPeople(rows: Obj[] | null | undefined): Record<string, { name: string; active: boolean }> {
  const open = new Set(['instructor', 'lead_instructor', 'admin', 'superadmin']);
  return Object.fromEntries((rows ?? []).map(p => [p.id as string, { name: p.name as string, active: !!p.is_active && open.has(p.role as string) }]));
}
