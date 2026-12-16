import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  suggestedStart, mondayOfWeek, ownDatesDiff, nextSemesterNumber, isContinuingCandidate,
  nextGroupNumber, dayMappingFromWeekdays, computeClassDates, resolveSemesterForDate,
  previewRow, buildRowPlan, wordsForDays, templateKindOf, noOnGroundNote, type SetupRow, type SemesterWindowRow,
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
  if (std.ok) assert.deepEqual(std.steps.map(s => s.step), ['create_group', 'upsert_program_schedule', 'generate', 'record_stage']);
  const off = buildRowPlan(row(), '2027-01-06', '2027-04-23', 'Spring 2027');
  assert.ok(off.ok);
  if (off.ok) assert.deepEqual(off.steps.map(s => s.step), ['upsert_program_schedule', 'set_own_dates', 'generate', 'record_stage']);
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

// ---- BUILD B: no-class ranges and week-1 days ----
import {
  computeClassPlan, classWeekOffsets, noClassRangeFor, startAfterNoClass, type TemplateLine, type NoClassRange,
} from '../lib/semester-setup-plan.ts';

const tl = (over: Partial<TemplateLine> = {}): TemplateLine => ({
  course_code: 'EMS 211', course_name: 'Advanced Medical', duration_type: 'full', day_index: 1, is_online: false, ...over,
});
const winter: NoClassRange = { start_date: '2026-12-23', end_date: '2027-01-06', label: 'Winter break' };

// The generator's original inline rule, kept here as the reference for "unchanged".
function legacyDates(templates: TemplateLine[], map: Record<number, number>, start: string): string[] {
  const out: string[] = [];
  const add = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  for (const t of templates) {
    if (t.is_online) continue;
    const wd = map[t.day_index]; if (wd === undefined) continue;
    const dow = new Date(start + 'T00:00:00Z').getUTCDay();
    let until = wd - dow; if (until < 0) until += 7;
    const first = add(start, until);
    let s = 1, e = 15;
    if (t.duration_type === 'first_half') e = t.day_index === 1 ? 8 : 7;
    else if (t.duration_type === 'second_half') s = t.day_index === 1 ? 9 : 8;
    for (let w = s; w <= e; w++) out.push(add(first, (w - 1) * 7));
  }
  return out;
}

test('unchanged: no ranges and one set of class days gives exactly the original dates', () => {
  const templates = [
    tl(), tl({ day_index: 2, course_code: 'B' }),
    tl({ course_code: 'H1', duration_type: 'first_half' }), tl({ course_code: 'H1', duration_type: 'first_half', day_index: 2 }),
    tl({ course_code: 'H2', duration_type: 'second_half' }), tl({ course_code: 'H2', duration_type: 'second_half', day_index: 2 }),
    tl({ course_code: 'ON', is_online: true }), tl({ course_code: 'X', day_index: 3 }),
  ];
  for (const start of ['2026-12-21', '2026-12-23', '2027-01-21', '2026-12-27']) {
    for (const map of [{ 1: 1, 2: 2 }, { 1: 4, 2: 5 }, { 1: 1 }, { 1: 1, 2: 2, 3: 3, 4: 4 }]) {
      assert.deepEqual(computeClassDates(templates, map, start), legacyDates(templates, map, start));
      assert.deepEqual(computeClassDates(templates, map, start, { noClassRanges: [], week1DayMapping: null }), legacyDates(templates, map, start));
      // week-1 mapping equal to the main mapping is also a no-op
      assert.deepEqual(computeClassDates(templates, map, start, { week1DayMapping: map }), legacyDates(templates, map, start));
    }
  }
});

test('15 class weeks carry on across a two-week range', () => {
  const plan = computeClassPlan([tl()], { 1: 1 }, '2026-12-14', { noClassRanges: [winter] });
  const d = plan.dates.sort();
  assert.equal(d.length, 15);
  assert.equal(d[0], '2026-12-14');
  assert.equal(d[1], '2026-12-21');          // week 2 (Dec 21 is before the break starts on Dec 23)
  assert.equal(d[2], '2027-01-11');          // Dec 28 and Jan 4 are inside the range, whole weeks skipped
  assert.equal(plan.skippedWeeks.length, 2);
  assert.deepEqual(plan.skippedWeeks.map(w => w.weekOf), ['2026-12-28', '2027-01-04']);
  assert.equal(plan.notCreated.length, 0);
});

