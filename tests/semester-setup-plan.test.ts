import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  suggestedStart, mondayOfWeek, ownDatesDiff, nextSemesterNumber, isContinuingCandidate,
  nextGroupNumber, dayMappingFromWeekdays, computeClassDates, resolveSemesterForDate,
  previewRow, buildRowPlan, wordsForDays, type SetupRow, type SemesterWindowRow,
} from '../lib/semester-setup-plan.ts';

const row = (over: Partial<SetupRow> = {}): SetupRow => ({
  key: 'r1', kind: 'continuing', include: true, cohortId: 'c1', programAbbr: 'PM', groupNumber: 15,
  semesterNumber: 3, firstDay: '2026-12-21', lastDay: '2027-04-02', classDays: [1, 2],
  existingBlockCount: 0, hasOwnWindow: false, ...over,
});

test('mondayOfWeek: Fri Dec 11 2026 -> Mon Dec 7; Sun maps back to Monday', () => {
  assert.equal(mondayOfWeek('2026-12-11'), '2026-12-07');
  assert.equal(mondayOfWeek('2026-12-13'), '2026-12-07');
  assert.equal(mondayOfWeek('2026-12-14'), '2026-12-14');
});

test('suggestedStart: one week off after Fri Dec 11 is Mon Dec 21; two weeks is Dec 28', () => {
  assert.equal(suggestedStart('2026-12-11', 1), '2026-12-21');
  assert.equal(suggestedStart('2026-12-11', 2), '2026-12-28');
  assert.equal(suggestedStart('2026-12-11', 0), '2026-12-14');
  assert.equal(suggestedStart(null, 1), null);
});

test('ownDatesDiff: matching dates are not own; offsets read in plain words', () => {
  const same = ownDatesDiff('2027-01-06', '2027-04-23', '2027-01-06', '2027-04-23');
  assert.equal(same.isOwn, false);
  assert.equal(same.startWords, null);
  const early = ownDatesDiff('2027-01-18', '2027-04-30', '2026-12-21', '2027-04-30');
  assert.equal(early.isOwn, true);
  assert.equal(early.startWords, 'starts 4 weeks before the standard start');
  assert.equal(early.endWords, null);
  assert.equal(wordsForDays(14), '2 weeks');
});

test('semester and group numbering', () => {
  assert.equal(nextSemesterNumber(2), 3);
  assert.equal(nextSemesterNumber(4), null);
  assert.equal(nextSemesterNumber(null), 1);
  assert.equal(isContinuingCandidate(1), true);
  assert.equal(isContinuingCandidate(0), false);
  assert.equal(isContinuingCandidate(4), false);
  assert.equal(nextGroupNumber([13, '15', null, 14]), 16);
  assert.equal(nextGroupNumber([]), 1);
});

test('dayMappingFromWeekdays orders Monday first and Sunday last', () => {
  assert.deepEqual(dayMappingFromWeekdays([2, 1]), { 1: 1, 2: 2 });
  assert.deepEqual(dayMappingFromWeekdays([5, 4]), { 1: 4, 2: 5 });
  assert.deepEqual(dayMappingFromWeekdays([0, 1]), { 1: 1, 2: 0 });
});

