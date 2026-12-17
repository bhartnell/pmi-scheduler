import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  pickSemester, pickPrevious, pickLastYear, groupStages, countBlocksBySchedule, buildGroups,
  buildAllGroupNumbers, buildLabTemplates, buildProgramRosters, distinctCourses, lastEntryForCourse, buildLastPeople,
} from '../lib/semester-setup-context.ts';
import { blockMatchesCourse } from '../lib/template-instructors.ts';

// The shaping that used to sit inline in the route, copied here verbatim as the reference ("before").
function legacyLast(rows: Array<Record<string, any>>, c: { code: string; name: string }) {
  const b = rows.find(r => blockMatchesCourse(r, c.code, c.name)) as any;
  if (!b) return undefined;
  let ids = (b.block_instructors ?? []).map((x: any) => x.instructor_id);
  if (ids.length === 0) ids = [b.instructor_id, b.additional_instructor_id].filter(Boolean);
  ids = Array.from(new Set(ids));
  if (ids.length === 0) return undefined;
  const sem = Array.isArray(b.semester) ? b.semester[0] : b.semester;
  const ps = b.program_schedule;
  const cohort = ps ? (Array.isArray(ps.cohort) ? ps.cohort[0] : ps.cohort) : null;
  const prog = cohort ? (Array.isArray(cohort.program) ? cohort.program[0] : cohort.program) : null;
  return { instructor_ids: ids, group: cohort ? `${prog?.abbreviation ?? ''} Group ${cohort.cohort_number}`.trim() : null, semester: sem?.name ?? null, date: b.date };
}

const cohort = (n: number, ab: string) => ({ cohort_number: n, is_test: false, program: ab ? { abbreviation: ab } : null });
const rows = [
  { date: '2026-12-01', course_name: 'Other', title: null, instructor_id: 'z', additional_instructor_id: null, semester: { name: 'Fall 2026' }, program_schedule: { cohort: cohort(1, 'PM') }, block_instructors: [] },
  { date: '2026-11-30', course_name: 'Anatomy', title: null, instructor_id: 'a', additional_instructor_id: 'b', semester: [{ name: 'Fall 2026' }], program_schedule: { cohort: [cohort(14, 'PM')] }, block_instructors: [] },
  { date: '2026-11-20', course_name: null, title: 'ANA 101 Anatomy', instructor_id: null, additional_instructor_id: null, semester: null, program_schedule: null, block_instructors: [{ instructor_id: 'c' }, { instructor_id: 'c' }, { instructor_id: 'd' }] },
  { date: '2026-11-10', course_name: 'Anatomy', title: null, instructor_id: null, additional_instructor_id: null, semester: { name: 'x' }, program_schedule: { cohort: cohort(3, '') }, block_instructors: null },
];

test('last instructors: same entry as the old inline code for every shape of row', () => {
  const c = { code: 'ANA 101', name: 'Anatomy' };
  for (let i = 0; i <= rows.length; i++) {
    const slice = rows.slice(i);
    assert.deepEqual(lastEntryForCourse(slice, c.code, c.name) ?? undefined, legacyLast(slice, c));
  }
  assert.equal(lastEntryForCourse(null, 'A', 'B'), null);
  assert.equal(lastEntryForCourse([], 'A', 'B'), null);
});

test('distinctCourses skips online templates and dedupes days', () => {
  const m = distinctCourses([
    { course_code: 'A', course_name: 'One' }, { course_code: 'A', course_name: 'One' },
    { course_code: 'B', course_name: 'Two', is_online: true }, { course_code: 'C', course_name: 'Three', is_online: false },
  ]);
  assert.deepEqual([...m.keys()], ['A|One', 'C|Three']);
});

const sems = [
  { id: 's1', name: 'Spring 2026', start_date: '2026-01-05', end_date: '2026-05-01', is_active: false },
  { id: 's2', name: 'Summer 2026', start_date: '2026-05-11', end_date: '2026-08-14', is_active: true },
  { id: 's3', name: 'Fall 2026', start_date: '2026-08-24', end_date: '2026-12-11', is_active: true },
  { id: 's4', name: 'Spring 2027', start_date: '2027-01-04', end_date: '2027-04-30', is_active: true },
];