test('a range that covers only one of two class days in a week drops that day and keeps the week', () => {
  // Mon+Tue class days; range covers Tue Dec 22 only.
  const r: NoClassRange = { start_date: '2026-12-22', end_date: '2026-12-22', label: 'Closure' };
  const plan = computeClassPlan([tl(), tl({ day_index: 2, course_code: 'B' })], { 1: 1, 2: 2 }, '2026-12-21', { noClassRanges: [r] });
  assert.equal(plan.skippedWeeks.length, 0);
  assert.deepEqual(plan.notCreated.map(n => [n.date, n.label]), [['2026-12-22', 'Closure']]);
  assert.equal(plan.dates.length, 29);        // 30 minus the one dropped day
  assert.ok(!plan.dates.includes('2026-12-22'));
  assert.equal(plan.classWeeks, 15);
});

test('a range before the start and a range after the end have no effect', () => {
  const before: NoClassRange = { start_date: '2026-06-01', end_date: '2026-06-30', label: 'x' };
  const after: NoClassRange = { start_date: '2028-01-01', end_date: '2028-01-07', label: 'y' };
  assert.deepEqual(
    computeClassDates([tl()], { 1: 1 }, '2026-12-21', { noClassRanges: [before, after] }),
    legacyDates([tl()], { 1: 1 }, '2026-12-21')
  );
});

test('two ranges: both are skipped and the count still reaches 15', () => {
  const spring: NoClassRange = { start_date: '2027-03-15', end_date: '2027-03-21', label: 'Spring break' };
  const plan = computeClassPlan([tl()], { 1: 1 }, '2026-12-21', { noClassRanges: [winter, spring] });
  assert.equal(plan.dates.length, 15);
  assert.equal(plan.skippedWeeks.length, 3);   // Dec 28, Jan 4, Mar 15
  assert.ok(plan.skippedWeeks.some(w => w.label === 'Spring break'));
  assert.ok(!plan.dates.includes('2027-03-15'));
});

test('week 1 on two days, one day a week after', () => {
  const t = [tl(), tl({ day_index: 2, course_code: 'D2' })];
  const plan = computeClassPlan(t, { 1: 1 }, '2026-12-21', { week1DayMapping: { 1: 1, 2: 2 } });
  assert.deepEqual(plan.dates.filter((_, i) => true).sort().slice(0, 3), ['2026-12-21', '2026-12-22', '2026-12-28']);
  assert.equal(plan.dates.length, 16);        // day 1 for 15 weeks + day 2 in week 1 only
  assert.ok(plan.dates.every(d => d === '2026-12-22' || new Date(d + 'T00:00:00Z').getUTCDay() === 1));
});

test('Group 15 semester 3 end to end: Monday later day', () => {
  // The five paramedic semester 3 templates: three on the ground (day 1 only), two online.
  const t = [
    tl({ course_code: 'EMS 211' }), tl({ course_code: 'EMS 221' }), tl({ course_code: 'HST 205' }),
    tl({ course_code: 'CLE 144', is_online: true }), tl({ course_code: 'EMS 202', is_online: true }),
  ];
  const plan = computeClassPlan(t, { 1: 1 }, '2026-12-21', { week1DayMapping: { 1: 1, 2: 2 }, noClassRanges: [winter] });
  const d = [...new Set(plan.dates)].sort();
  assert.equal(d[0], '2026-12-21');                       // first class day
  assert.equal(d.filter(x => x >= '2026-12-23' && x <= '2027-01-10').length, 0);   // nothing in the gap
  assert.equal(d[1], '2027-01-11');                       // week 2
  assert.equal(d[d.length - 1], '2027-04-12');            // last week is the week of 2027-04-12
  assert.equal(d.length, 15);
  assert.equal(plan.classWeeks, 15);
  // Week 1 day 2 (Tue Dec 22) exists in the shape but the templates have no day 2: nothing lands on it.
  assert.ok(!plan.dates.includes('2026-12-22'));
  assert.equal(plan.dates.length, 45);                    // three on-ground courses x 15 weeks
});