test('computeClassDates mirrors the generator: 15 weekly dates, first-half and second-half ranges', () => {
  const full = computeClassDates(
    [{ course_code: 'A', course_name: 'x', duration_type: 'full', day_index: 1, is_online: false }],
    { 1: 1 }, '2026-12-21');
  assert.equal(full.length, 15);
  assert.equal(full[0], '2026-12-21');
  assert.equal(full[14], '2027-03-29');
  const half = computeClassDates([
    { course_code: 'B', course_name: 'x', duration_type: 'first_half', day_index: 1, is_online: false },
    { course_code: 'B', course_name: 'x', duration_type: 'first_half', day_index: 2, is_online: false },
    { course_code: 'C', course_name: 'x', duration_type: 'second_half', day_index: 1, is_online: false },
    { course_code: 'C', course_name: 'x', duration_type: 'second_half', day_index: 2, is_online: false },
  ], { 1: 1, 2: 2 }, '2026-12-21');
  assert.equal(half.length, 8 + 7 + 7 + 8);
  // online template and unmapped weekday write nothing
  assert.equal(computeClassDates([{ course_code: 'D', course_name: 'x', duration_type: 'full', day_index: 1, is_online: true }], { 1: 1 }, '2026-12-21').length, 0);
  assert.equal(computeClassDates([{ course_code: 'D', course_name: 'x', duration_type: 'full', day_index: 3, is_online: false }], { 1: 1 }, '2026-12-21').length, 0);
  // start on a Wednesday, class Monday: first date is the next Monday
  assert.equal(computeClassDates([{ course_code: 'A', course_name: 'x', duration_type: 'full', day_index: 1, is_online: false }], { 1: 1 }, '2026-12-23')[0], '2026-12-28');
});

const fall: SemesterWindowRow = { id: 'fall', name: 'Fall 2026', start_date: '2026-08-31', end_date: '2026-12-18', is_active: true };
const spring: SemesterWindowRow = { id: 'spring', name: 'Spring 2027', start_date: '2027-01-06', end_date: '2027-04-23', is_active: true };

test('resolveSemesterForDate: own window wins, then standard windows, else null', () => {
  const own = { semester_id: 'spring', start_date: '2026-12-21', end_date: '2027-04-02' };
  assert.equal(resolveSemesterForDate('2026-12-21', own, [fall, spring]), 'spring');
  assert.equal(resolveSemesterForDate('2026-12-21', null, [fall, spring]), null); // between semesters
  assert.equal(resolveSemesterForDate('2026-12-14', null, [fall, spring]), 'fall');
  assert.equal(resolveSemesterForDate('2027-01-11', null, [fall, spring]), 'spring');
});

test('previewRow flags the order trap: Dec 21 days filed under Fall when no own window exists', () => {
  const fallWide: SemesterWindowRow = { ...fall, end_date: '2026-12-31' };
  const dates = ['2026-12-21', '2026-12-28', '2027-01-11'];
  const noWindow = previewRow({ dates, semesterId: 'spring', ownWindow: null, semesters: [fallWide, spring] });
  assert.equal(noWindow.filedElsewhere.length, 1);
  assert.equal(noWindow.filedElsewhere[0].semesterName, 'Fall 2026');
  assert.deepEqual(noWindow.filedElsewhere[0].dates, ['2026-12-21', '2026-12-28']);
  const withWindow = previewRow({
    dates, semesterId: 'spring',
    ownWindow: { semester_id: 'spring', start_date: '2026-12-21', end_date: '2027-04-02' },
    semesters: [fallWide, spring],
  });
  assert.equal(withWindow.filedElsewhere.length, 0);
  assert.equal(withWindow.unfiled.length, 0);
  assert.equal(withWindow.firstClassDay, '2026-12-21');
  assert.equal(withWindow.classDayCount, 3);
});

test('buildRowPlan: standard dates -> no own window; offset -> set_own_dates; order is fixed', () => {
  const std = buildRowPlan(row({ firstDay: '2027-01-06', lastDay: '2027-04-23', kind: 'new', cohortId: null, groupNumber: 16 }), '2027-01-06', '2027-04-23', 'Spring 2027');
  assert.ok(std.ok);
  if (std.ok) assert.deepEqual(std.steps.map(s => s.step), ['create_group', 'upsert_program_schedule', 'generate', 'set_current_semester']);
  const off = buildRowPlan(row(), '2027-01-06', '2027-04-23', 'Spring 2027');
  assert.ok(off.ok);
  if (off.ok) assert.deepEqual(off.steps.map(s => s.step), ['upsert_program_schedule', 'set_own_dates', 'generate', 'set_current_semester']);
  const reset = buildRowPlan(row({ firstDay: '2027-01-06', lastDay: '2027-04-23', hasOwnWindow: true }), '2027-01-06', '2027-04-23', 'Spring 2027');
  assert.ok(reset.ok);
  if (reset.ok) assert.ok(reset.steps.some(s => s.step === 'remove_own_dates'));
});