test('semester picks', () => {
  assert.equal(pickSemester(sems, 's3', new Set())?.id, 's3');
  assert.equal(pickSemester(sems, null, new Set(['s2']))?.id, 's3');
  assert.equal(pickSemester(sems, 'nope', new Set(['s2', 's3', 's4']))?.id, 's4'); // none free: the last one
  assert.equal(pickSemester([], null, new Set()), undefined);
  assert.equal(pickPrevious(sems, sems[3])?.id, 's3');
  assert.equal(pickPrevious(sems, sems[0]), undefined);
  assert.equal(pickLastYear(sems, sems[3])?.id, 's1');
  assert.equal(pickLastYear(sems, sems[0])?.id, undefined); // nothing a year earlier
  assert.equal(pickLastYear([...sems, { id: 's0', name: 'Spring 2025', start_date: '2025-01-06', end_date: '2025-05-02', is_active: false }], sems[0])?.id, 's0');
});

test('groups carry stage, schedule, own dates and block counts', () => {
  const stages = groupStages([
    { cohort_id: 'c1', semester_id: 's4', stage_number: 2, start_date: 'a', end_date: 'b', is_estimate: null },
    { cohort_id: 'c1', semester_id: 's3', stage_number: 1, start_date: 'c', end_date: 'd', is_estimate: true },
  ]);
  const counts = countBlocksBySchedule([{ program_schedule_id: 'p1' }, { program_schedule_id: 'p1' }]);
  const g = buildGroups(
    [{ id: 'c1', cohort_number: '15', current_semester: 2, status: 'active', program: [{ id: 'pr', name: 'Paramedic', abbreviation: 'PM' }] }, { id: 'c2', cohort_number: 2, status: 'active', program: null }],
    [{ id: 'p1', cohort_id: 'c1', class_days: [1, 3] }], [{ cohort_id: 'c2', start_date: 'x', end_date: 'y' }], stages, counts, 's4'
  );
  assert.deepEqual(g[0], {
    cohort_id: 'c1', cohort_number: 15, current_semester: 2, status: 'active', program_id: 'pr', program_name: 'Paramedic', program_abbreviation: 'PM',
    scheduled_here: true, class_days: [1, 3], existing_block_count: 2, own_start: null, own_end: null,
    stages: stages.get('c1'), stage_here: { semester_id: 's4', stage_number: 2, start_date: 'a', end_date: 'b', is_estimate: false },
  });
  assert.equal(g[1].program_id, null);
  assert.equal(g[1].scheduled_here, false);
  assert.equal(g[1].own_start, 'x');
  assert.deepEqual(Object.keys(g[0]), ['cohort_id', 'cohort_number', 'current_semester', 'status', 'program_id', 'program_name', 'program_abbreviation', 'scheduled_here', 'class_days', 'existing_block_count', 'own_start', 'own_end', 'stages', 'stage_here']);
});

test('small builders', () => {
  assert.deepEqual(buildAllGroupNumbers([{ cohort_number: '3', program: { abbreviation: 'EMT' } }, { cohort_number: 4, program: null }]), [{ program_abbreviation: 'EMT', cohort_number: 3 }, { program_abbreviation: null, cohort_number: 4 }]);
  assert.deepEqual(buildLabTemplates([{ id: 't', program: 'PM', semester: 1, stations: [{}, {}] }, { id: 'u', program: 'PM', semester: 2, name: 'N', week_number: 1, day_number: 2, category: 'c', stations: null }]).map(x => x.station_count), [2, 0]);
  assert.deepEqual(buildProgramRosters([{ program: { abbreviation: 'pm' } }, { program: [{ abbreviation: 'PM' }] }, { program: null }]), { PM: 2 });
  assert.deepEqual(buildLastPeople([{ id: 'a', name: 'A', is_active: true, role: 'instructor' }, { id: 'b', name: 'B', is_active: true, role: 'student' }, { id: 'c', name: 'C', is_active: false, role: 'admin' }]), { a: { name: 'A', active: true }, b: { name: 'B', active: false }, c: { name: 'C', active: false } });
});
