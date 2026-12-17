import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectGroupYear, termFlags, type YearTerm } from '../lib/semester-year-plan.ts';
import { followGroupCells, termSuggestions } from '../lib/semester-year-follow.ts';
import { unsavedTermDates, visibleTerms, previewLock } from '../lib/semester-year-run.ts';
import {
  clearTermDates, dropExistingStandIns, mergeCellEdit, patchTermDate, reconcileTermDates, termHasStarted, termLengthHint,
} from '../lib/semester-year-draft.ts';

// The real terms on file (Wed 12-16-2026) and the one break saved.
const terms: YearTerm[] = [
  { id: 'su26', name: 'Summer 2026', start_date: '2026-05-11', end_date: '2026-08-21' },
  { id: 'fa26', name: 'Fall 2026', start_date: '2026-08-01', end_date: '2026-12-31' },
  { id: 'sp27', name: 'Spring 2027', start_date: '2027-01-18', end_date: '2027-04-30' },
  { id: 'su27', name: 'Summer 2027', start_date: '2027-05-10', end_date: '2027-08-20' },
  { id: 'fa27', name: 'Fall 2027', start_date: '2027-08-30', end_date: '2027-12-10' },
  { id: 'sp28', name: 'Spring 2028', start_date: '2028-01-05', end_date: '2028-04-21' },
  { id: 'su28', name: 'Summer 2028', start_date: '2028-05-01', end_date: '2028-08-11' },
];
const winter = [{ start_date: '2026-12-23', end_date: '2027-01-06', label: 'Winter Break', kind: 'break' as const }];
const TODAY = '2026-12-16';
const fa26 = terms[1];
const typedFall = { fa26: { start_date: '2026-08-31', end_date: '2026-12-11' } };

test('item 1: a term with typed unsaved dates is a column even when the typed last day is before today', () => {
  const shownTyped = terms.map(t => ({ ...t, ...(typedFall as Record<string, { start_date: string; end_date: string }>)[t.id] }));
  const unsaved = unsavedTermDates(typedFall, terms);
  assert.deepEqual(unsaved, ['fa26']);
  // The old call (shown dates only, no cell in it) lost the column; the saved-date call keeps it.
  const old = visibleTerms(shownTyped, new Set(), TODAY).map(t => t.id);
  assert.ok(!old.includes('fa26'), 'documents the old lock-out');
  const now = visibleTerms(shownTyped, new Set(), TODAY, { saved: terms, typedIds: new Set(unsaved) }).map(t => t.id);
  assert.ok(now.includes('fa26'));
  // Judged from SAVED dates alone it is still a column today (saved last day Dec 31).
  assert.ok(visibleTerms(shownTyped, new Set(), TODAY, { saved: terms }).some(t => t.id === 'fa26'));
  // A truly finished, untouched term still hides.
  assert.ok(!now.includes('su26'));
});

test('item 2/13: putting the saved dates back clears the typed dates and the lock', () => {
  assert.ok(previewLock(['Fall 2026']));
  const back = clearTermDates(typedFall, 'fa26');
  assert.deepEqual(unsavedTermDates(back, terms), []);
  assert.equal(previewLock([]), null);
});

test('item 3: Fall 2026 (started) gets no suggestion and no length hint; the typed term list is still fine', () => {
  const shown = terms.map(t => ({ ...t, ...(typedFall as Record<string, { start_date: string; end_date: string }>)[t.id] }));
  const s = termSuggestions(terms, terms, winter, 1, new Set(), 15, TODAY);
  assert.equal(s.find(x => x.termId === 'fa26'), undefined, 'Fall 2026 overlaps Summer 2026 but has started');
  const s2 = termSuggestions(shown, terms, winter, 1, new Set(), 15, TODAY);
  assert.equal(s2.find(x => x.termId === 'fa26'), undefined);
  assert.equal(termHasStarted(fa26, TODAY), true);
  assert.equal(termHasStarted(terms[2], TODAY), false);
  // The length line Fall 2026 would have got (child 4): exists as a rule, the grid skips it for a started term.
  assert.ok(termLengthHint(fa26, winter), "the saved Aug 1 to Dec 31 would draw a length line");
});

