import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildChangePlan, weekdayToIndex, lastClassDay, fridayOfWeek, daysLabel, oldDaysFromBlocks, firstDayCheck, suggestedFirstDay } from '../lib/semester-change-plan.ts';

const holiday = (d: string, label: string) => ({ start_date: d, end_date: d, label, kind: 'holiday' as const });

test('old weekday -> day index: Tue/Wed is day 1/day 2', () => {
  assert.deepEqual(weekdayToIndex([3, 2]), { '2': 1, '3': 2 });
  assert.deepEqual(weekdayToIndex([2, 1]), { '1': 1, '2': 2 });
});

test('Group 17 summer: Tue/Wed to Mon/Tue, first day Monday 5/10/2027, Memorial Day holds day 1 of week 4', () => {
  const p = buildChangePlan({
    oldWeek1Days: [2, 3], newWeek1Days: [1, 2], firstDay: '2027-05-10', lastDay: '2027-08-17',
    ranges: [holiday('2027-05-31', 'Memorial Day')], ownDates: true,
  });
  assert.deepEqual(p.old_week1, { '2': 1, '3': 2 });
  assert.deepEqual(p.old_later, { '2': 1, '3': 2 });
  assert.deepEqual(p.old_class_days, [2, 3]);
  assert.deepEqual(p.new_class_days, [1, 2]);
  assert.equal(p.cells.length, 30); // 15 weeks x 2 days
  const w1 = p.cells.filter(c => c.week === 1);
  assert.deepEqual(w1.map(c => [c.day_index, c.date, c.dow]), [[1, '2027-05-10', 1], [2, '2027-05-11', 2]]);
  const held = p.cells.filter(c => c.hold);
  assert.deepEqual(held.map(c => [c.week, c.day_index, c.date, c.hold]), [[4, 1, '2027-05-31', 'Memorial Day']]);
  assert.equal(p.cells.find(c => c.week === 15 && c.day_index === 2)?.date, '2027-08-17'); // Ben's paper schedule: S1 ends 8/17
  assert.equal(lastClassDay(p.cells), '2027-08-17');
});

test('Group 17 fall: Labor Day Monday 9/6/2027 holds day 1 of week 2; 8/30 first day; last class day 12/7', () => {
  const p = buildChangePlan({
    oldWeek1Days: [2, 3], newWeek1Days: [1, 2], firstDay: '2027-08-30', lastDay: '2027-12-07',
    ranges: [holiday('2027-09-06', 'Labor Day')],
  });
  assert.deepEqual(p.cells.filter(c => c.hold).map(c => [c.week, c.day_index, c.date]), [[2, 1, '2027-09-06']]);
  assert.equal(lastClassDay(p.cells), '2027-12-07');
  assert.equal(p.own_dates, false);
});

test('a break that empties a week is skipped and the class weeks carry on after it (same rule as the generator)', () => {
  const p = buildChangePlan({
    oldWeek1Days: [2, 3], newWeek1Days: [1, 2], firstDay: '2027-12-20', lastDay: '2028-04-18',
    ranges: [{ start_date: '2027-12-27', end_date: '2028-01-02', label: 'Winter break', kind: 'break' }],
  });
  assert.equal(p.cells.filter(c => c.hold).length, 0); // the whole week is skipped, not held
  const w2 = p.cells.filter(c => c.week === 2).map(c => c.date);
  assert.deepEqual(w2, ['2028-01-03', '2028-01-04']);
});

test('semester 3 shape: two days in week 1, one day after; day index follows each week type', () => {
  const p = buildChangePlan({
    oldWeek1Days: [2, 3], oldLaterDays: [2], newWeek1Days: [1, 2], newLaterDays: [1], firstDay: '2028-01-10', lastDay: '2028-04-18', ranges: [],
  });
  assert.deepEqual(p.old_week1, { '2': 1, '3': 2 });
  assert.deepEqual(p.old_later, { '2': 1 });
  assert.deepEqual(p.cells.filter(c => c.week === 1).map(c => [c.day_index, c.date]), [[1, '2028-01-10'], [2, '2028-01-11']]);
  assert.deepEqual(p.cells.filter(c => c.week === 2).map(c => [c.day_index, c.date]), [[1, '2028-01-17']]);
  assert.deepEqual(p.new_class_days, [1, 2]);
});

test('record only: no cells, dates saved, Friday of the week', () => {
  const p = buildChangePlan({ oldWeek1Days: [], newWeek1Days: [], firstDay: '2028-05-01', lastDay: '2028-05-05', ranges: [], recordOnly: true });
  assert.equal(p.cells.length, 0);
  assert.equal(p.record_only, true);
  assert.equal(fridayOfWeek('2028-05-01'), '2028-05-05');
  assert.equal(fridayOfWeek('2028-05-05'), '2028-05-05');
});

test('labels', () => assert.equal(daysLabel([3, 2]), 'Tue/Wed'));