test('Group 15 semester 3 with Tuesday as the later day ends Tue Apr 13', () => {
  const plan = computeClassPlan([tl()], { 1: 2 }, '2026-12-21', { week1DayMapping: { 1: 1, 2: 2 }, noClassRanges: [winter] });
  const d = plan.dates.sort();
  assert.equal(d[0], '2026-12-21');                       // day 1 in week 1 is Monday
  assert.equal(d[1], '2027-01-12');                       // week 2 Tuesday
  assert.equal(d[d.length - 1], '2027-04-13');
  assert.equal(d.length, 15);
});

test('classWeekOffsets with no ranges is week n -> n-1; noClassRangeFor and startAfterNoClass', () => {
  const { offsets } = classWeekOffsets('2026-12-21', [1], [1], [], 15);
  assert.deepEqual(offsets.slice(1), Array.from({ length: 15 }, (_, i) => i));
  assert.equal(noClassRangeFor('2026-12-25', [winter])?.label, 'Winter break');
  assert.equal(noClassRangeFor('2027-01-07', [winter]), null);
  // Two weeks off after Fri Dec 11 suggests Mon Dec 28, which is inside the break: start after it is Mon Jan 11.
  assert.deepEqual(startAfterNoClass('2026-12-11', '2026-12-28', [winter]), { start: '2027-01-11', label: 'Winter break' });
  // One week off suggests Dec 21, before the break begins: nothing in the way.
  assert.equal(startAfterNoClass('2026-12-11', '2026-12-21', [winter]), null);
  assert.equal(startAfterNoClass('2026-12-11', '2026-12-28', []), null);
});

// ── BUILD C: labs from the lab template ──
import { computeLabPlan, compareLabDryRun, labPlacementBlocker, describeStep } from '../lib/semester-setup-plan.ts';

const labTpls = (n: number, day = 1, cat: string | null = 'skills_lab') =>
  Array.from({ length: n }, (_, i) => ({ id: `t${i + 1}`, name: `Lab ${i + 1}`, week_number: i + 1, day_number: day, category: cat, station_count: 3 }));
const oneBlock = [{ course_name: 'S1 Lab', duration_type: 'full', day_index: 2, start_time: '14:40:00', end_time: '17:00:00' }];

test('labs: one lab block per week puts every template on that block day whatever its day_number (paramedic S1, Tue)', () => {
  const plan = computeLabPlan({
    labTemplates: labTpls(14), blockLines: oneBlock, dayMapping: { 1: 1, 2: 2 }, startDate: '2026-01-26',
    semesterNumber: 1,
  });
  assert.equal(plan.create.length, 14);
  assert.ok(plan.create.every(c => new Date(c.date + 'T00:00:00Z').getUTCDay() === 2));
  assert.equal(plan.create[0].date, '2026-01-27');
  assert.equal(plan.create[0].startTime, '14:40:00');
  assert.equal(plan.notCreated.length, 0);
});

test('labs: two lab blocks, day_number picks first or second by day_index (S2)', () => {
  const blocks = [
    { course_name: 'Day 1 S2 Lab', duration_type: 'full', day_index: 1, start_time: '15:00:00', end_time: '17:00:00' },
    { course_name: 'Day 2 S2 Lab', duration_type: 'full', day_index: 2, start_time: '15:00:00', end_time: '17:00:00' },
  ];
  const tpls = [
    { id: 'a', name: 'W1D1', week_number: 1, day_number: 1, category: 'skills_lab', station_count: 1 },
    { id: 'b', name: 'W1D2', week_number: 1, day_number: 2, category: 'skills_lab', station_count: 1 },
    { id: 'c', name: 'W2D3', week_number: 2, day_number: 3, category: 'skills_lab', station_count: 1 },
  ];
  const plan = computeLabPlan({ labTemplates: tpls, blockLines: blocks, dayMapping: { 1: 1, 2: 2 }, startDate: '2026-06-01', semesterNumber: 2 });
  assert.deepEqual(plan.create.map(c => c.date), ['2026-06-01', '2026-06-02']);
  assert.equal(plan.notCreated.length, 1);
  assert.equal(plan.notCreated[0].kind, 'unsettled');
});

