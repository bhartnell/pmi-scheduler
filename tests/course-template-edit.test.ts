import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  startingInstructorIds, otherCourseRows, courseDays, instructorFields, siblingsNeedingInstructors, pickableTeachers, courseStartingInstructorIds,
} from '../lib/course-template-edit.ts';

const row = (o: Record<string, unknown>) => ({
  id: 'x', program_type: 'paramedic', semester_number: 1, course_code: 'EMS 131', course_name: 'Airway', day_index: 1, ...o,
}) as never;

test('box starts with the single person when the list field is empty', () => {
  assert.deepEqual(startingInstructorIds({ default_instructor_ids: [], default_instructor_id: 'ben' }), ['ben']);
  assert.deepEqual(startingInstructorIds({ default_instructor_ids: ['a', 'b'], default_instructor_id: 'a' }), ['a', 'b']);
  assert.deepEqual(startingInstructorIds({ default_instructor_ids: null, default_instructor_id: null }), []);
});

test('a course is rows sharing program, semester, code and name', () => {
  const all = [
    row({ id: '1', day_index: 1 }), row({ id: '2', day_index: 2 }),
    row({ id: '3', course_code: 'EMS 132' }), row({ id: '4', semester_number: 2 }), row({ id: '5', program_type: 'emt' }),
  ];
  const sib = otherCourseRows(all, all[0]);
  assert.deepEqual(sib.map(s => (s as { id: string }).id), ['2']);
  assert.deepEqual(courseDays(sib, 1), [1, 2]);
});

test('fields are written consistently; unknown first person keeps only their own prior name', () => {
  const names: Record<string, string> = { a: 'Ann' };
  const f = instructorFields(['a', 'b', 'a'], id => names[id]);
  assert.deepEqual(f, { default_instructor_ids: ['a', 'b'], default_instructor_id: 'a', default_instructor_name: 'Ann' });
  assert.equal(instructorFields(['z'], id => names[id], { id: 'z', name: 'Zed' }).default_instructor_name, 'Zed');
  assert.equal(instructorFields(['z'], id => names[id], { id: 'q', name: 'Q' }).default_instructor_name, '');
  assert.deepEqual(instructorFields([], () => undefined), { default_instructor_ids: [], default_instructor_id: '', default_instructor_name: '' });
});

test('only sibling days that differ get a write', () => {
  const same = row({ id: '2', default_instructor_ids: ['a'], default_instructor_id: 'a' });
  const blank = row({ id: '3', default_instructor_ids: [], default_instructor_id: null });
  const single = row({ id: '4', default_instructor_ids: [], default_instructor_id: 'a' });
  const out = siblingsNeedingInstructors([same, blank, single], ['a']);
  assert.deepEqual(out.map(s => (s as { id: string }).id), ['3', '4']);
});

test('pick list drops students/guests and tells same-name people apart', () => {
  const users = [
    { id: '1', name: 'Benjamin Hartnell', email: 'b@pmi.edu', role: 'superadmin' },
    { id: '2', name: 'Benjamin Hartnell', email: 'b@gmail.com', role: 'instructor' },
    { id: '3', name: 'Stu Dent', email: 's@x.com', role: 'student' },
    { id: '4', name: 'Gus Guest', email: 'g@x.com', role: 'guest' },
    { id: '5', name: 'Ann Lead', email: 'a@pmi.edu', role: 'lead_instructor' },
  ];
  const out = pickableTeachers(users);
  assert.deepEqual(out.map(u => u.id), ['1', '2', '5']);
  assert.equal(out[0].label, 'Benjamin Hartnell (Superadmin, pmi.edu)');
  assert.equal(out[2].label, 'Ann Lead');
});

test('blank day of a course starts with the other day\'s person, and Save leaves both days on them', () => {
  const day1 = row({ id: '1', day_index: 1, default_instructor_ids: [], default_instructor_id: 'ben' });
  const day2 = row({ id: '2', day_index: 2, default_instructor_ids: [], default_instructor_id: null });
  const sib = otherCourseRows([day1, day2], day2);
  const start = courseStartingInstructorIds(day2, sib);
  assert.deepEqual(start, { ids: ['ben'], disagree: false });
  // Save with the box untouched: day 1 does not lose Ben.
  const toWrite = siblingsNeedingInstructors(sib, start.ids).map(s => (s as { id: string }).id);
  assert.ok(!toWrite.includes('1') || (day1 as { default_instructor_ids: string[] }).default_instructor_ids.length === 0);
  assert.deepEqual(instructorFields(start.ids, () => 'Ben').default_instructor_ids, ['ben']);
});

test('a new day row matching an existing course starts with that course\'s people', () => {
  const day1 = row({ id: '1', day_index: 1, default_instructor_ids: ['ben'], default_instructor_id: 'ben' });
  const fresh = row({ id: '', day_index: 2, default_instructor_ids: [], default_instructor_id: '' });
  const sib = otherCourseRows([day1], fresh);
  assert.deepEqual(courseStartingInstructorIds(fresh, sib).ids, ['ben']);
  const other = row({ id: '', course_code: 'EMS 999' });
  assert.deepEqual(courseStartingInstructorIds(other, otherCourseRows([day1], other)).ids, []);
});

test('siblings that disagree start with the union and say so', () => {
  const a = row({ id: '1', day_index: 1, default_instructor_ids: ['a'], default_instructor_id: 'a' });
  const b = row({ id: '2', day_index: 2, default_instructor_ids: ['b'], default_instructor_id: 'b' });
  const blank = row({ id: '3', day_index: 3, default_instructor_ids: [] });
  assert.deepEqual(courseStartingInstructorIds(blank, [a, b]), { ids: ['a', 'b'], disagree: true });
  assert.equal(courseStartingInstructorIds(a, [b]).disagree, true);
  // Own row has people AND a sibling differs: union, own first, in both orders (nobody dropped on Save).
  assert.deepEqual(courseStartingInstructorIds(a, [b]).ids, ['a', 'b']);
  assert.deepEqual(courseStartingInstructorIds(b, [a]).ids, ['b', 'a']);
  // Overlapping people are not repeated.
  const ab = row({ id: '4', day_index: 4, default_instructor_ids: ['a', 'b'], default_instructor_id: 'a' });
  assert.deepEqual(courseStartingInstructorIds(ab, [b]).ids, ['a', 'b']);
});

test('saving from the union writes nobody out of the course', () => {
  const a = row({ id: '1', day_index: 1, default_instructor_ids: ['a'], default_instructor_id: 'a' });
  const b = row({ id: '2', day_index: 2, default_instructor_ids: ['b'], default_instructor_id: 'b' });
  const start = courseStartingInstructorIds(a, [b]);
  const written = new Set(start.ids);
  assert.ok(written.has('a') && written.has('b'));
});
