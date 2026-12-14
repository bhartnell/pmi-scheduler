import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  templateInstructorIds, courseInstructorMap, resolveCourseInstructors, parseCourseInstructorChoices,
  courseLinesFor, changedChoices, courseKey, blockMatchesCourse, courseMatchFilterParts, compareInstructorDryRun,
} from '../lib/template-instructors.ts';

const t = (over: Record<string, unknown> = {}) => ({
  program_type: 'paramedic', semester_number: 1, course_code: 'EMS 121', course_name: 'Pharmacology',
  is_online: false, default_instructor_ids: [] as string[], default_instructor_id: null as string | null,
  default_instructor_name: null as string | null, ...over,
});

test('single id is used when the array is empty (EMS 121 shape)', () => {
  assert.deepEqual(templateInstructorIds(t({ default_instructor_id: 'gannon' })), ['gannon']);
});
test('array wins over the single id; name text never becomes an id', () => {
  assert.deepEqual(templateInstructorIds(t({ default_instructor_ids: ['a', 'b'], default_instructor_id: 'z' })), ['a', 'b']);
  assert.deepEqual(templateInstructorIds(t({ default_instructor_name: 'Someone' })), []);
});
test('course map unions days: day 1 Ben, day 2 nobody gives Ben, and flags the difference', () => {
  const rows = [t({ course_code: 'EMS 131', course_name: 'X', day_index: 1, default_instructor_id: 'ben' }), t({ course_code: 'EMS 131', course_name: 'X', day_index: 2 })];
  assert.deepEqual(courseInstructorMap(rows).get(courseKey('EMS 131', 'X')), ['ben']);
  const lines = courseLinesFor(rows, 'paramedic', 1);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].days_differ, true);
});
test('a choice wins, including nobody; unknown courses are ignored', () => {
  const rows = [t({ default_instructor_id: 'gannon' })];
  const k = courseKey('EMS 121', 'Pharmacology');
  assert.deepEqual(resolveCourseInstructors(rows, [{ course_code: 'EMS 121', course_name: 'Pharmacology', instructor_ids: [] }]).get(k), []);
  assert.deepEqual(resolveCourseInstructors(rows, [{ course_code: 'EMS 999', course_name: 'Nope', instructor_ids: ['q'] }]).get(k), ['gannon']);
});
test('parse rejects bad shapes and accepts none', () => {
  assert.deepEqual(parseCourseInstructorChoices(undefined), []);
  assert.equal(typeof parseCourseInstructorChoices('x'), 'string');
  assert.equal(typeof parseCourseInstructorChoices([{ course_code: 'a' }]), 'string');
  assert.deepEqual(parseCourseInstructorChoices([{ course_code: 'a', course_name: 'b', instructor_ids: ['i', 'i'] }]), [{ course_code: 'a', course_name: 'b', instructor_ids: ['i'] }]);
});
test('changedChoices sends only real changes', () => {
  const lines = courseLinesFor([t({ default_instructor_id: 'gannon' })], 'paramedic', 1);
  const k = lines[0].key;
  assert.deepEqual(changedChoices(lines, {}), []);
  assert.deepEqual(changedChoices(lines, { [k]: ['gannon'] }), []);
  assert.equal(changedChoices(lines, { [k]: ['other'] }).length, 1);
  assert.equal(changedChoices(lines, { [k]: [] })[0].instructor_ids.length, 0);
});

test('blockMatchesCourse: course_name, code+name, and title when course_name is NULL (EMS 121)', () => {
  assert.equal(blockMatchesCourse({ course_name: 'Pharmacology', title: 'x' }, 'EMS 121', 'Pharmacology'), true);
  assert.equal(blockMatchesCourse({ course_name: 'EMS 121 Pharmacology' }, 'EMS 121', 'Pharmacology'), true);
  assert.equal(blockMatchesCourse({ course_name: null, title: 'EMS 121 Pharmacology' }, 'EMS 121', 'Pharmacology'), true);
  assert.equal(blockMatchesCourse({ course_name: null, title: 'Pharmacology' }, 'EMS 121', 'Pharmacology'), true);
  assert.equal(blockMatchesCourse({ course_name: null, title: 'EMS 121 Pharmacology lab' }, 'EMS 121', 'Pharmacology'), false);
  assert.equal(blockMatchesCourse({ course_name: 'Other', title: 'EMS 121 Pharmacology' }, 'EMS 121', 'Pharmacology'), false);
  assert.equal(blockMatchesCourse({ course_name: null, title: null }, 'EMS 121', 'Pharmacology'), false);
});
test('courseMatchFilterParts covers the null-course_name title spellings', () => {
  const f = courseMatchFilterParts('EMS 121', 'Pharmacology', v => `"${v}"`);
  assert.ok(f.includes('and(course_name.is.null,title.eq."EMS 121 Pharmacology")'));
  assert.ok(f.includes('course_name.eq."Pharmacology"'));
});
test('compareInstructorDryRun: agreement is empty, any mismatch is named, order does not matter', () => {
  const k = courseKey('EMS 121', 'Pharmacology');
  assert.deepEqual(compareInstructorDryRun({ [k]: ['a', 'b'] }, [{ course_key: k, instructor_ids: ['b', 'a'] }]), []);
  assert.equal(compareInstructorDryRun({ [k]: ['a'] }, [{ course_key: k, instructor_ids: [] }]).length, 1);
  assert.equal(compareInstructorDryRun({ [k]: [] }, undefined).length, 1);
  assert.equal(compareInstructorDryRun({}, [{ course_key: k, instructor_ids: [] }]).length, 1);
});