test('item 4: the real terms on file give no suggestion at all (Spring 2027 and Spring 2028 go quiet)', () => {
  const s = termSuggestions(terms, terms, winter, 1, new Set(), 15, TODAY);
  assert.equal(s.length, 0);
  assert.equal(s.find(x => x.termId === 'sp27'), undefined);
  assert.equal(s.find(x => x.termId === 'sp28'), undefined);
});

test('item 4: still offered when an earlier term was typed, or the term overlaps the one before it', () => {
  const typed = terms.map(t => (t.id === 'su27' ? { ...t, end_date: '2027-08-06' } : t));
  const after = termSuggestions(typed, terms, winter, 1, new Set(), 15, TODAY);
  assert.equal(after.find(x => x.termId === 'fa27')?.reason, 'earlier_term_changed');
  const overlap = terms.map(t => (t.id === 'su27' ? { ...t, end_date: '2027-09-10' } : t));
  const o = termSuggestions(overlap, terms.map(t => (t.id === 'su27' ? { ...t, end_date: '2027-09-10' } : t)), winter, 1, new Set(), 15, TODAY);
  assert.equal(o.find(x => x.termId === 'fa27')?.reason, 'does_not_line_up');
});

test('item 5: a suggestion never starts in the days before a saved break; it starts after it and says so', () => {
  // Fall 2026 typed to end Dec 11: +1 week off = Mon Dec 21; Winter Break starts Dec 23 -> start after it.
  const typed = terms.map(t => (t.id === 'fa26' ? { ...t, start_date: '2026-08-31', end_date: '2026-12-11' } : t));
  const s = termSuggestions(typed, terms, winter, 1, new Set(), 15, TODAY);
  const sp = s.find(x => x.termId === 'sp27');
  assert.ok(sp);
  assert.equal(sp!.start_date, '2027-01-11');
  assert.match(sp!.words, /after Winter Break/);
  assert.doesNotMatch(sp!.words, /No winter break is saved/);
});

test('item 5: no winter break saved for December 2027 -> the suggestion says it ignores it', () => {
  const typed = terms.map(t => (t.id === 'fa27' ? { ...t, end_date: '2027-12-03' } : t));
  const s = termSuggestions(typed, terms, winter, 1, new Set(), 15, TODAY);
  const sp = s.find(x => x.termId === 'sp28');
  assert.ok(sp);
  assert.match(sp!.words, /No winter break is saved for December 2027, so this suggestion ignores it\./);
});

test('item 6: the term suggestion text stays plain when nothing special applies', () => {
  const typed = terms.map(t => (t.id === 'sp27' ? { ...t, end_date: '2027-05-07' } : t));
  const s = termSuggestions(typed, terms, [], 1, new Set(), 15, TODAY);
  assert.match(s.find(x => x.termId === 'su27')!.words, /^Suggested: .*15 class weeks\)\.$/);
});

test('item 7: a group on its own dates is a calm flag, not an amber one; a real overlap stays amber', () => {
  const cells = [{ termId: 'sp27', start: '2026-12-21', end: '2027-04-13', ownDates: true, label: 'PM Group 15 semester 3' }];
  const f = termFlags(terms, cells);
  assert.ok(f.some(x => x.kind === 'cells_outside' && x.calm));
  const overlap = f.filter(x => x.kind === 'overlap');
  assert.ok(overlap.length > 0 && overlap.every(x => !x.calm), 'Summer/Fall 2026 overlap is a real problem');
});

