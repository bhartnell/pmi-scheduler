import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cascadeFromS1Start } from '../lib/semester-cascade.ts';
import { findNameClashes, duplicateNames, buildRecalcPlan, describeRecalcLine } from '../lib/academic-year-plan.ts';

test('a year is three semesters: Spring, Summer, Fall, two gaps', () => {
  const c = cascadeFromS1Start('2027-01-18', 2027);
  assert.equal(c.semesters.length, 3);
  assert.equal(c.breaks.length, 2);
  assert.deepEqual(c.semesters.map(s => s.name), ['Spring 2027', 'Summer 2027', 'Fall 2027']);
  assert.deepEqual(c.semesters.map(s => s.number), [1, 2, 3]);
});

test('gap between semesters follows the weeks-off setting', () => {
  const two = cascadeFromS1Start('2027-01-18', 2027, 14);
  assert.equal(two.semesters[1].start_date, '2027-05-17'); // +119 days
  const none = cascadeFromS1Start('2027-01-18', 2027, 0);
  assert.equal(none.semesters[1].start_date, '2027-05-03'); // +105 days
});

test('clashes: only rows outside this year slot count', () => {
  const planned = cascadeFromS1Start('2027-01-18', 2027).semesters;
  const named = [
    { id: 'a', name: 'Spring 2027', academic_year_id: null, semester_number: null },
    { id: 'b', name: 'Summer 2027', academic_year_id: 'Y', semester_number: 2 },
  ];
  assert.deepEqual(findNameClashes(planned, null, named), ['Spring 2027', 'Summer 2027']);
  assert.deepEqual(findNameClashes(planned, 'Y', named), ['Spring 2027']);
  assert.deepEqual(duplicateNames([planned[0], planned[0]]), ['Spring 2027']);
});

test('recalc plan names class days and never hides them', () => {
  const planned = cascadeFromS1Start('2027-01-18', 2027).semesters;
  const plan = buildRecalcPlan(planned, [
    { id: 's1', semester_number: 1, name: 'Spring 2027', start_date: '2027-01-11', end_date: '2027-04-25', class_day_count: 30 },
  ]);
  assert.equal(plan[0].changes, true);
  assert.equal(plan[1].existing, null);
  assert.match(describeRecalcLine(plan[0]), /30 class days/);
  assert.match(describeRecalcLine(plan[1]), /would be added/);
  const same = buildRecalcPlan(planned, [
    { id: 's1', semester_number: 1, name: 'Spring 2027', start_date: planned[0].start_date, end_date: planned[0].end_date, class_day_count: 1 },
  ]);
  assert.equal(same[0].changes, false);
  assert.match(describeRecalcLine(same[0]), /1 class day on/);
});
