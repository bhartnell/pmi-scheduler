import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canRelease,
  missingItems,
  releaseBlockedReason,
  rowStatus,
  checkWrite,
  openMceModules,
  MCE_ITEMS,
} from '../lib/semester-checkout.ts';

const green = { complio: true, mce: true, platinum: true, grades: true };

test('release allowed only when all four are green', () => {
  assert.equal(canRelease(green), true);
  for (const k of ['complio', 'mce', 'platinum', 'grades'] as const) {
    assert.equal(canRelease({ ...green, [k]: false }), false, k);
  }
});

test('reason names every missing item in column order', () => {
  assert.equal(releaseBlockedReason(green), null);
  assert.equal(releaseBlockedReason({ ...green, platinum: false }), 'Cannot release: Platinum confirmed not green yet');
  assert.deepEqual(missingItems({ complio: false, mce: true, platinum: false, grades: false }), [
    'Complio',
    'Platinum confirmed',
    'Passing all classes',
  ]);
});

test('row status: hold / ready / released / released-but-no-longer-complete', () => {
  assert.deepEqual(rowStatus({ ...green, grades: false }, false), { status: 'hold', staleItems: [] });
  assert.deepEqual(rowStatus(green, false), { status: 'ready', staleItems: [] });
  assert.deepEqual(rowStatus(green, true), { status: 'released', staleItems: [] });
  assert.deepEqual(rowStatus({ ...green, mce: false }, true), { status: 'released_stale', staleItems: ['mCE'] });
  assert.deepEqual(rowStatus({ ...green, complio: false, mce: false }, true), {
    status: 'released_stale',
    staleItems: ['Complio', 'mCE'],
  });
  // Platinum/Grades are never "stale": only Rae's two can change under a released row.
  assert.deepEqual(rowStatus({ ...green, platinum: false }, true), { status: 'released', staleItems: [] });
});

test('server guard: release refused unless all four green, with a reason', () => {
  const r = checkWrite('released', true, { ...green, mce: false, released: false });
  assert.deepEqual(r, { ok: false, reason: 'Cannot release: mCE not green yet' });
  assert.deepEqual(checkWrite('released', true, { ...green, released: false }), { ok: true });
});

test('server guard: Platinum / Passing cannot be turned off while Released', () => {
  const cur = { ...green, released: true };
  assert.deepEqual(checkWrite('platinum_confirmed', false, cur), { ok: false, reason: 'Take Release off first' });
  assert.deepEqual(checkWrite('grades_passing', false, cur), { ok: false, reason: 'Take Release off first' });
  assert.deepEqual(checkWrite('platinum_confirmed', false, { ...cur, released: false }), { ok: true });
  // Releasing off is always allowed, even if Rae has since unticked something.
  assert.deepEqual(checkWrite('released', false, { ...cur, mce: false }), { ok: true });
});

test('server guard: bad values refused', () => {
  const cur = { ...green, released: false };
  assert.equal(checkWrite('released', 'yes', cur).ok, false);
  assert.equal(checkWrite('notes', 5, cur).ok, false);
  assert.equal(checkWrite('notes', 'x'.repeat(4001), cur).ok, false);
  assert.equal(checkWrite('notes', null, cur).ok, true);
});

test('open modules: no mCE row means everything is open', () => {
  assert.equal(openMceModules(null, null).length, MCE_ITEMS.length);
});

test("open modules: 3-state 'complete' counts done even when the old boolean is false", () => {
  const row = { bg_check: false, bg_check_status: 'complete', drug_test: false, drug_test_status: 'in_progress' };
  const keys = openMceModules(row, null).map(o => o.key);
  assert.equal(keys.includes('bg_check_status'), false);
  assert.equal(keys.includes('drug_test_status'), true);
});

test('open modules: vaccine false with declination true counts done; neither counts open', () => {
  const keys = openMceModules({ flu: false, flu_declination: true, hep_b: false, hep_b_declination: false }, null).map(
    o => o.key,
  );
  assert.equal(keys.includes('flu'), false);
  assert.equal(keys.includes('hep_b'), true);
  // Declination columns never appear as items of their own.
  assert.equal(keys.some(k => k.endsWith('_declination')), false);
});

test('open modules: COVID done by vaccine or by exemption on the Complio row', () => {
  assert.equal(openMceModules({ covid: true }, null).some(o => o.key === 'covid'), false);
  assert.equal(openMceModules({ covid: false }, { covid_exemption: true }).some(o => o.key === 'covid'), false);
  assert.equal(openMceModules({ covid: false }, { covid_complete: true }).some(o => o.key === 'covid'), false);
  assert.equal(openMceModules({ covid: false }, { covid_exemption: false }).some(o => o.key === 'covid'), true);
});

test('open modules: a fully complete row has none open', () => {
  const row: Record<string, unknown> = {};
  for (const i of MCE_ITEMS) row[i.key] = 'threestate' in i ? 'complete' : true;
  assert.deepEqual(openMceModules(row, null), []);
});
