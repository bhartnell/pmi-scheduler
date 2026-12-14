import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ruleDateForYear, resolveHolidaysForYear, holidaysInRange, noClassForRange, type HolidayRule } from '../lib/holidays.ts';
import { computeClassPlan, classWeekOffsets, type TemplateLine } from '../lib/semester-setup-plan.ts';

const R = (o: Partial<HolidayRule> & Pick<HolidayRule, 'id' | 'label' | 'rule_type' | 'month'>): HolidayRule => ({ is_active: true, ...o });
const RULES: HolidayRule[] = [
  R({ id: 'ny', label: "New Year's Day", rule_type: 'fixed', month: 1, day: 1 }),
  R({ id: 'mlk', label: 'MLK Jr Day', rule_type: 'nth_weekday', month: 1, weekday: 1, nth: 3 }),
  R({ id: 'mem', label: 'Memorial Day', rule_type: 'last_weekday', month: 5, weekday: 1 }),
  R({ id: 'ind', label: 'Independence Day', rule_type: 'fixed', month: 7, day: 4 }),
  R({ id: 'lab', label: 'Labor Day', rule_type: 'nth_weekday', month: 9, weekday: 1, nth: 1 }),
  R({ id: 'thx', label: 'Thanksgiving', rule_type: 'nth_weekday', month: 11, weekday: 4, nth: 4, include_next_day: true }),
  R({ id: 'xmas', label: 'Christmas Day', rule_type: 'fixed', month: 12, day: 25 }),
];
const byLabel = (y: number, adj = [] as Parameters<typeof resolveHolidaysForYear>[1]) =>
  Object.fromEntries(resolveHolidaysForYear(RULES, adj, y).map(h => [h.label, h]));

test('2027 holiday dates come out of the rules', () => {
  const h = byLabel(2027);
  assert.equal(h["New Year's Day"].date, '2027-01-01');
  assert.equal(h['MLK Jr Day'].date, '2027-01-18');
  assert.equal(h['Memorial Day'].date, '2027-05-31');
  assert.equal(h['Independence Day'].date, '2027-07-04');
  assert.equal(h['Labor Day'].date, '2027-09-06');
  assert.equal(h['Thanksgiving'].date, '2027-11-25');
  assert.equal(h['Day after Thanksgiving'].date, '2027-11-26');
  assert.equal(h['Christmas Day'].date, '2027-12-25');
});

test('a weekend holiday stays on its real date and is flagged, not moved', () => {
  const h = byLabel(2027);
  assert.equal(h['Independence Day'].needsMove, true); // Sunday
  assert.equal(h['Christmas Day'].needsMove, true); // Saturday
  assert.equal(h['Memorial Day'].needsMove, false);
  assert.equal(h["New Year's Day"].needsMove, false); // Friday
});

test('one-year adjustments: off and move, rule untouched', () => {
  const off = byLabel(2027, [{ rule_id: 'ind', year: 2027, action: 'off' }]);
  assert.equal(off['Independence Day'].off, true);
  assert.equal(off['Independence Day'].needsMove, false);
  const moved = byLabel(2027, [{ rule_id: 'ind', year: 2027, action: 'move', moved_to: '2027-07-05' }]);
  assert.equal(moved['Independence Day'].date, '2027-07-05');
  assert.equal(moved['Independence Day'].rule_date, '2027-07-04');
  assert.equal(moved['Independence Day'].needsMove, false);
  // another year is untouched
  assert.equal(byLabel(2028, [{ rule_id: 'ind', year: 2027, action: 'off' }])['Independence Day'].off, false);
  // an archived adjustment is ignored
  assert.equal(byLabel(2027, [{ rule_id: 'ind', year: 2027, action: 'off', is_active: false }])['Independence Day'].off, false);
});

test('inactive rules and impossible dates are skipped', () => {
  assert.equal(resolveHolidaysForYear([{ ...RULES[0], is_active: false }], [], 2027).length, 0);
  assert.equal(ruleDateForYear(R({ id: 'x', label: 'x', rule_type: 'fixed', month: 2, day: 30 }), 2027), null);
  assert.equal(ruleDateForYear(R({ id: 'x', label: 'x', rule_type: 'nth_weekday', month: 2, weekday: 1, nth: 5 }), 2027), null);
});

test('holidaysInRange covers a span across a year end', () => {
  const list = holidaysInRange(RULES, [], '2026-11-01', '2027-01-31').map(h => h.date);
  assert.deepEqual(list, ['2026-11-26', '2026-11-27', '2026-12-25', '2027-01-01', '2027-01-18']);
});

const T = (day_index: number): TemplateLine => ({ course_code: 'EMS 100', course_name: 'x', duration_type: null, day_index, is_online: false });

test('Mon/Tue group starting 2027-05-10 loses Mon 5-31 and still ends Tue 2027-08-17', () => {
  const ranges = noClassForRange([], RULES, [], '2027-05-10', '2027-08-31');
  const plan = computeClassPlan([T(1), T(2)], { 1: 1, 2: 2 }, '2027-05-10', { noClassRanges: ranges });
  assert.ok(!plan.dates.includes('2027-05-31'));
  assert.equal(plan.dates[plan.dates.length - 1], '2027-08-17');
  assert.ok(plan.dates.includes('2027-06-01'));
  assert.deepEqual(plan.notCreated.map(n => n.date), ['2027-05-31']);
  assert.equal(plan.skippedWeeks.length, 0);
});

test('one-day-a-week Friday group loses 2027-11-26 and its end date does not move', () => {
  const start = '2027-09-03'; // Friday
  const without = computeClassPlan([T(1)], { 1: 5 }, start, {});
  const ranges = noClassForRange([], RULES, [], start, '2028-01-31');
  const withHol = computeClassPlan([T(1)], { 1: 5 }, start, { noClassRanges: ranges });
  assert.ok(without.dates.includes('2027-11-26'));
  assert.ok(!withHol.dates.includes('2027-11-26'));
  assert.equal(withHol.dates[withHol.dates.length - 1], without.dates[without.dates.length - 1]);
  assert.equal(withHol.skippedWeeks.length, 0);
  assert.equal(classWeekOffsets(start, [5], [5], ranges).offsets.length, 16);
});

test('a winter break range still skips its weeks and carries on', () => {
  const brk = [{ start_date: '2027-12-20', end_date: '2028-01-02', label: 'Winter break' }];
  const ranges = noClassForRange(brk, RULES, [], '2027-11-01', '2028-03-31');
  const { skippedWeeks, offsets } = classWeekOffsets('2027-11-01', [1, 2], [1, 2], ranges);
  assert.equal(skippedWeeks.length, 2);
  assert.ok(skippedWeeks.every(s => s.label === 'Winter break'));
  assert.equal(offsets.length, 16);
});

test('a holiday inside a break does not make the break skip fewer weeks', () => {
  const brk = [{ start_date: '2027-12-20', end_date: '2028-01-02', label: 'Winter break' }];
  const withHol = classWeekOffsets('2027-11-01', [1, 2], [1, 2], noClassForRange(brk, RULES, [], '2027-11-01', '2028-03-31'));
  const without = classWeekOffsets('2027-11-01', [1, 2], [1, 2], noClassForRange(brk, [], [], '2027-11-01', '2028-03-31'));
  assert.deepEqual(withHol.offsets, without.offsets);
});
