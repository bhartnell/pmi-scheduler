import { test } from 'node:test';
import assert from 'node:assert/strict';
import { semesterNameForStart, cascadeFromS1Start } from '../lib/semester-cascade.ts';

test('names come from the start date season', () => {
  assert.equal(semesterNameForStart('2027-01-18'), 'Spring 2027');
  assert.equal(semesterNameForStart('2027-05-10'), 'Summer 2027');
  assert.equal(semesterNameForStart('2027-08-30'), 'Fall 2027');
  assert.equal(semesterNameForStart('2027-11-29'), 'Fall 2027');
  assert.equal(semesterNameForStart('2027-12-20'), 'Spring 2028');
});

test('Jan 18 2027 start gives Spring, Summer, Fall, Spring', () => {
  const c = cascadeFromS1Start('2027-01-18', 2027);
  assert.deepEqual(c.semesters.map(s => s.name), ['Spring 2027', 'Summer 2027', 'Fall 2027', 'Spring 2028']);
  assert.ok(!c.semesters.some(s => /Late Summer/.test(s.name)));
});

test('May and late-August starts', () => {
  assert.equal(cascadeFromS1Start('2027-05-03', 2027).semesters[0].name, 'Summer 2027');
  assert.equal(cascadeFromS1Start('2027-08-23', 2027).semesters[0].name, 'Fall 2027');
});