test('labs: certification templates are left to the AHA generator', () => {
  const plan = computeLabPlan({
    labTemplates: [...labTpls(2), { id: 'x', name: 'ACLS', week_number: 3, day_number: 1, category: 'certification', station_count: 5 }],
    blockLines: oneBlock, dayMapping: { 2: 2 }, startDate: '2026-01-26', semesterNumber: 1,
  });
  assert.equal(plan.create.length, 2);
  assert.ok(!plan.notCreated.some(n => n.title === 'ACLS'));
});

test('labs: Group 15 semester 3 shape - start Mon 2026-12-21, break 12-23 to 2027-01-06, 15 weeks end week of 2027-04-12', () => {
  const block = [{ course_name: 'S3 Lab', duration_type: 'full', day_index: 1, start_time: '11:30:00', end_time: '13:00:00' }];
  const plan = computeLabPlan({
    labTemplates: labTpls(15), blockLines: block, dayMapping: { 1: 1 }, week1DayMapping: { 1: 1, 2: 2 }, startDate: '2026-12-21',
    noClassRanges: [{ start_date: '2026-12-23', end_date: '2027-01-06', label: 'Winter break' }], semesterNumber: 3,
  });
  // Week 1 meets Mon 12-21 (Tue 12-22 too); weeks of 12-28 and 1-4 are skipped, class week 2 is the week of 1-11.
  assert.equal(plan.create.length, 15);
  assert.equal(plan.create[0].date, '2026-12-21');
  assert.equal(plan.create[1].date, '2027-01-11');
  assert.equal(plan.create[14].date, '2027-04-12');
});

test('labs: an existing lab day for the same semester, week and day is skipped, never duplicated', () => {
  const plan = computeLabPlan({
    labTemplates: labTpls(3), blockLines: oneBlock, dayMapping: { 2: 2 }, startDate: '2026-01-26', semesterNumber: 1,
    existing: [{ date: '2026-01-27', semester: 1, week_number: 1, day_number: 1 }],
  });
  assert.equal(plan.create.length, 2);
  assert.equal(plan.notCreated[0].kind, 'exists');
});

test('labs: a no-class date skips that lab day and says why', () => {
  const plan = computeLabPlan({
    labTemplates: labTpls(2), blockLines: oneBlock, dayMapping: { 2: 2 }, startDate: '2026-01-26', semesterNumber: 1,
    noClassRanges: [{ start_date: '2026-02-03', end_date: '2026-02-03', label: 'Holiday' }],
  });
  // class week 2 is the week of 2-2 only if the week is skipped; a single day in a one-day week skips the week.
  assert.equal(plan.create.length + plan.notCreated.length >= 2, true);
  assert.ok(!plan.create.some(c => c.date === '2026-02-03'));
});

test('labs: labs-only requires a real lab block on the date', () => {
  const plan = computeLabPlan({
    labTemplates: labTpls(2), blockLines: oneBlock, dayMapping: { 2: 2 }, startDate: '2026-01-26', semesterNumber: 1,
    datesWithLabBlock: new Set(['2026-01-27']),
  });
  assert.deepEqual(plan.create.map(c => c.date), ['2026-01-27']);
  assert.equal(plan.notCreated[0].kind, 'no_lab_block');
});

test('labs: blocker sentence when no lab block or no templates', () => {
  assert.match(labPlacementBlocker(5, [])!, /no lab block/);
  assert.match(labPlacementBlocker(0, oneBlock)!, /No lab templates/);
  assert.equal(labPlacementBlocker(5, oneBlock), null);
});

