import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectGroupYear, type YearTerm } from '../lib/semester-year-plan.ts';
import {
  followGroupCells,
  groupOnOwnDates,
  missingTermChain,
  overlapWords,
  termSuggestions,
  doesNotFollowWords,
} from '../lib/semester-year-follow.ts';

const THU_FRI = [4, 5];
const terms: YearTerm[] = [
  { id: 'sp', name: 'Spring 2027', start_date: '2027-01-18', end_date: '2027-04-30' },
  { id: 'su', name: 'Summer 2027', start_date: '2027-05-10', end_date: '2027-08-31' },
  { id: 'fa', name: 'Fall 2027', start_date: '2027-08-30', end_date: '2027-12-10' },
];
const ctx = { weekdays: THU_FRI, ranges: [], weeksOff: 1 };

function group(start: string, maxStage = 4) {
  return projectGroupYear({
    cohortId: 'g', weekdays: THU_FRI, recorded: [], entered: { stage_number: 1, start_date: start },
    terms, ranges: [], weeksOff: 1, maxStage, termsWithClassDays: new Set(), hasOnGround: () => true,
  });
}

test('nothing typed: every cell is exactly the layout (no follow marks)', () => {
  const cells = group('2027-01-21');
  const eff = followGroupCells(cells, {}, ctx);
  assert.deepEqual(eff.map(e => [e.first, e.last]), cells.map(c => [c.start, c.end]));
  assert.ok(eff.every(e => e.follows === null && !e.doesNotFollow && !e.overlapsPrevious));
});

test('a typed first day moves every untouched later cell, and says it follows', () => {
  const cells = group('2027-01-21');
  const eff = followGroupCells(cells, { 1: { first: '2027-02-04' } }, ctx);
  assert.equal(eff[0].first, '2027-02-04');
  assert.equal(eff[0].typed, true);
  assert.equal(eff[1].follows, 1);
  assert.ok(eff[1].first > cells[1].start);
  assert.ok(eff[1].first > eff[0].last);
  assert.equal(eff[2].follows, 2);
  assert.ok(eff.every((e, i) => i === 0 || !e.overlapsPrevious));
});

test('a typed later cell is NOT moved; it says how far off it is and offers the follow dates', () => {
  const cells = group('2027-01-21');
  const eff = followGroupCells(cells, { 1: { first: '2027-02-04' }, 2: { first: '2027-08-26', last: '2027-12-03' } }, ctx);
  assert.equal(eff[1].first, '2027-08-26');
  assert.equal(eff[1].last, '2027-12-03');
  assert.equal(eff[1].typed, true);
  assert.ok(eff[1].doesNotFollow, 'typed cell no longer lines up');
  assert.equal(eff[1].doesNotFollow?.prevStage, 1);
  assert.match(doesNotFollowWords(eff[1].doesNotFollow!), /^does not follow: starts \d+ weeks? after semester 1 ends$/);
  // The cell after the typed one follows the typed one's dates.
  assert.equal(eff[2].follows, 2);
});

test('Group 17 case: semester 3 typed Jan 10 to Apr 18 2028 while semester 4 stays Apr 10: overlap is flagged, warning follows the typed dates', () => {
  const t2: YearTerm[] = [...terms, { id: 'sp28', name: 'Spring 2028', start_date: '2028-01-10', end_date: '2028-04-28' }];
  const cells = projectGroupYear({
    cohortId: 'g17', weekdays: THU_FRI, recorded: [], entered: { stage_number: 2, start_date: '2027-08-26' },
    terms: t2, ranges: [], weeksOff: 1, maxStage: 4, termsWithClassDays: new Set(), hasOnGround: () => true,
  });
  const s3 = cells.find(c => c.stage === 3)!;
  assert.ok(s3.winter, 'laid out across late December with no break entered');
  // Typed: semester 3 Jan 10 to Apr 18 2028; semester 4 typed as the old Apr 10 to Jul 18 2028.
  const eff = followGroupCells(cells, { 3: { first: '2028-01-10', last: '2028-04-18' }, 4: { first: '2028-04-10', last: '2028-07-18' } }, ctx);
  const e3 = eff.find(e => e.stage === 3)!;
  const e4 = eff.find(e => e.stage === 4)!;
  assert.equal(e3.winter, null, 'warning is worked out from the dates now in the cell');
  assert.equal(e4.overlapsPrevious, true);
  const words = overlapWords('PM Group 17', eff);
  assert.equal(words.length, 1);
  assert.match(words[0], /semester 4 starts Apr 10, 2028, on or before semester 3 ends Apr 18, 2028/);
  // An untouched semester 4 follows instead of overlapping.
  const fixed = followGroupCells(cells, { 3: { first: '2028-01-10', last: '2028-04-18' } }, ctx);
  const f4 = fixed.find(e => e.stage === 4)!;
  assert.equal(f4.overlapsPrevious, false);
  assert.ok(f4.first > '2028-04-18');
  assert.equal(overlapWords('PM Group 17', fixed).length, 0);
});

test('a recorded cell keeps its recorded dates even when the one before changes', () => {
  const cells = projectGroupYear({
    cohortId: 'g', weekdays: THU_FRI,
    recorded: [
      { semester_id: 'sp', stage_number: 1, start_date: '2027-01-21', end_date: '2027-04-30' },
      { semester_id: 'su', stage_number: 2, start_date: '2027-05-13', end_date: '2027-08-20' },
    ],
    terms, ranges: [], weeksOff: 1, maxStage: 3, termsWithClassDays: new Set(), hasOnGround: () => true,
  });
  const eff = followGroupCells(cells, { 1: { last: '2027-05-07' } }, ctx);
  assert.equal(eff[1].first, '2027-05-13');
  assert.equal(eff[1].last, '2027-08-20');
  assert.equal(eff[1].follows, null);
  // The projected semester 3 follows the recorded semester 2, which did not move.
  assert.equal(eff[2].first, cells[2].start);
});

