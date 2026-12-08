import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canRelease,
  incompleteCourses,
  passingAllClasses,
  missingItems,
  releaseBlockedReason,
  rowStatus,
  checkWrite,
  openMceModules,
  MCE_ITEMS,
} from '../lib/semester-checkout.ts';

const green = { complio: true, mce: true, paperwork: true, platinum: true, courses: ['EMS 162', 'EMS 172'], passed: ['EMS 162', 'EMS 172'] };

test('release needs all three gates: paperwork (both ticks), sim tick, every picked course passed', () => {
  assert.equal(canRelease(green), true);
  assert.equal(canRelease({ ...green, complio: false }), false);
  assert.equal(canRelease({ ...green, mce: false }), false);
  assert.equal(canRelease({ ...green, platinum: false }), false);
  assert.equal(canRelease({ ...green, passed: ['EMS 162'] }), false);
  assert.equal(passingAllClasses(green), true);
});

test('courses not picked blocks release', () => {
  const f = { ...green, courses: [], passed: [] };
  assert.equal(canRelease(f), false);
  assert.equal(passingAllClasses(f), false);
  assert.equal(releaseBlockedReason(f), 'Cannot release: courses not picked');
});

test('reason text names each missing gate and the incomplete course codes', () => {
  assert.equal(releaseBlockedReason(green), null);
  assert.equal(
    releaseBlockedReason({ ...green, platinum: false }),
    'Cannot release: Sim requirements not complete',
  );
  assert.deepEqual(
    missingItems({ complio: false, mce: true, paperwork: true, platinum: false, courses: ['EMS 162', 'EMS 172', 'EMS 182'], passed: ['EMS 172'] }),
    ['Complio', 'Sim requirements not complete', 'Incomplete: EMS 162, EMS 182'],
  );
});

test('a removed course old row is ignored', () => {
  const f = { ...green, courses: ['EMS 162'], passed: ['EMS 162', 'EMS 999'] };
  assert.deepEqual(incompleteCourses(f), []);
  assert.equal(canRelease(f), true);
  // An old pass does not cover a course that is picked now.
  assert.deepEqual(incompleteCourses({ ...f, courses: ['EMS 162', 'EMS 182'] }), ['EMS 182']);
});

test('row status: hold / ready / released / released-but-no-longer-complete', () => {
  assert.deepEqual(rowStatus({ ...green, passed: [] }, false), { status: 'hold', staleItems: [] });
  assert.deepEqual(rowStatus(green, false), { status: 'ready', staleItems: [] });
  assert.deepEqual(rowStatus(green, true), { status: 'released', staleItems: [] });
  assert.deepEqual(rowStatus({ ...green, mce: false }, true), { status: 'released_stale', staleItems: ['mCE'] });
  assert.deepEqual(rowStatus({ ...green, complio: false, mce: false }, true), {
    status: 'released_stale',
    staleItems: ['Complio', 'mCE'],
  });
  // Any gate that is no longer green shows, including a course added after release.
  assert.deepEqual(rowStatus({ ...green, platinum: false }, true), {
    status: 'released_stale',
    staleItems: ['Sim requirements not complete'],
  });
  assert.deepEqual(rowStatus({ ...green, courses: ['EMS 162', 'EMS 999'] }, true), {
    status: 'released_stale',
    staleItems: ['Incomplete: EMS 999'],
  });
});

test('server guard: release refused unless all gates green, with a reason', () => {
  const r = checkWrite('released', true, { ...green, mce: false, released: false });
  assert.deepEqual(r, { ok: false, reason: 'Cannot release: mCE' });
  assert.deepEqual(checkWrite('released', true, { ...green, released: false }), { ok: true });
});

test('server guard: sim tick and a course tick cannot be turned off while Released', () => {
  const cur = { ...green, released: true };
  assert.deepEqual(checkWrite('platinum_confirmed', false, cur), { ok: false, reason: 'Take Release off first' });
  assert.deepEqual(checkWrite('course', false, cur, 'EMS 162'), { ok: false, reason: 'Take Release off first' });
  assert.deepEqual(checkWrite('course', false, { ...cur, released: false }, 'EMS 162'), { ok: true });
  assert.deepEqual(checkWrite('platinum_confirmed', false, { ...cur, released: false }), { ok: true });
  // Releasing off is always allowed, even if Rae has since unticked something.
  assert.deepEqual(checkWrite('released', false, { ...cur, mce: false }), { ok: true });
});

