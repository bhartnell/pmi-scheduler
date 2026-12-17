import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPlausibleDate } from '../lib/plausible-date.ts';
import { cellWeekLine } from '../lib/semester-year-cell.ts';

test('a year typed digit by digit is not plausible until it reaches 2000 or later', () => {
  for (const y of ['0002', '0020', '0202', '1999']) assert.equal(isPlausibleDate(`${y}-01-18`), false, y);
  for (const y of ['2000', '2027', '2100']) assert.equal(isPlausibleDate(`${y}-01-18`), true, y);
  assert.equal(isPlausibleDate('2101-01-18'), false);
});

test('an emptied or partial box is never a plausible date', () => {
  for (const v of ['', '2027-01', '2027-1-8', 'abc']) assert.equal(isPlausibleDate(v), false, v);
});

test('why it matters: year 0002 makes the week counter report 80 weeks where 2027 gives 15', () => {
  const base = { last: '2027-05-01', days: [1, 3], laterDays: [], ranges: [], prevEnd: null, prevStage: null, weeksOff: 2, weekCount: 15 } as any;
  assert.notEqual(cellWeekLine({ ...base, first: '0002-01-18' }).countText, cellWeekLine({ ...base, first: '2027-01-18' }).countText);
});
