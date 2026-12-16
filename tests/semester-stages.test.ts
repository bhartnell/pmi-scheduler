import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stageForDate, planStageSync, rowSemesterNumber, type StageRow, type GroupForSync } from '../lib/semester-stage-rules.ts';

const st = (id: string, n: number, start: string, end: string, semester = 'T'): StageRow => ({
  id, cohort_id: 'g15', semester_id: semester, stage_number: n, start_date: start, end_date: end,
});
const s3 = st('s3', 3, '2026-12-21', '2027-04-13', 'spring27');
const s4 = st('s4', 4, '2027-04-26', '2027-08-03', 'summer27');

test('Group 15 with only stage 3: no answer on 2026-12-20, 3 on 2026-12-21', () => {
  assert.equal(stageForDate([s3], '2026-12-20'), null);
  assert.equal(stageForDate([s3], '2026-12-21')?.stage_number, 3);
});

test('Group 15 with stages 3 and 4: 3 through 2027-04-25 (break stays on 3), 4 on 2027-04-26', () => {
  assert.equal(stageForDate([s3, s4], '2027-04-13')?.stage_number, 3);
  assert.equal(stageForDate([s3, s4], '2027-04-20')?.stage_number, 3);
  assert.equal(stageForDate([s3, s4], '2027-04-25')?.stage_number, 3);
  assert.equal(stageForDate([s4, s3], '2027-04-26')?.stage_number, 4);
  assert.equal(stageForDate([s3, s4], '2030-01-01')?.stage_number, 4);
  assert.equal(stageForDate([], '2027-01-01'), null);
});

const group = (over: Partial<GroupForSync> = {}): GroupForSync => ({
  id: 'g15', label: 'PM Group 15', current_semester: 2, is_active: true, is_archived: false, is_test: false, ...over,
});

test('planStageSync: moves up only when the answer differs; nothing before the first stage starts', () => {
  const map = new Map([['g15', [s3]]]);
  assert.equal(planStageSync([group()], map, '2026-12-20').moves.length, 0);
  const p = planStageSync([group()], map, '2026-12-21');
  assert.deepEqual(p.moves.map(m => [m.label, m.from, m.to, m.kind]), [['PM Group 15', 2, 3, 'up']]);
  assert.equal(planStageSync([group({ current_semester: 3 })], map, '2026-12-21').unchanged, 1);
});

test('planStageSync: a stored number AHEAD of the records is reported, never moved', () => {
  const p = planStageSync([group({ current_semester: 4 })], new Map([['g15', [s3]]]), '2027-01-10');
  assert.equal(p.moves.length, 0);
  assert.deepEqual(p.held_down.map(m => [m.from, m.to, m.kind]), [[4, 3, 'down']]);
});

test('planStageSync: a group with no stage rows, an archived group and a test group are never touched', () => {
  const map = new Map([['g15', [s3]], ['a', [{ ...s3, cohort_id: 'a' }]], ['t', [{ ...s3, cohort_id: 't' }]]]);
  const p = planStageSync(
    [group({ id: 'none' }), group({ id: 'a', is_archived: true }), group({ id: 't', is_test: true }), group({ id: 'off', is_active: false })],
    map, '2027-02-01'
  );
  assert.equal(p.moves.length, 0);
  assert.equal(p.skipped_no_stage, 1);
  assert.equal(p.skipped_archived_or_test, 3);
});

test('planStageSync: a group with no number yet moves up to its stage', () => {
  const p = planStageSync([group({ current_semester: null })], new Map([['g15', [s3]]]), '2027-01-05');
  assert.deepEqual(p.moves.map(m => [m.from, m.to, m.kind]), [[null, 3, 'up']]);
});

test('rowSemesterNumber: recorded for this term wins; class days with no record read "not recorded"', () => {
  const stages = [s3, s4];
  const a = rowSemesterNumber({ stages, termId: 'spring27', termStart: '2027-01-04', scheduledHere: true, currentSemester: 2 });
  assert.deepEqual(a, { number: 3, source: 'recorded' });
  const b = rowSemesterNumber({ stages: [], termId: 'spring27', termStart: '2027-01-04', scheduledHere: true, currentSemester: 2 });
  assert.deepEqual(b, { number: null, source: 'not_recorded' });
});

test('rowSemesterNumber: Group 15 is not offered semester 3 again on Summer 2027; it is offered 4, and nothing after 4', () => {
  const summer = rowSemesterNumber({ stages: [s3], termId: 'summer27', termStart: '2027-05-03', scheduledHere: false, currentSemester: 2 });
  assert.deepEqual(summer, { number: 4, source: 'projected' });
  const after = rowSemesterNumber({ stages: [s3, s4], termId: 'fall27', termStart: '2027-08-30', scheduledHere: false, currentSemester: 3 });
  assert.deepEqual(after, { number: null, source: 'not_recorded' });
});

test('rowSemesterNumber: a group with no records falls back to current + 1, flagged', () => {
  assert.deepEqual(
    rowSemesterNumber({ stages: [], termId: 'x', termStart: '2027-01-01', scheduledHere: false, currentSemester: 3 }),
    { number: 4, source: 'from_current' }
  );
});

test('Create no longer moves the semester number; the cron is declared; Create records the stage', () => {
  const page = readFileSync('app/admin/semester-setup/page.tsx', 'utf8');
  assert.doesNotMatch(page, /PATCH', \{ current_semester/);
  assert.match(page, /semester-stages', 'POST'/);
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
  assert.ok(vercel.crons.some((c: { path: string }) => c.path === '/api/cron/semester-stage-sync'));
  const job = readFileSync('lib/semester-stages.ts', 'utf8');
  // the job's only write to cohorts is current_semester
  assert.equal([...job.matchAll(/\.update\(\{([^}]*)\}\)/g)].map(m => m[1].trim()).join('|'), 'current_semester: m.to');
});