test('route: admin only, dry by default, reads old days from the database, never deletes', () => {
  const src = readFileSync('app/api/scheduling/planner/semester-change/route.ts', 'utf8');
  assert.match(src, /hasMinRole\(auth\.user\.role, 'admin'\)/);
  assert.match(src, /body\?\.dry !== false/);
  assert.match(src, /rpc\('change_semester_dates'/);
  assert.doesNotMatch(src, /\.delete\(/);
  assert.doesNotMatch(src, /old_week1_days|old_class_days.*body/); // the page never supplies the old pattern
});

test('panel: no browser confirm/alert, wired into the One term tab', () => {
  const panel = readFileSync('components/scheduling/ChangeSemesterPanel.tsx', 'utf8');
  assert.doesNotMatch(panel, /\bconfirm\(|\balert\(/);
  assert.match(readFileSync('app/admin/semester-setup/page.tsx', 'utf8'), /<ChangeSemesterPanel \/>/);
});

// ---- Claude AI review 12-17, items 4 and 6: Group 15 / Group 17's real shapes ----

const blocksOn = (weeks: number[], days: number[]) => weeks.flatMap(w => days.map(d => ({ week_number: w, day_of_week: d })));
const w2to15 = Array.from({ length: 14 }, (_, i) => i + 2);

test('4: Group 15 Spring 2027 (saved [1,2]; week 1 Mon only; later Tue only) is accepted', () => {
  const r = oldDaysFromBlocks([1, 2], [...blocksOn([1], [1]), ...blocksOn(w2to15, [2])]);
  assert.deepEqual(r, { ok: true, week1: [1, 2], later: [2] });
  if (r.ok) { // day 1 = Mon in week 1; the Tuesday blocks of later weeks are day 1 of the later pattern
    assert.deepEqual(weekdayToIndex(r.week1), { '1': 1, '2': 2 });
    assert.deepEqual(weekdayToIndex(r.later), { '2': 1 });
  }
});

test('4: Group 17 Spring 2028 (saved [2,3]; every block on Tue) is accepted, week 1 day index comes from the SAVED days', () => {
  const r = oldDaysFromBlocks([2, 3], blocksOn([1, ...w2to15], [2]));
  assert.deepEqual(r, { ok: true, week1: [2, 3], later: [2] });
});

test('4: Group 17 Summer 2027 (saved [2,3]; both days every week) is accepted', () => {
  const r = oldDaysFromBlocks([2, 3], blocksOn([1, ...w2to15], [2, 3]));
  assert.deepEqual(r, { ok: true, week1: [2, 3], later: [2, 3] });
});

test('4: week 1 lost a day to a holiday: the old week-1 index still comes from the saved days, not from the blocks', () => {
  const r = oldDaysFromBlocks([2, 3], [...blocksOn([1], [3]), ...blocksOn(w2to15, [2, 3])]); // only Wed held a block in week 1
  assert.deepEqual(r, { ok: true, week1: [2, 3], later: [2, 3] });
  if (r.ok) assert.equal(weekdayToIndex(r.week1)['3'], 2); // Wed is day 2, not day 1
});

test('4: a block on a weekday that is not a saved class day is refused (unclear pattern)', () => {
  const r = oldDaysFromBlocks([2, 3], [...blocksOn([1], [2]), { week_number: 3, day_of_week: 5 }]);
  assert.equal(r.ok, false);
});

test('4: no block from week 2 on: later days are the saved days', () => {
  assert.deepEqual(oldDaysFromBlocks([2, 3], blocksOn([1], [2, 3])), { ok: true, week1: [2, 3], later: [2, 3] });
});

test('6: Group 17 first day: Tue 5/11/2027 is wrong for Mon/Tue; the suggestion is Mon 5/10/2027 (same week)', () => {
  const c = firstDayCheck('2027-05-11', [1, 2]);
  assert.equal(c.ok, false);
  assert.equal(c.expectedWeekday, 1);
  assert.equal(c.suggested, '2027-05-10');
  assert.equal(suggestedFirstDay('2027-05-11', [1, 2]), '2027-05-10');
  assert.equal(firstDayCheck('2027-05-10', [1, 2]).ok, true);
});

test('6: ticking Mon and Tue without changing the date scrambles week 1 (the case the check exists for)', () => {
  const p = buildChangePlan({ oldWeek1Days: [2, 3], newWeek1Days: [1, 2], firstDay: '2027-05-11', lastDay: '2027-08-17', ranges: [] });
  assert.deepEqual(p.cells.filter(c => c.week === 1).map(c => [c.day_index, c.date]), [[1, '2027-05-17'], [2, '2027-05-11']]); // day 1 AFTER day 2
  assert.equal(firstDayCheck('2027-05-11', [1, 2]).ok, false); // so the route and the screen refuse it
});

test('6: first day rule for later-week days and a Sunday date', () => {
  assert.equal(firstDayCheck('2028-01-10', [1, 2]).ok, true); // semester 3: week 1 Mon/Tue
  assert.equal(firstDayCheck('2028-01-09', [1, 2]).suggested, '2028-01-03'); // a Sunday: the Monday of ITS (Mon-Sun) week
  assert.equal(firstDayCheck('2027-05-10', [3, 4]).suggested, '2027-05-12'); // Wed/Thu: day 1 is Wednesday
  assert.equal(firstDayCheck('2027-05-10', []).ok, false);
});
