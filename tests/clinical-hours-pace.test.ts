import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cohortPace, studentPace, parseDay, datesLoadState } from '../lib/clinical-hours-pace.ts';

const now = new Date(2026, 10, 1, 12); // 2026-11-01

test('dates missing: no projection, no flags', () => {
  assert.equal(cohortPace({ avgEarned: 100, required: 290, clinicalsBegin: null, hoursDue: '2026-12-11', now }).kind, 'dates-not-set');
  assert.equal(cohortPace({ avgEarned: 100, required: 290, clinicalsBegin: '2026-08-24', hoursDue: null, now }).kind, 'dates-not-set');
  assert.equal(studentPace(100, 290, null, null, now), 'unknown');
});

test('pace is measured from clinicals begin, not program start', () => {
  // 8 weeks since clinicals began, 160h earned => 20 h/wk => 6.5 wks left
  const begin = '2026-09-06'; // 8 weeks before 11-01
  const p = cohortPace({ avgEarned: 160, required: 290, clinicalsBegin: begin, hoursDue: '2026-12-11', now });
  assert.equal(p.kind, 'projected');
  if (p.kind === 'projected') {
    assert.ok(Math.abs(p.hoursPerWeek - 20) < 0.5);
    assert.ok(p.weeksLate > 0 && p.weeksLate < 1); // projects ~Dec 16 vs due Dec 11
  }
});

test('late: projected after due date reports weeks late', () => {
  const p = cohortPace({ avgEarned: 50, required: 290, clinicalsBegin: '2026-09-06', hoursDue: '2026-12-11', now });
  assert.equal(p.kind, 'projected');
  if (p.kind === 'projected') assert.ok(p.weeksLate > 1);
});

test('complete cohort', () => {
  assert.equal(cohortPace({ avgEarned: 290, required: 290, clinicalsBegin: '2026-09-06', hoursDue: '2026-12-11', now }).kind, 'complete');
});

test('not started / no hours yet', () => {
  assert.equal(cohortPace({ avgEarned: 0, required: 290, clinicalsBegin: '2026-12-01', hoursDue: '2027-03-01', now }).kind, 'not-started');
  assert.equal(cohortPace({ avgEarned: 0, required: 290, clinicalsBegin: '2026-09-06', hoursDue: '2026-12-11', now }).kind, 'no-pace');
});

test('end before begin is invalid, not guessed', () => {
  assert.equal(cohortPace({ avgEarned: 10, required: 290, clinicalsBegin: '2026-12-11', hoursDue: '2026-09-06', now }).kind, 'invalid-dates');
});

test('student pace uses the clinicals window', () => {
  // window 2026-09-06..2026-12-11 (~14.1 wks), now ~8 wks in => proportional ~164h
  assert.equal(studentPace(60, 290, '2026-09-06', '2026-12-11', now), 'behind');
  assert.equal(studentPace(165, 290, '2026-09-06', '2026-12-11', now), 'on-track');
  assert.equal(studentPace(250, 290, '2026-09-06', '2026-12-11', now), 'ahead');
  assert.equal(studentPace(0, 290, '2027-01-01', '2027-04-01', now), 'unknown'); // before begin
});

test('parseDay keeps the calendar day', () => {
  const d = parseDay('2026-12-11');
  assert.equal(d?.getDate(), 11);
  assert.equal(parseDay('nope'), null);
});

test('dates load failure is distinct from not-set', () => {
  assert.equal(datesLoadState(null), 'error');
  assert.equal(datesLoadState({ success: false }), 'error');
  assert.equal(datesLoadState({ success: true }), 'loaded');
});

test('dates route: GET needs instructor, POST needs lead_instructor', () => {
  const src = readFileSync(new URL('../app/api/clinical/hours/dates/route.ts', import.meta.url), 'utf8');
  const get = src.slice(src.indexOf('export async function GET'), src.indexOf('export async function POST'));
  const post = src.slice(src.indexOf('export async function POST'));
  assert.match(get, /requireAuth\('instructor'\)/);
  assert.match(post, /requireAuth\('lead_instructor'\)/);
});
