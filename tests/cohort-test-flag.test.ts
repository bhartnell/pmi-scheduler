import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planStudentFlagChange, selectIdsToWrite, studentDisplayName } from '../lib/cohort-test-flag.ts';

const roster = [
  { id: 'a', first_name: 'Test', last_name: 'Student A', is_test: false },
  { id: 'b', first_name: 'Test', last_name: 'Student B', is_test: false },
  { id: 'c', first_name: 'Real', last_name: 'Person', is_test: true },
  { id: 'd', first_name: null, last_name: null, is_test: null },
];

test('turning the tick ON changes only students not already flagged', () => {
  const plan = planStudentFlagChange(roster, true);
  assert.deepEqual(plan.toChange.map((s) => s.id), ['a', 'b', 'd']);
  assert.equal(plan.alreadyMatching, 1);
});

test('turning the tick OFF changes only students currently flagged', () => {
  const plan = planStudentFlagChange(roster, false);
  assert.deepEqual(plan.toChange.map((s) => s.id), ['c']);
  assert.equal(plan.alreadyMatching, 3);
});

test('empty or missing roster changes nothing', () => {
  assert.deepEqual(planStudentFlagChange([], true), { toChange: [], alreadyMatching: 0 });
  assert.deepEqual(planStudentFlagChange(null, false), { toChange: [], alreadyMatching: 0 });
});

test('display name falls back to the id', () => {
  assert.equal(studentDisplayName(roster[0]), 'Test Student A');
  assert.equal(studentDisplayName(roster[3]), 'd');
});

test('write rule: ids outside the group, already matching, or not requested are ignored (ON)', () => {
  assert.deepEqual(selectIdsToWrite(roster, true, ['a', 'c', 'zzz']), ['a']);
  assert.deepEqual(selectIdsToWrite(roster, true, ['b']), ['b']);
});

test('write rule: OFF direction writes only requested students that are currently flagged', () => {
  assert.deepEqual(selectIdsToWrite(roster, false, ['a', 'c']), ['c']);
  assert.deepEqual(selectIdsToWrite(roster, false, []), []);
});

test('write rule: non-array or junk request writes nothing', () => {
  assert.deepEqual(selectIdsToWrite(roster, true, undefined), []);
  assert.deepEqual(selectIdsToWrite(roster, true, 'a'), []);
  assert.deepEqual(selectIdsToWrite(roster, true, [1, null, 'a']), ['a']);
});
