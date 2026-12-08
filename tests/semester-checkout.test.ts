import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canRelease,
  incompleteCourses,
  passingAllClasses,
  missingItems,
  releaseBlockedReason,
  rowStatus,
  rowPill,
  quickStatus,
  missingShortWords,
  checkWrite,
  openMceModules,
  openComplioItems,
  MCE_ITEMS,
} from '../lib/semester-checkout.ts';

const green = { paperwork: true, platinum: true, courses: ['EMS 162', 'EMS 172'], passed: ['EMS 162', 'EMS 172'] };

test('release needs all three gates: paperwork (both ticks), sim tick, every picked course passed', () => {
  assert.equal(canRelease(green), true);
  assert.equal(canRelease({ ...green, paperwork: false }), false);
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
    missingItems({ paperwork: false, platinum: false, courses: ['EMS 162', 'EMS 172', 'EMS 182'], passed: ['EMS 172'] }),
    ['Paperwork not cleared', 'Sim requirements not complete', 'Incomplete: EMS 162, EMS 182'],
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
  const r = checkWrite('released', true, { ...green, platinum: false, released: false });
  assert.deepEqual(r, { ok: false, reason: 'Cannot release: Sim requirements not complete' });
  assert.deepEqual(checkWrite('released', true, { ...green, released: false }), { ok: true });
});

