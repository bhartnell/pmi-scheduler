import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  draftHasContent,
  dropFinishedCells,
  emptyDraft,
  maxNewStartSeq,
  parseDraft,
  serializeDraft,
  termAfterLengthWords,
  termLengthHint,
  whichSemesterWarning,
  type GridDraft,
} from '../lib/semester-year-draft.ts';
import { followGroupCells } from '../lib/semester-year-follow.ts';
import { projectGroupYear, type YearTerm } from '../lib/semester-year-plan.ts';

const full: GridDraft = {
  ticks: { 'g1:2': true, 'g1:3': false },
  edits: { 'g1:2': { first: '2027-05-10', last: '2027-08-20', days: [4, 5], later: [4], labs: true } },
  choice: { 'g1:2': { 'PMD101': ['i1', 'i2'] } },
  entered: { g14: { stage: '4', start: '2027-01-21' } },
  newStarts: [{ key: 'new-PM-3', abbr: 'PM', groupNumber: 18, days: [4, 5], first: '2027-08-30' }],
  termDates: { sp: { start_date: '2027-01-18', end_date: '2027-04-30' } },
};

test('storage round trip: everything typed comes back exactly', () => {
  const back = parseDraft(serializeDraft(full, '2026-12-16T22:00:00.000Z'));
  assert.ok(back);
  assert.deepEqual(back!.draft, full);
  assert.equal(back!.savedAt, '2026-12-16T22:00:00.000Z');
  assert.equal(maxNewStartSeq(back!.draft.newStarts), 3);
});

test('damaged or foreign storage returns nothing, never a wrong date', () => {
  assert.equal(parseDraft(null), null);
  assert.equal(parseDraft('not json'), null);
  assert.equal(parseDraft(JSON.stringify({ v: 2, savedAt: 'x', draft: {} })), null);
  const bad = JSON.stringify({
    v: 1, savedAt: 'x',
    draft: { ticks: { a: 'yes' }, edits: { a: { first: '1/21/2027', days: [9] }, b: { last: '2027-04-30' } }, newStarts: [{ key: 'x', abbr: 'PM' }], termDates: { t: { start_date: 'soon', end_date: '2027-01-01' } } },
  });
  const p = parseDraft(bad)!;
  assert.deepEqual(p.draft.ticks, {});
  assert.deepEqual(p.draft.edits, { b: { last: '2027-04-30' } });
  assert.deepEqual(p.draft.newStarts, []);
  assert.deepEqual(p.draft.termDates, {});
  assert.equal(draftHasContent(emptyDraft()), false);
  assert.equal(draftHasContent(p.draft), true);
});

test('a finished cell is dropped; a finished new start goes with its first semester', () => {
  const after = dropFinishedCells(full, ['g1:2', 'new-PM-3:1']);
  assert.deepEqual(after.ticks, { 'g1:3': false });
  assert.deepEqual(after.edits, {});
  assert.deepEqual(after.choice, {});
  assert.deepEqual(after.newStarts, []);
  assert.deepEqual(after.entered, full.entered);
  assert.deepEqual(after.termDates, full.termDates);
});

test("Group 14: entered 3 starting 1/21/2027 warns 'did you mean semester 4'; a warning only", () => {
  const base = { label: 'PM Group 14', enteredStage: '3', enteredStart: '2027-01-21', currentSemester: 3, lastTermWithClassDays: { name: 'Fall 2026', end_date: '2026-12-18' } };
  const w = whichSemesterWarning(base);
  assert.match(w!, /PM Group 14 already ran semester 3/);
  assert.match(w!, /Fall 2026, which ends Dec 18, 2026/);
  assert.match(w!, /Did you mean semester 4\?$/);
  // entering the next semester is quiet
  assert.equal(whichSemesterWarning({ ...base, enteredStage: '4' }), null);
  // a day inside the term already holding class days is quiet
  assert.equal(whichSemesterWarning({ ...base, enteredStart: '2026-11-01' }), null);
  // nothing entered yet, or nothing known: quiet
  assert.equal(whichSemesterWarning({ ...base, enteredStage: '' }), null);
  assert.equal(whichSemesterWarning({ ...base, lastTermWithClassDays: null }), null);
  assert.equal(whichSemesterWarning({ ...base, currentSemester: null }), null);
});

const summer: YearTerm = { id: 'su', name: 'Summer 2027', start_date: '2027-05-10', end_date: '2027-08-31' };
test('a term that is not 15 class weeks says so and suggests its 15th-week end (Summer 2027, live case)', () => {
  const h = termLengthHint(summer, [])!;
  assert.ok(h);
  assert.equal(h.suggestedLast, '2027-08-20');
  assert.equal(h.classWeeks, 16);
  assert.match(h.words, /^Summer 2027 is 16 class weeks \(1 over 15\)\. Suggested last day Aug 20, 2027\.$/);
  assert.match(termAfterLengthWords(summer, h), /Summer 2027 is 16 class weeks.*starts from its last day, Aug 31, 2027\.$/);
  // a term of exactly 15 weeks gets no hint
  assert.equal(termLengthHint({ ...summer, end_date: '2027-08-20' }, []), null);
});

test('paramedic semester 3: the followed last day uses the real from-week-2 default (first day only)', () => {
  const terms: YearTerm[] = [
    { id: 'sp', name: 'Spring 2027', start_date: '2027-01-18', end_date: '2027-04-30' },
    { id: 'su', name: 'Summer 2027', start_date: '2027-05-10', end_date: '2027-08-31' },
    { id: 'fa', name: 'Fall 2027', start_date: '2027-08-30', end_date: '2027-12-10' },
  ];
  const cells = projectGroupYear({
    cohortId: 'g', weekdays: [4, 5], recorded: [], entered: { stage_number: 1, start_date: '2027-01-21' },
    terms, ranges: [], weeksOff: 1, maxStage: 4, termsWithClassDays: new Set(), hasOnGround: () => true,
  });
  const base = { weekdays: [4, 5], ranges: [], weeksOff: 1 };
  const old = followGroupCells(cells, { 1: { first: '2027-01-28' } }, base);
  const real = followGroupCells(cells, { 1: { first: '2027-01-28' } }, { ...base, oneDayLaterStages: [3] });
  // Semesters 1, 2 and 4 are unchanged by the setting; semester 3's last day agrees with its own 15-week count.
  assert.equal(real[0].last, old[0].last);
  assert.equal(real[1].last, old[1].last);
  const wk = (first: string, last: string) => Math.round((Date.parse(last) - Date.parse(first)) / (7 * 86400000));
  assert.ok(wk(real[2].first, real[2].last) >= wk(old[2].first, old[2].last), 'one class day a week from week 2 runs the semester at least as long');
  assert.notEqual(real[2].last, old[2].last);
});