test('term suggestion on today\'s real terms: a typed Spring end moves the suggestion for Summer, nothing is filled', () => {
  const ranges: never[] = [];
  const typed = terms.map(t => (t.id === 'sp' ? { ...t, end_date: '2027-05-07' } : t));
  const s = termSuggestions(typed, terms, ranges, 1, new Set());
  const summer = s.find(x => x.termId === 'su');
  assert.ok(summer, 'Summer gets a suggestion after Spring was typed');
  // Spring now ends Fri May 7 -> +1 week off -> Monday May 17, 15 class weeks Mon-Fri -> ends Fri Aug 27.
  assert.equal(summer!.start_date, '2027-05-17');
  assert.equal(summer!.end_date, '2027-08-27');
  assert.match(summer!.words, /^Suggested: May 17, 2027 to Aug 27, 2027 \(previous term's last day \+ 1 week off, 15 class weeks\)\.$/);
  assert.equal(summer!.reason, 'earlier_term_changed');
});

test('real terms as they are: Summer lines up with Spring (no suggestion); Fall overlaps Summer (suggestion, in place of the overlap line)', () => {
  const s = termSuggestions(terms, terms, [], 1, new Set());
  assert.equal(s.find(x => x.termId === 'su'), undefined);
  const fall = s.find(x => x.termId === 'fa');
  assert.ok(fall);
  assert.equal(fall!.reason, 'does_not_line_up');
  assert.equal(fall!.start_date, '2027-09-13');
});

test('a term that already has class days says changing its dates does not move them', () => {
  const s = termSuggestions(terms, terms, [], 1, new Set(['fa']));
  assert.match(s.find(x => x.termId === 'fa')!.words, /This term already has class days; changing its dates does not move them\./);
});

test('missing terms: every one the timeline needs, from the term suggestion, after a saved break', () => {
  const brk = [{ start_date: '2027-12-18', end_date: '2028-01-07', label: 'Winter break', kind: 'break' as const }];
  const cells = [{ cohortId: 'g17', stage: 3, start: '2027-12-23' }, { cohortId: 'g17', stage: 4, start: '2028-04-10' }];
  const offers = missingTermChain(terms, '2028-07-18', cells, brk, 1);
  assert.ok(offers.length >= 2, 'Spring and Summer 2028 are both offered at once');
  assert.equal(offers[0].name, 'Spring 2028');
  // Fall 2027 ends Dec 10; +1 week off lands on Dec 20, inside the saved break, so it moves past it to Jan 10.
  assert.equal(offers[0].start_date, '2028-01-10');
  assert.equal(offers[1].name, 'Summer 2028');
  assert.ok(offers[1].start_date > offers[0].end_date);
  assert.ok(offers[offers.length - 1].end_date >= '2028-07-18');
  assert.equal(missingTermChain(terms, null, [], [], 1).length, 0);
});

test('a group whose recorded semester sits outside its term is on its own dates (Group 15)', () => {
  const rec = [{ semester_id: 'sp', start_date: '2026-12-21', end_date: '2027-04-13' }];
  assert.equal(groupOnOwnDates(rec, terms), true);
  assert.equal(groupOnOwnDates([{ semester_id: 'sp', start_date: '2027-01-21', end_date: '2027-04-30' }], terms), false);
});

// ---- termAfter: a term starts on a Monday and a holiday never moves it (PR 595 decision, 2026-12-17) ----
import { termAfter } from '../lib/semester-year-follow.ts';

const hol = (d: string, label: string) => ({ start_date: d, end_date: d, label, kind: 'holiday' as const });
const winterBreak = { start_date: '2026-12-23', end_date: '2027-01-06', label: 'Winter break', kind: 'break' as const };

test('termAfter: prevEnd 2027-01-08, 1 week off, MLK Mon 2027-01-18 starts ON MLK Day', () => {
  const r = termAfter('2027-01-08', 1, [hol('2027-01-18', 'MLK Day')]);
  assert.equal(r?.start_date, '2027-01-18');
  assert.equal(r?.end_date, '2027-04-30'); // 15 weeks, MLK costs its day only; matches Ben's saved Spring 2027 end
});

test('termAfter: Memorial Day and Labor Day Mondays are real term starts', () => {
  assert.equal(termAfter('2027-05-22', 1, [hol('2027-05-31', 'Memorial Day')])?.start_date, '2027-05-31');
  assert.equal(termAfter('2027-08-27', 1, [hol('2027-09-06', 'Labor Day')])?.start_date, '2027-09-06');
});

test('termAfter: a term after the winter break still moves past the break', () => {
  const r = termAfter('2026-12-11', 1, [winterBreak, hol('2027-01-18', 'MLK Day')]);
  assert.equal(r?.start_date, '2027-01-11'); // Mon 12-21 would sit just before the break; moves to the Monday after it
});

test('termAfter: no holidays given matches the same call with holidays (start only depends on breaks)', () => {
  for (const pe of ['2027-01-08', '2027-05-22', '2027-08-27', '2027-12-10']) {
    const a = termAfter(pe, 1, [winterBreak]);
    const b = termAfter(pe, 1, [winterBreak, hol('2027-01-18', 'MLK'), hol('2027-05-31', 'Memorial'), hol('2027-09-06', 'Labor')]);
    assert.equal(a?.start_date, b?.start_date);
  }
});