test('server guard: sim tick and a course tick cannot be turned off while Released', () => {
  const cur = { ...green, released: true };
  assert.deepEqual(checkWrite('platinum_confirmed', false, cur), { ok: false, reason: 'Take Release off first' });
  assert.deepEqual(checkWrite('course', false, cur, 'EMS 162'), { ok: false, reason: 'Take Release off first' });
  assert.deepEqual(checkWrite('course', false, { ...cur, released: false }, 'EMS 162'), { ok: true });
  assert.deepEqual(checkWrite('platinum_confirmed', false, { ...cur, released: false }), { ok: true });
  // Releasing off is always allowed, even if a gate has since gone off.
  assert.deepEqual(checkWrite('released', false, { ...cur, platinum: false }), { ok: true });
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

test('release needs the paperwork cleared tick, with its own reason text; Complio/mCE are not gates', () => {
  assert.equal(canRelease({ ...green, paperwork: false }), false);
  assert.equal(releaseBlockedReason({ ...green, paperwork: false }), 'Cannot release: Paperwork not cleared');
  assert.deepEqual(checkWrite('released', true, { ...green, paperwork: false, released: false }), {
    ok: false,
    reason: 'Cannot release: Paperwork not cleared',
  });
  assert.equal(canRelease(green), true);
});

test('paperwork tick can be set whatever the open-item lists say', () => {
  const cur = { ...green, paperwork: false, released: false };
  assert.deepEqual(checkWrite('paperwork_confirmed', true, cur), { ok: true });
  assert.equal(canRelease({ ...cur, paperwork: true }), true);
});

test('paperwork tick cannot be taken off while Released; stale line names it', () => {
  const cur = { ...green, released: true };
  assert.deepEqual(checkWrite('paperwork_confirmed', false, cur), { ok: false, reason: 'Take Release off first' });
  assert.deepEqual(checkWrite('paperwork_confirmed', false, { ...cur, released: false }), { ok: true });
  assert.deepEqual(rowStatus({ ...green, paperwork: false }, true), {
    status: 'released_stale',
    staleItems: ['Paperwork not cleared'],
  });
});

const complioDone: Record<string, unknown> = {
  complio_complete: true,
  mmr_complete: true, vzv_complete: true, hep_b_complete: true, tdap_complete: true,
  covid_complete: true, tb_test_1_complete: true, tb_test_2_complete: true,
  physical_complete: true, health_insurance_complete: true, bls_complete: true,
  flu_shot_status: 'received', hospital_orientation_complete: true, exhibit_complete: true,
  background_check_status: 'complete', drug_test_status: 'complete',
  attestation_complete: true, docs_shared_with_sites: true,
};

test('complio open items: a complete row has none; no row = all 17 open', () => {
  assert.deepEqual(openComplioItems(complioDone), []);
  assert.equal(openComplioItems(null).length, 17);
});

test('complio open items: package paid is an ordinary item', () => {
  assert.deepEqual(openComplioItems({ ...complioDone, complio_complete: false }).map(i => i.key), ['complio_package_paid']);
  assert.deepEqual(openComplioItems({ ...complioDone, mce_complete: false }), []);
});

test('open modules: mCE package paid is an ordinary item when the flag is passed', () => {
  const row: Record<string, unknown> = {};
  for (const i of MCE_ITEMS) row[i.key] = 'threestate' in i ? 'complete' : true;
  assert.deepEqual(openMceModules(row, false).map(o => o.key), ['mce_package_paid']);
  assert.deepEqual(openMceModules(row, null).map(o => o.key), ['mce_package_paid']);
  assert.deepEqual(openMceModules(row, true), []);
  assert.deepEqual(openMceModules(row), []);
});

test('complio TB rule: two PPDs, or QuantiFERON; one PPD alone is open', () => {
  const noTb = { ...complioDone, tb_test_1_complete: false, tb_test_2_complete: false };
  assert.deepEqual(openComplioItems(noTb).map(i => i.key), ['tb']);
  assert.deepEqual(openComplioItems({ ...noTb, tb_questionnaire: true }), []);
  assert.deepEqual(openComplioItems({ ...noTb, tb_test_1_complete: true }).map(i => i.key), ['tb']);
  assert.deepEqual(openComplioItems({ ...complioDone, tb_questionnaire: true }), []);
});

test('complio COVID rule: vaccine or exemption', () => {
  const none = { ...complioDone, covid_complete: false };
  assert.deepEqual(openComplioItems(none).map(i => i.key), ['covid']);
  assert.deepEqual(openComplioItems({ ...none, covid_exemption: true }), []);
});

test('complio flu rule: received or declination', () => {
  const none = { ...complioDone, flu_shot_status: null };
  assert.deepEqual(openComplioItems(none).map(i => i.key), ['flu']);
  assert.deepEqual(openComplioItems({ ...none, flu_declination: true }), []);
  assert.deepEqual(openComplioItems({ ...none, flu_shot_status: 'declined' }).map(i => i.key), ['flu']);
});

test('complio Hep B rule: vaccine or declination', () => {
  const none = { ...complioDone, hep_b_complete: false };
  assert.deepEqual(openComplioItems(none).map(i => i.key), ['hep_b_complete']);
  assert.deepEqual(openComplioItems({ ...none, hep_b_declination: true }), []);
});

test('complio background check and drug test: done only at complete', () => {
  assert.deepEqual(
    openComplioItems({ ...complioDone, background_check_status: 'in_progress', drug_test_status: 'ordered' }).map(i => i.key),
    ['background_check_status', 'drug_test_status'],
  );
  assert.deepEqual(openComplioItems({ ...complioDone, background_check_status: null }).map(i => i.key), ['background_check_status']);
});

test('complio plain ticks each count open when false', () => {
  for (const k of ['mmr_complete', 'vzv_complete', 'tdap_complete', 'physical_complete', 'health_insurance_complete', 'bls_complete', 'hospital_orientation_complete', 'exhibit_complete', 'attestation_complete', 'docs_shared_with_sites']) {
    assert.deepEqual(openComplioItems({ ...complioDone, [k]: false }).map(i => i.key), [k], k);
  }
});

test('rowPill: released and all green is GOOD TO LEAVE', () => {
  assert.deepEqual(rowPill(green, true, 0), { label: 'GOOD TO LEAVE', tone: 'green', missing: [], paperworkStillOpen: 0 });
});

test('rowPill: all gates green, not released is READY', () => {
  const p = rowPill(green, false, 0);
  assert.equal(p.label, 'READY - tick Release');
  assert.equal(p.tone, 'teal');
});

test('rowPill: NOT CLEARED lists only the missing gates', () => {
  assert.deepEqual(rowPill({ ...green, paperwork: false }, false, 0).missing, ['Paperwork']);
  assert.deepEqual(rowPill({ ...green, platinum: false }, false, 0).missing, ['Sim requirements']);
  assert.deepEqual(rowPill({ ...green, passed: ['EMS 162'] }, false, 0).missing, ['Classes 1 of 2']);
  assert.deepEqual(
    rowPill({ paperwork: false, platinum: false, courses: ['A', 'B', 'C'], passed: ['A'] }, false, 0).missing,
    ['Paperwork', 'Sim requirements', 'Classes 1 of 3'],
  );
  const p = rowPill({ ...green, platinum: false }, false, 0);
  assert.equal(p.label, 'NOT CLEARED');
  assert.equal(p.tone, 'grey');
});

test('rowPill: courses not picked is never cleared', () => {
  const p = rowPill({ ...green, courses: [], passed: [] }, false, 0);
  assert.equal(p.label, 'NOT CLEARED');
  assert.deepEqual(p.missing, ['Classes not picked']);
});

test('rowPill: released but a gate went off is CHECK in amber', () => {
  const p = rowPill({ ...green, platinum: false }, true, 0);
  assert.equal(p.label, 'CHECK - released but Sim requirements');
  assert.equal(p.tone, 'amber');
  assert.deepEqual(rowPill({ ...green, paperwork: false, passed: [] }, true, 0).missing, ['Paperwork', 'Classes 0 of 2']);
});

test('rowPill: paperwork items still to finish count only when the paperwork tick is on, also after release', () => {
  assert.equal(rowPill(green, true, 3).paperworkStillOpen, 3);
  assert.equal(rowPill(green, false, 2).paperworkStillOpen, 2);
  assert.equal(rowPill({ ...green, paperwork: false }, false, 4).paperworkStillOpen, 0);
  assert.equal(rowPill(green, true, 0).paperworkStillOpen, 0);
});

test('missingShortWords matches the gates', () => {
  assert.deepEqual(missingShortWords(green), []);
});

test('quickStatus: released and all green is green GOOD TO LEAVE', () => {
  assert.deepEqual(quickStatus(green, true, 0), { label: 'GOOD TO LEAVE', tone: 'green', missing: [] });
});

test('quickStatus: all gates green but not released is red NOT YET, Release not ticked', () => {
  assert.deepEqual(quickStatus(green, false, 0), { label: 'NOT YET', tone: 'red', missing: ['Release not ticked'] });
});

test('quickStatus: missing gates are red NOT YET with plain words', () => {
  const q = quickStatus({ ...green, paperwork: false }, false, 0);
  assert.equal(q.label, 'NOT YET');
  assert.equal(q.tone, 'red');
  assert.deepEqual(q.missing, ['Paperwork']);
});

test('quickStatus: released but a gate went off stays amber CHECK', () => {
  const q = quickStatus({ ...green, platinum: false }, true, 0);
  assert.equal(q.label, 'CHECK');
  assert.equal(q.tone, 'amber');
  assert.deepEqual(q.missing, ['Sim requirements']);
});
