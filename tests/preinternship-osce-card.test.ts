import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mapStudentsByEmail } from '../lib/preinternship-students.ts';
import { filterToCohortEvents } from '../lib/osce-results.ts';
import { blankEdit, buildCsv, summaryPlain, summaryStandalone, type SaRecord } from '../lib/preinternship-review.ts';
import { AccessError, createPreinternshipService, type Actor, type Store } from '../lib/preinternship.ts';

const rec: SaRecord = {
  name: 'Pat Student', cohort: 'Group 14', email: 'pat@example.com', submittedAt: '2026-10-20T00:00:00.000Z',
  ratings: { lead: 4, judg: 3, crit: 3, pcom: 2, team: 3, fdbk: 3, prof: 3, comp: 2, init: 3, advo: 3 },
  scenarios: { s1: 'A', s2: 'A', s3: 'B', s4: 'D', s5: 'C' },
  reflections: { r1: 'x', r2: 'y', r3: 'z' },
  prefs: { learn: 0, feedback: 1, autonomy: 0, challenges: [0, 4] },
};

test('cohort event scope: same-surname row from another event is excluded when the cohort has its own event', () => {
  const pool = [
    { id: 'a', event_id: 'fall' },
    { id: 'b', event_id: 'spring-other-cohort' },
    { id: 'c', event_id: null },
  ];
  assert.deepEqual(filterToCohortEvents(pool, ['fall']).map(r => r.id), ['a']);
});

test('cohort event scope: falls back to every row when no event carries the cohort', () => {
  const pool = [{ id: 'a', event_id: 'x' }, { id: 'b', event_id: null }];
  assert.equal(filterToCohortEvents(pool, []).length, 2);
});

test('agency outputs contain no OSCE content', () => {
  const edit = blankEdit();
  const outs = [summaryStandalone(rec, edit), summaryPlain(rec, edit), buildCsv([{ rec, edit }])];
  for (const o of outs) assert.doesNotMatch(o, /osce/i);
});

test('student role is refused by listResponses (403)', async () => {
  const store = { async listResponses() { return []; } } as unknown as Store;
  const svc = createPreinternshipService(store);
  const student: Actor = { id: 's1', role: 'student', email: 's@x.edu', cohortId: 'c1' };
  await assert.rejects(() => svc.listResponses(student), (e) => e instanceof AccessError && e.status === 403);
});

test('review page passes the new card props and the card keeps defaults for the student page', () => {
  const page = readFileSync('app/clinical/pre-internship-review/page.tsx', 'utf8');
  assert.match(page, /<StudentOsceResultsCard[\s\S]*defaultExpanded[\s\S]*showAllNotes[\s\S]*cohortEventsOnly[\s\S]*emptyText=/);
  assert.ok(page.indexOf('OSCE results') < page.indexOf('Academic standing</h3>'));
  const card = readFileSync('components/osce/StudentOsceResultsCard.tsx', 'utf8');
  assert.match(card, /defaultExpanded = false/);
  assert.match(card, /showAllNotes = false/);
  assert.match(card, /cohortEventsOnly = false/);
  const student = readFileSync('app/academics/students/[id]/page.tsx', 'utf8');
  assert.doesNotMatch(student, /<StudentOsceResultsCard[^>]*(defaultExpanded|showAllNotes|cohortEventsOnly)/);
});

test('failed load, unlinked submission, embedded and case-insensitive lookup are wired', () => {
  const card = readFileSync('components/osce/StudentOsceResultsCard.tsx', 'utf8');
  assert.match(card, /setLoadError\(true\)/);
  assert.match(card, /Could not load OSCE results\. Refresh to try again\./);
  assert.match(card, /if \(loadError && emptyText\)[\s\S]*if \(results\.length === 0\)/);
  assert.match(card, /\{!embedded && \(/);
  assert.match(card, /data-testid="osce-factor-notes"/);
  const page = readFileSync('app/clinical/pre-internship-review/page.tsx', 'utf8');
  assert.match(page, /not linked to a student record/);
  assert.match(page, /\n\s+embedded\n/);
  const server = readFileSync('lib/preinternship-server.ts', 'utf8');
  assert.match(server, /mapStudentsByEmail/);
  assert.doesNotMatch(server, /email\.ilike/);
  assert.match(readFileSync('lib/preinternship-students.ts', 'utf8'), /wanted\.has\(key\)/);
});

test('mapStudentsByEmail: exact match', () => {
  const r = mapStudentsByEmail([{ id: 's1', email: 'a@x.com' }], ['a@x.com']);
  assert.equal(r.studentIdByEmail.get('a@x.com'), 's1');
});
test('mapStudentsByEmail: case-different match found through the cohort', () => {
  const r = mapStudentsByEmail([{ id: 's1', email: 'A@X.com', is_test: true }], ['a@x.com']);
  assert.equal(r.studentIdByEmail.get('a@x.com'), 's1');
  assert.ok(r.testEmails.has('a@x.com'));
});
test('mapStudentsByEmail: same student from both queries is one student', () => {
  const row = { id: 's1', email: 'a@x.com' };
  assert.equal(mapStudentsByEmail([row, { ...row }], ['a@x.com']).studentIdByEmail.get('a@x.com'), 's1');
});
test('mapStudentsByEmail: two different students with one email stay null', () => {
  const r = mapStudentsByEmail([{ id: 's1', email: 'a@x.com' }, { id: 's2', email: 'A@x.com' }], ['a@x.com']);
  assert.equal(r.studentIdByEmail.get('a@x.com'), null);
});
test('mapStudentsByEmail: no match is null', () => {
  const r = mapStudentsByEmail([{ id: 's1', email: 'b@x.com' }], ['a@x.com']);
  assert.equal(r.studentIdByEmail.get('a@x.com') ?? null, null);
});
