import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCoverageRequest, canCancelCoverage, canReassignCoverage } from '../lib/event-coverage.ts';

const id = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';

test('valid request parses and trims note', () => {
  const r = parseCoverageRequest({ source_type: 'lab_day', source_id: id, event_date: '2026-12-15', note: '  PTO ' });
  assert.deepEqual(r, { ok: true, value: { source_type: 'lab_day', source_id: id, event_date: '2026-12-15', note: 'PTO' } });
});

test('bad inputs are rejected', () => {
  assert.equal(parseCoverageRequest({ source_type: 'x', source_id: id, event_date: '2026-12-15' }).ok, false);
  assert.equal(parseCoverageRequest({ source_type: 'lab_day', source_id: 'nope', event_date: '2026-12-15' }).ok, false);
  assert.equal(parseCoverageRequest({ source_type: 'lab_day', source_id: id, event_date: '2026-13-45' }).ok, false);
  assert.equal(parseCoverageRequest(null).ok, false);
});

test('cancel and reassign permissions', () => {
  assert.equal(canCancelCoverage('a', 'a', false), true);
  assert.equal(canCancelCoverage('a', 'b', false), false);
  assert.equal(canCancelCoverage('a', 'b', true), true);
  assert.equal(canReassignCoverage(false), false);
});
