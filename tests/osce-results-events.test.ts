import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultEventId, eventOptionLabel, isTestEventTitle, resultsCsvUrl, resultsJsonUrl, sortEvents,
  type OsceResultsEvent,
} from '../lib/osce-results-events.ts';

const ev = (o: Partial<OsceResultsEvent> & { id: string }): OsceResultsEvent => ({
  title: 'E', start_date: '2026-01-01', cohort_label: null, scored_count: 0, is_test: false, ...o,
});

test('default picks the newest event with scored rows, skipping unscored and test events', () => {
  const events = [
    ev({ id: 'spring', start_date: '2026-03-30', scored_count: 19 }),
    ev({ id: 'fall', start_date: '2026-11-12', scored_count: 21, cohort_label: 'Paramedic Group 14' }),
    ev({ id: 'dry', start_date: '2026-12-01', scored_count: 3, is_test: true }),
    ev({ id: 'future', start_date: '2027-03-01', scored_count: 0 }),
  ];
  assert.equal(defaultEventId(events), 'fall');
  assert.equal(defaultEventId([ev({ id: 'x' })]), null);
});

test('sort: newest first, test events last', () => {
  const s = sortEvents([
    ev({ id: 'dry', start_date: '2026-12-01', is_test: true }),
    ev({ id: 'a', start_date: '2026-03-30' }),
    ev({ id: 'b', start_date: '2026-11-12' }),
  ]);
  assert.deepEqual(s.map(e => e.id), ['b', 'a', 'dry']);
});

test('labels with and without a cohort; test detection', () => {
  assert.equal(eventOptionLabel({ title: 'Clinical Capstone Fall 2026', cohort_label: 'Paramedic Group 14' }),
    'Clinical Capstone Fall 2026 - Paramedic Group 14');
  assert.equal(eventOptionLabel({ title: 'Clinical Capstone Spring 2026', cohort_label: null }),
    'Clinical Capstone Spring 2026');
  assert.equal(isTestEventTitle('OSCE Test Event - DRY RUN'), true);
  assert.equal(isTestEventTitle('Clinical Capstone Fall 2026'), false);
});

test('export and results URLs carry the event; All events carries none', () => {
  assert.equal(resultsCsvUrl('abc'), '/api/osce/results?format=csv&event_id=abc');
  assert.equal(resultsCsvUrl(null), '/api/osce/results?format=csv');
  assert.equal(resultsJsonUrl('abc'), '/api/osce/results?event_id=abc');
  assert.equal(resultsJsonUrl(null), '/api/osce/results');
});