test('labs: compareLabDryRun agrees when route create + exists equals the page list, differs otherwise', () => {
  const plan = computeLabPlan({ labTemplates: labTpls(2), blockLines: oneBlock, dayMapping: { 2: 2 }, startDate: '2026-01-26', semesterNumber: 1 });
  const same = { create: [{ date: '2026-01-27', week: 1, dayNumber: 1 }], not_created: [{ kind: 'exists' as const, date: '2026-02-03' }] };
  assert.deepEqual(compareLabDryRun(plan, same), []);
  assert.ok(compareLabDryRun(plan, { create: [], not_created: [] }).length > 0);
});

test('buildRowPlan: labs step follows generate; labs-only for a group that already has class days', () => {
  const withLabs = buildRowPlan(row(), '2027-01-21', '2027-04-30', 'Spring 2027', true);
  assert.ok(withLabs.ok);
  if (withLabs.ok) {
    const names = withLabs.steps.map(s => s.step);
    assert.ok(names.indexOf('place_labs') > names.indexOf('generate'));
  }
  const only = buildRowPlan(row({ existingBlockCount: 30 }), '2027-01-21', '2027-04-30', 'Spring 2027', true);
  assert.ok(only.ok);
  if (only.ok) {
    assert.deepEqual(only.steps.map(s => s.step), ['place_labs']);
    assert.match(describeStep(only.steps[0]), /lab blocks already/);
  }
  const refused = buildRowPlan(row({ existingBlockCount: 30 }), '2027-01-21', '2027-04-30', 'Spring 2027', false);
  assert.equal(refused.ok, false);
});

// ---- BUILD E: suggested end + week counter ----
import { suggestedEnd, weekCounter, clampWeeksOff, halfSemesterSwitches, halfSwitchNotesByDate } from '../lib/semester-setup-plan.ts';

const WINTER = [{ start_date: '2026-12-23', end_date: '2027-01-06', label: 'Winter break', kind: 'break' as const }];

test('suggestedEnd: Group 15 semester 3, Tuesdays from 2026-12-21, winter break -> Tue 2027-04-13', () => {
  assert.equal(suggestedEnd('2026-12-21', [2], { noClassRanges: WINTER }), '2027-04-13');
  assert.equal(weekCounter('2026-12-21', '2027-04-13', [2], { noClassRanges: WINTER })?.verdict, '15 class weeks');
});

test('suggestedEnd: Group 16 semester 1, Thu/Fri from 2027-01-21 -> Fri 2027-04-30, counter 15', () => {
  assert.equal(suggestedEnd('2027-01-21', [4, 5]), '2027-04-30');
  assert.equal(weekCounter('2027-01-21', '2027-04-30', [4, 5])?.classWeeks, 15);
});

test('suggestedEnd: Group 17 semester 1, Mon/Tue from 2027-05-10 -> Tue 2027-08-17, counter 15', () => {
  assert.equal(suggestedEnd('2027-05-10', [1, 2]), '2027-08-17');
  assert.equal(weekCounter('2027-05-10', '2027-08-17', [1, 2])?.ok, true);
});

test('weekCounter: an end typed one week early reads 14 and 1 short; one late reads 16 and 1 over', () => {
  const early = weekCounter('2027-01-21', '2027-04-23', [4, 5]);
  assert.equal(early?.classWeeks, 14);
  assert.equal(early?.verdict, '14 class weeks - 1 short');
  assert.equal(weekCounter('2027-01-21', '2027-05-07', [4, 5])?.verdict, '16 class weeks - 1 over');
});

test('weekCounter: a holiday week still counts as a class week; a break week is counted as no-class', () => {
  const holiday = [{ start_date: '2027-02-16', end_date: '2027-02-16', label: 'Presidents Day', kind: 'holiday' as const }];
  assert.equal(suggestedEnd('2027-02-15', [1], { noClassRanges: holiday }), '2027-05-24');
  const c = weekCounter('2026-12-21', '2027-04-13', [2], { noClassRanges: WINTER });
  assert.equal(c?.noClassWeeks, 2);
});

test('weekCounter: week 1 can use its own days; bad input returns null', () => {
  assert.equal(suggestedEnd('2027-01-21', [4, 5], { week1Weekdays: [4, 5] }), '2027-04-30');
  assert.equal(weekCounter('', '2027-04-30', [4, 5]), null);
  assert.equal(weekCounter('2027-05-01', '2027-04-30', [4, 5]), null);
});