test('buildRowPlan refuses a group that already has blocks, and bad input, plans nothing', () => {
  const refused = buildRowPlan(row({ existingBlockCount: 30 }), '2027-01-06', '2027-04-23', 'Spring 2027');
  assert.equal(refused.ok, false);
  if (!refused.ok) assert.match(refused.reason, /already has 30 class days in Spring 2027/);
  assert.equal(buildRowPlan(row({ classDays: [] }), 'a', 'b', 'S').ok, false);
  assert.equal(buildRowPlan(row({ firstDay: '2027-05-01', lastDay: '2027-04-01' }), 'a', 'b', 'S').ok, false);
});

import { cascadeFromS1Start } from '../lib/semester-cascade.ts';

test('cascade break length is a parameter and the default stays 7 days', () => {
  const dflt = cascadeFromS1Start('2026-08-31', 2026);
  assert.equal(dflt.semesters[1].start_date, '2026-12-21'); // +112 days
  assert.equal(dflt.breaks[0].end_date, '2026-12-20');
  const two = cascadeFromS1Start('2026-08-31', 2026, 14);
  assert.equal(two.semesters[1].start_date, '2026-12-28'); // +119 days
  assert.equal(two.breaks[0].start_date, '2026-12-14');
  assert.equal(two.breaks[0].end_date, '2026-12-27');
});

import { compareDryRun, duplicateGroupMessage, ownDatesWriteFailed } from '../lib/semester-setup-plan.ts';

test('compareDryRun: agreement gives no differences; any mismatch is named', () => {
  const preview = { classDayCount: 30, firstClassDay: '2026-12-21', lastClassDay: '2027-04-02', filedElsewhere: [{ semesterId: 'fall', semesterName: 'Fall 2026', dates: ['2026-12-21'] }], unfiled: [] };
  const ok = { block_count: 30, breakdown: [{ semester_id: 'fall', block_count: 1 }, { semester_id: 'spring', block_count: 29 }], unmapped_dates: [] };
  assert.deepEqual(compareDryRun(preview, ok, 'spring'), []);
  const bad = { block_count: 28, breakdown: [{ semester_id: 'spring', block_count: 28 }], unmapped_dates: ['2027-04-02'] };
  const diffs = compareDryRun(preview, bad, 'spring');
  assert.ok(diffs.length >= 3);
  assert.ok(diffs.some(d => /Total class days/.test(d)));
});

test('duplicateGroupMessage stops a second group with the same program and number', () => {
  const loaded = [{ program_abbreviation: 'PM', cohort_number: 16 }, { program_abbreviation: 'EMT', cohort_number: 4 }];
  assert.equal(duplicateGroupMessage('PM', 16, loaded), 'PM Group 16 already exists');
  assert.equal(duplicateGroupMessage('PM', 17, loaded), null);
  assert.equal(duplicateGroupMessage('EMT', 16, loaded), null);
});

test('ownDatesWriteFailed sees a 207 own-dates failure', () => {
  assert.equal(ownDatesWriteFailed({ override_upsert_error: 'x' }), true);
  assert.equal(ownDatesWriteFailed({ override_delete_error: 'x' }), true);
  assert.equal(ownDatesWriteFailed({}), false);
  assert.equal(ownDatesWriteFailed(null), false);
});

test('group numbers come from every group: 4, 5, 6 with 6 inactive suggests 7 and refuses 6', () => {
  const every = [
    { program_abbreviation: 'PM', cohort_number: 4 },
    { program_abbreviation: 'PM', cohort_number: 5 },
    { program_abbreviation: 'PM', cohort_number: 6 }, // inactive/archived, still counted
  ];
  assert.equal(nextGroupNumber(every.map(g => g.cohort_number)), 7);
  assert.equal(duplicateGroupMessage('PM', 6, every), 'PM Group 6 already exists');
  assert.equal(duplicateGroupMessage('PM', 7, every), null);
});
