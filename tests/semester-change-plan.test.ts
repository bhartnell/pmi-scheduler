import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildChangePlan, weekdayToIndex, lastClassDay, fridayOfWeek, daysLabel } from '../lib/semester-change-plan.ts';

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
