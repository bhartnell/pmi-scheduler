import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  startingInstructorIds, otherCourseRows, courseDays, instructorFields, siblingsNeedingInstructors, pickableTeachers,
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