test('server guard: a course tick must be for a picked course', () => {
  const cur = { ...green, released: false };
  assert.equal(checkWrite('course', true, cur, 'EMS 152').ok, false);
  assert.equal(checkWrite('course', true, cur, undefined).ok, false);
  assert.equal(checkWrite('course', true, cur, 'EMS 172').ok, true);
});

test('server guard: bad values refused', () => {
  const cur = { ...green, released: false };
  assert.equal(checkWrite('released', 'yes', cur).ok, false);
  assert.equal(checkWrite('notes', 5, cur).ok, false);
  assert.equal(checkWrite('notes', 'x'.repeat(4001), cur).ok, false);
  assert.equal(checkWrite('notes', null, cur).ok, true);
});

test('open modules: no mCE row means everything is open', () => {
  assert.equal(openMceModules(null).length, MCE_ITEMS.length);
});

test("open modules: 3-state 'complete' counts done even when the old boolean is false", () => {
  const row = { bg_check: false, bg_check_status: 'complete', drug_test: false, drug_test_status: 'in_progress' };
  const keys = openMceModules(row).map(o => o.key);
  assert.equal(keys.includes('bg_check_status'), false);
  assert.equal(keys.includes('drug_test_status'), true);
});

test('open modules: vaccine false with declination true counts done; neither counts open', () => {
  const keys = openMceModules({ flu: false, flu_declination: true, hep_b: false, hep_b_declination: false }).map(
    o => o.key,
  );
  assert.equal(keys.includes('flu'), false);
  assert.equal(keys.includes('hep_b'), true);
  // Declination columns never appear as items of their own.
  assert.equal(keys.some(k => k.endsWith('_declination')), false);
});

test('open modules: COVID counted by the mCE own box only', () => {
  assert.equal(openMceModules({ covid: true }).some(o => o.key === 'covid'), false);
  assert.equal(openMceModules({ covid: false }).some(o => o.key === 'covid'), true);
});

test('open modules: a fully complete row has none open', () => {
  const row: Record<string, unknown> = {};
  for (const i of MCE_ITEMS) row[i.key] = 'threestate' in i ? 'complete' : true;
  assert.deepEqual(openMceModules(row), []);
});

test('release needs the paperwork check-out tick, with its own reason text', () => {
  assert.equal(canRelease({ ...green, paperwork: false }), false);
  assert.equal(releaseBlockedReason({ ...green, paperwork: false }), 'Cannot release: Paperwork not checked out');
  // Tracker not complete AND not checked out: both named, in column order.
  assert.deepEqual(missingItems({ ...green, mce: false, paperwork: false }), ['mCE', 'Paperwork not checked out']);
  assert.deepEqual(checkWrite('released', true, { ...green, paperwork: false, released: false }), {
    ok: false,
    reason: 'Cannot release: Paperwork not checked out',
  });
});

test('paperwork tick can be set whatever the tracker says, but Release stays locked', () => {
  const cur = { ...green, complio: false, mce: false, paperwork: false, released: false };
  assert.deepEqual(checkWrite('paperwork_confirmed', true, cur), { ok: true });
  assert.equal(canRelease({ ...cur, paperwork: true }), false);
});

test('paperwork tick cannot be taken off while Released; stale line names it', () => {
  const cur = { ...green, released: true };
  assert.deepEqual(checkWrite('paperwork_confirmed', false, cur), { ok: false, reason: 'Take Release off first' });
  assert.deepEqual(checkWrite('paperwork_confirmed', false, { ...cur, released: false }), { ok: true });
  assert.deepEqual(rowStatus({ ...green, paperwork: false }, true), {
    status: 'released_stale',
    staleItems: ['Paperwork not checked out'],
  });
});