test('clampWeeksOff: default 1, range 0 to 4', () => {
  assert.equal(clampWeeksOff(undefined), 1);
  assert.equal(clampWeeksOff('2'), 2);
  assert.equal(clampWeeksOff(9), 4);
  assert.equal(clampWeeksOff(-3), 0);
});

test('halfSemesterSwitches: from real blocks (title suffix), last of first half and first of second half', () => {
  const b = (title: string, block_date: string, program_schedule_id = 'ps1') => ({ title, block_date, program_schedule_id });
  const out = halfSemesterSwitches([
    b('EMS 111 Foundations (Wks 1-8)', '2027-03-04'), b('EMS 111 Foundations (Wks 1-8)', '2027-03-05'), b('EMS 111 Foundations (Wks 1-8)', '2027-01-21'),
    b('EMS 131 Cardiology (Wks 9-15)', '2027-03-11'), b('EMS 131 Cardiology (Wks 9-15)', '2027-03-12'), b('EMS 100 Intro', '2027-01-21'),
    b('EMS 111 Foundations (Wks 1-8)', '2027-03-02', 'ps2'), b('EMS 131 Cardiology (Wks 9-15)', '2027-03-09', 'ps2'),
  ]);
  assert.equal(out.length, 2);
  assert.deepEqual(out.find(o => o.program_schedule_id === 'ps1'),
    { program_schedule_id: 'ps1', first_half_course: 'EMS 111', first_half_ends: '2027-03-05', second_half_course: 'EMS 131', second_half_starts: '2027-03-11' });
  const notes = halfSwitchNotesByDate(out);
  assert.deepEqual(notes.get('2027-03-05'), ['EMS 111 ends']);
  assert.deepEqual(notes.get('2027-03-11'), ['EMS 131 starts']);
});

test('halfSemesterSwitches: a hand-moved last block moves the marker (no formula)', () => {
  const out = halfSemesterSwitches([
    { title: 'EMS 111 X (Wks 1-8)', block_date: '2027-03-12' }, { title: 'EMS 131 Y (Wks 9-15)', block_date: '2027-03-19' },
  ]);
  assert.equal(out[0].first_half_ends, '2027-03-12');
  assert.equal(out[0].second_half_starts, '2027-03-19');
});

test('templateKindOf decides by data: none / all_online / has_on_ground', () => {
  assert.equal(templateKindOf([]), 'none');
  assert.equal(templateKindOf([{ is_online: true }, { is_online: true }]), 'all_online');
  assert.equal(templateKindOf([{ is_online: true }, { is_online: false }]), 'has_on_ground');
  assert.equal(templateKindOf([{ is_online: null }]), 'has_on_ground');
});

test('buildRowPlan: all-online template with no class day is ok, writes no schedule, no generate, no labs', () => {
  const plan = buildRowPlan(
    row({ semesterNumber: 4, classDays: [], firstDay: '2027-01-21', lastDay: '2027-04-30', templateKind: 'all_online' }),
    '2027-01-18', '2027-05-07', 'Spring 2027', true
  );
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  const names = plan.steps.map(s => s.step);
  assert.deepEqual(names, ['set_own_dates', 'record_stage']);
  assert.ok(!names.includes('generate') && !names.includes('upsert_program_schedule') && !names.includes('place_labs'));
});

test('buildRowPlan: all-online row on standard dates just moves the semester; new group is created first', () => {
  const plan = buildRowPlan(
    row({ kind: 'new', cohortId: null, semesterNumber: 4, classDays: [], firstDay: '2027-01-18', lastDay: '2027-05-07', templateKind: 'all_online' }),
    '2027-01-18', '2027-05-07', 'Spring 2027'
  );
  assert.equal(plan.ok, true);
  if (plan.ok) assert.deepEqual(plan.steps.map(s => s.step), ['create_group', 'record_stage']);
});