test('item 8: an emptied term box goes back to the saved date, never an empty one', () => {
  const typed = patchTermDate({}, fa26, 'end_date', '2026-12-11');
  assert.deepEqual(typed.fa26, { start_date: '2026-08-01', end_date: '2026-12-11' });
  const emptied = patchTermDate(typed, fa26, 'end_date', '');
  assert.deepEqual(emptied, {}, 'back to saved on both boxes = nothing typed');
  const half = patchTermDate(patchTermDate({}, fa26, 'start_date', '2026-08-31'), fa26, 'end_date', '');
  assert.deepEqual(half.fa26, { start_date: '2026-08-31', end_date: '2026-12-31' });
  assert.deepEqual(unsavedTermDates(emptied, terms), []);
});

test('item 8: an emptied cell box goes back to the worked-out date', () => {
  const e = mergeCellEdit<{ first?: string; last?: string; labs?: boolean }>({ first: '2027-01-21', labs: true }, { first: '' });
  assert.deepEqual(e, { labs: true });
  const cells = projectGroupYear({
    cohortId: 'g', weekdays: [4, 5], recorded: [], entered: { stage_number: 1, start_date: '2027-01-21' },
    terms, ranges: [], weeksOff: 1, termsWithClassDays: new Set(), hasOnGround: () => true,
  });
  const ctx = { weekdays: [4, 5], ranges: [], weeksOff: 1 };
  // Even a stored empty string (an old draft) is "not typed".
  const eff = followGroupCells(cells, { 2: { first: '', last: '' } }, ctx);
  assert.equal(eff[1].first, followGroupCells(cells, {}, ctx)[1].first);
  assert.equal(eff[1].last, followGroupCells(cells, {}, ctx)[1].last);
  assert.equal(eff[1].typed, false);
});

test('item 11: a restored stand-in for a group that exists now is dropped; one made this session stays', () => {
  const starts = [
    { key: 'new-PM-1', abbr: 'PM' as const, groupNumber: 16, days: [4, 5], first: '2027-01-21' },
    { key: 'new-EMT-2', abbr: 'EMT' as const, groupNumber: 9, days: [1], first: '2027-01-21' },
  ];
  const groups = [{ program_abbreviation: 'PM', cohort_number: 16 }, { program_abbreviation: 'PM', cohort_number: 15 }];
  const r = dropExistingStandIns(starts, groups, new Set());
  assert.deepEqual(r.dropped.map(n => n.key), ['new-PM-1']);
  assert.deepEqual(r.kept.map(n => n.key), ['new-EMT-2']);
  assert.deepEqual(dropExistingStandIns(starts, groups, new Set(['new-PM-1'])).dropped, []);
});

test('item 12: a recorded cell always shows its recorded dates, whatever was typed', () => {
  const rec = [{ semester_id: 'sp27', stage_number: 3, start_date: '2026-12-21', end_date: '2027-04-13' }];
  const cells = projectGroupYear({
    cohortId: 'g15', weekdays: [2], recorded: rec, terms, ranges: winter, weeksOff: 1,
    termsWithClassDays: new Set(), hasOnGround: () => true,
  });
  const eff = followGroupCells(cells, { 3: { first: '2027-02-02', last: '2027-05-05' }, 4: {} }, { weekdays: [2], ranges: winter, weeksOff: 1 });
  assert.equal(eff[0].first, '2026-12-21');
  assert.equal(eff[0].last, '2027-04-13');
  assert.equal(eff[0].typed, false);
  // Semester 4 follows the recorded dates, not the leftover typed ones.
  const clean = followGroupCells(cells, {}, { weekdays: [2], ranges: winter, weeksOff: 1 });
  assert.equal(eff[1].first, clean[1].first);
});

test('item 13: restored term dates equal to the saved ones, or for no term, are dropped', () => {
  const r = reconcileTermDates({ fa26: { start_date: '2026-08-01', end_date: '2026-12-31' }, gone: { start_date: '2026-01-01', end_date: '2026-02-01' }, sp27: { start_date: '2027-01-25', end_date: '2027-04-30' } }, terms);
  assert.deepEqual(Object.keys(r), ['sp27']);
});
