import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cellWeekLine, holidayDaysTaken, weeksBetween, dateWithDayWords } from '../lib/semester-year-cell.ts';
import { nextSemesterStart, termFlags, longDate, type YearTerm } from '../lib/semester-year-plan.ts';

const THU_FRI = [4, 5];
const base = { ranges: [], weeksOff: 1, days: THU_FRI, laterDays: THU_FRI };

test('15 weeks exactly: green, no Use end', () => {
  const l = cellWeekLine({ ...base, first: '2027-01-21', last: '2027-04-30', prevEnd: null });
  assert.equal(l.countText, '15 class weeks');
  assert.ok(l.ok);
  assert.equal(l.suggestedEnd, '2027-04-30');
  assert.equal(l.showUseEnd, false);
});

test('one week over / short is said with the difference, and Use end is offered', () => {
  const over = cellWeekLine({ ...base, first: '2027-01-21', last: '2027-05-07', prevEnd: null });
  assert.equal(over.countText, '16 class weeks (1 over)');
  assert.equal(over.showUseEnd, true);
  assert.equal(over.suggestedEnd, '2027-04-30');
  const short = cellWeekLine({ ...base, first: '2027-01-21', last: '2027-04-16', prevEnd: null });
  assert.equal(short.countText, '13 class weeks (2 short of 15)');
  assert.equal(short.ok, false);
});

test('a break week is a no-class week and pushes the suggested end out', () => {
  const ranges = [{ start_date: '2027-03-11', end_date: '2027-03-12', label: 'Spring break', kind: 'break' as const }];
  const l = cellWeekLine({ ...base, ranges, first: '2027-01-21', last: '2027-05-07', prevEnd: null });
  assert.equal(l.noClassWeeksText, '1 no-class week');
  assert.equal(l.countText, '15 class weeks');
  assert.equal(l.suggestedEnd, '2027-05-07');
});

test('a holiday on a class day costs its day and not a week', () => {
  const ranges = [{ start_date: '2027-05-27', end_date: '2027-05-27', label: 'Test holiday', kind: 'holiday' as const }];
  assert.equal(holidayDaysTaken('2027-05-13', '2027-08-20', THU_FRI, THU_FRI, ranges), 1);
  assert.equal(holidayDaysTaken('2027-05-13', '2027-08-20', [1, 2], [1, 2], ranges), 0);
  const l = cellWeekLine({ ...base, ranges, first: '2027-05-13', last: '2027-08-20', prevEnd: null });
  assert.equal(l.holidayText, 'a holiday takes 1 class day');
  assert.equal(l.countText, '15 class weeks');
});

test('paramedic semester 3: week-1 days and from-week-2 days are both used', () => {
  // Mon/Tue in week 1, Mon only after: 15 class weeks from Mon 2026-12-21.
  const l = cellWeekLine({ ...base, days: [1, 2], laterDays: [1], first: '2026-12-21', last: '2027-04-13', prevEnd: null,
    ranges: [{ start_date: '2026-12-23', end_date: '2027-01-06', label: 'Winter break', kind: 'break' }] });
  assert.ok(l.countText && l.countText.startsWith('1'));
  assert.ok(l.suggestedEnd);
  const noBreak = cellWeekLine({ ...base, days: [1, 2], laterDays: [1], first: '2026-12-21', last: '2027-04-13', prevEnd: null });
  assert.notEqual(noBreak.countText, l.countText);
});

test('gap to the semester before: said in words, amber when it is not the weeks-off setting', () => {
  const ok = cellWeekLine({ ...base, first: '2027-05-13', last: '2027-08-20', prevEnd: '2027-04-30', prevStage: 1 });
  assert.equal(ok.gapText, '1 week off after semester 1.');
  assert.equal(ok.gapAmber, false);
  assert.equal(ok.suggestedStart, '2027-05-13');
  assert.equal(ok.showUseStart, false);
  const gap = cellWeekLine({ ...base, first: '2027-05-27', last: '2027-09-03', prevEnd: '2027-04-30', prevStage: 1 });
  assert.equal(gap.gapText, '3 weeks off after semester 1.');
  assert.equal(gap.gapAmber, true);
  assert.equal(gap.showUseStart, true);
  assert.equal(gap.suggestedStart, '2027-05-13');
  const overlap = cellWeekLine({ ...base, first: '2027-04-29', last: '2027-08-06', prevEnd: '2027-04-30', prevStage: 1 });
  assert.equal(overlap.gapAmber, true);
  assert.match(overlap.gapText ?? '', /Starts before semester 1 ends/);
});

test('the suggested start is the one the projection uses (one rule)', () => {
  assert.equal(nextSemesterStart('2027-04-30', 1, THU_FRI, []), '2027-05-13');
  // a break in the gap moves it past the break
  const gapBreak = [{ start_date: '2027-05-10', end_date: '2027-05-16', label: 'Break', kind: 'break' as const }];
  assert.equal(nextSemesterStart('2027-04-30', 1, THU_FRI, gapBreak), '2027-05-20');
});

test('weeksBetween counts whole weeks off', () => {
  assert.equal(weeksBetween('2027-04-30', '2027-05-13'), 1);
  assert.equal(weeksBetween('2027-04-30', '2027-05-06'), 0);
});

test('dates in words', () => {
  assert.equal(longDate('2027-05-10'), 'May 10, 2027');
  assert.equal(dateWithDayWords('2027-04-12'), 'Mon, Apr 12, 2027');
});

const terms: YearTerm[] = [{ id: 'summer27', name: 'Summer 2027', start_date: '2027-05-10', end_date: '2027-08-31' }];
test('flag: names the group, dates in words, calm for a group on its own dates', () => {
  const cell = { termId: 'summer27', start: '2027-04-26', end: '2027-08-03', label: 'PM Group 15 semester 4', ownDates: true };
  const [f] = termFlags(terms, [cell]);
  assert.equal(f.words, 'PM Group 15 semester 4 runs Apr 26, 2027 to Aug 3, 2027, outside Summer 2027 (May 10, 2027 to Aug 31, 2027). That is fine for a group on its own dates.');
  const [g] = termFlags(terms, [{ ...cell, ownDates: false }]);
  assert.match(g.words, /may be a placeholder/);
  assert.deepEqual(termFlags(terms, [{ termId: 'summer27', start: '2027-05-13', end: '2027-08-20' }]), []);
});
