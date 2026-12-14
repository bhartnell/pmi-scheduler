import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noClassTextByDate } from '../lib/no-class-notes.ts';

test('single holiday and a multi-day break become one line per date, clipped to the window', () => {
  const m = noClassTextByDate(
    [
      { start_date: '2026-12-25', end_date: '2026-12-25', label: 'Christmas Day' },
      { start_date: '2026-12-28', end_date: '2027-01-01', label: 'Winter break' },
    ],
    '2026-12-24', '2026-12-30'
  );
  assert.deepEqual(m, {
    '2026-12-25': 'No class - Christmas Day',
    '2026-12-28': 'No class - Winter break',
    '2026-12-29': 'No class - Winter break',
    '2026-12-30': 'No class - Winter break',
  });
});

test('overlapping labels join, blank label says just No class, bad input is ignored', () => {
  const m = noClassTextByDate(
    [
      { start_date: '2027-01-01', end_date: '2027-01-01', label: "New Year's Day" },
      { start_date: '2027-01-01', end_date: '2027-01-03', label: 'Break' },
      { start_date: '2027-02-01', end_date: '2027-02-01', label: null },
      { start_date: 'bad', end_date: '2027-02-02', label: 'x' },
    ],
    '2027-01-01', '2027-02-28'
  );
  assert.equal(m['2027-01-01'], "No class - New Year's Day / Break");
  assert.equal(m['2027-01-03'], 'No class - Break');
  assert.equal(m['2027-02-01'], 'No class');
  assert.equal(Object.keys(m).length, 4);
  assert.deepEqual(noClassTextByDate(undefined, '2027-01-01', '2027-01-02'), {});
  assert.deepEqual(noClassTextByDate([], '2027-01-02', '2027-01-01'), {});
});