test('buildRowPlan: mixed template with no day still errors; no template info keeps today\'s error', () => {
  const a = buildRowPlan(row({ classDays: [], templateKind: 'has_on_ground' }), '2027-01-18', '2027-05-07', 'Spring 2027');
  assert.equal(a.ok, false);
  const b = buildRowPlan(row({ classDays: [], templateKind: 'none' }), '2027-01-18', '2027-05-07', 'Spring 2027');
  assert.equal(b.ok, false);
  const c = buildRowPlan(row({ classDays: [] }), '2027-01-18', '2027-05-07', 'Spring 2027');
  assert.equal(c.ok, false);
});

test('noOnGroundNote names the courses from the template', () => {
  assert.equal(
    noOnGroundNote(4, [
      { course_code: 'EMS 232', course_name: 'NREMT Review' },
      { course_code: 'EMS 242', course_name: 'Field Internship' },
    ]),
    'Semester 4 has no on-ground classes (EMS 232 NREMT Review, EMS 242 Field Internship, all online). No class days are written.'
  );
});

import { decideResume, halfDoneLine, type RowPlan, type PlanStep } from '../lib/semester-setup-plan.ts';

const started: RowPlan = {
  ok: true,
  steps: [
    { step: 'upsert_program_schedule', classDays: [2] },
    { step: 'generate', startDate: '2026-12-21', semesterNumber: 3 },
    { step: 'place_labs', startDate: '2026-12-21', semesterNumber: 3, labsOnly: false },
    { step: 'record_stage', semesterNumber: 3 },
  ] as PlanStep[],
};
const refusedFresh: RowPlan = { ok: false, reason: 'PM Group 15 already has 30 class days in Spring 2027. Nothing was changed.' };

test('resume: failure at record_stage after generate -> only that step runs', () => {
  const d = decideResume(
    { ok: true, steps: [started.ok ? started.steps[0] : null, started.ok ? started.steps[1] : null, { step: 'record_stage', semesterNumber: 3 }] as PlanStep[] },
    ['upsert_program_schedule', 'generate'], refusedFresh);
  assert.equal(d.action, 'run');
  if (d.action === 'run') assert.deepEqual(d.steps.map(s => s.step), ['record_stage']);
});
test('resume: failure at place_labs -> place_labs then record_stage, never generate', () => {
  const d = decideResume(started, ['upsert_program_schedule', 'generate'], refusedFresh);
  assert.equal(d.action, 'run');
  if (d.action === 'run') assert.deepEqual(d.steps.map(s => s.step), ['place_labs', 'record_stage']);
});
test('resume: group never started with existing class days is refused as before', () => {
  const d = decideResume(undefined, [], refusedFresh);
  assert.equal(d.action, 'refuse');
});
test('resume: group never started plans fresh', () => {
  const d = decideResume(undefined, undefined, started);
  assert.equal(d.action, 'run');
  if (d.action === 'run') assert.equal(d.resumed, false);
});
test('resume: all steps finished -> complete, nothing runs', () => {
  const all = started.ok ? started.steps.map(s => s.step) : [];
  assert.equal(decideResume(started, all, refusedFresh).action, 'complete');
});
test('half-done line reads as half done, not as already-has-days', () => {
  const line = halfDoneLine([{ step: 'generate', startDate: 'x', semesterNumber: 3 }], [{ step: 'record_stage', semesterNumber: 3, start: '2026-12-21', end: '2027-04-13', hasClassDays: true }]);
  assert.match(line, /class days written; still to do: record it as semester 3/);
});

test('buildRowPlan: Create records the stage and never moves the number; a row with no recorded semester is refused', () => {
  const p = buildRowPlan(row(), '2027-01-21', '2027-04-30', 'Spring 2027');
  assert.equal(p.ok, true);
  if (p.ok) {
    assert.equal(p.steps.some(s => (s.step as string) === 'set_current_semester'), false);
    const last = p.steps[p.steps.length - 1];
    assert.equal(last.step, 'record_stage');
  }
  const none = buildRowPlan(row({ semesterNumber: 0 }), '2027-01-21', '2027-04-30', 'Spring 2027');
  assert.equal(none.ok, false);
});
