// End-of-semester check-out rules (pure, no I/O) shared by the API route, the page and the tests.
//
// A student may be RELEASED only when three gates are green:
//   1. Preclinical paperwork cleared: ONE tick (stored in paperwork_confirmed). Rae's Complio and mCE
//      master ticks mean PACKAGE PAID, not "items complete", so they are information only here and are
//      NOT a gate. The tick can be set whatever the open-item lists say (the person clearing may know
//      an item does not apply); the page shows "Cleared with n items open" in that case.
//   2. Sim requirements (one tick; stored in the platinum_confirmed column).
//   3. Pass all classes: one tick per course picked for this group + semester. "Passing all
//      classes" is worked out (every picked course passed) and never stored.
//
// The "open mCE module boxes" list is INFORMATIONAL ONLY. It never blocks Release.

export type CheckoutField = 'paperwork_confirmed' | 'platinum_confirmed' | 'course' | 'released' | 'notes';

export type RowStatus = 'hold' | 'ready' | 'released' | 'released_stale';

export interface CheckoutFlags {
  /** Preclinical paperwork cleared tick (column paperwork_confirmed): the person who checks preclinical paperwork cleared this student. */
  paperwork: boolean;
  /** Sim requirements tick (column platinum_confirmed). */
  platinum: boolean;
  /** Courses picked for this group + semester. Empty = "courses not picked". */
  courses: string[];
  /** Subset of `courses` that are ticked Pass. Codes not in `courses` are ignored. */
  passed: string[];
}

export const MISSING_LABELS: Record<'paperwork' | 'platinum' | 'coursesNotPicked', string> = {
  paperwork: 'Paperwork not cleared',
  platinum: 'Sim requirements not complete',
  coursesNotPicked: 'courses not picked',
};

/** Picked courses that are not ticked Pass (a removed course's old rows are ignored). */
export function incompleteCourses(f: Pick<CheckoutFlags, 'courses' | 'passed'>): string[] {
  const passed = new Set(f.passed);
  return f.courses.filter(c => !passed.has(c));
}

/** Passing all classes = at least one course picked and every picked course passed. Never stored. */
export function passingAllClasses(f: Pick<CheckoutFlags, 'courses' | 'passed'>): boolean {
  return f.courses.length > 0 && incompleteCourses(f).length === 0;
}

/** Which gates are not green, in column order, as display text. */
export function missingItems(f: CheckoutFlags): string[] {
  const out: string[] = [];
  if (!f.paperwork) out.push(MISSING_LABELS.paperwork);
  if (!f.platinum) out.push(MISSING_LABELS.platinum);
  if (f.courses.length === 0) out.push(MISSING_LABELS.coursesNotPicked);
  else {
    const inc = incompleteCourses(f);
    if (inc.length > 0) out.push(`Incomplete: ${inc.join(', ')}`);
  }
  return out;
}

export function canRelease(f: CheckoutFlags): boolean {
  return missingItems(f).length === 0;
}

/** Plain reason shown on the disabled Release tick and returned by the server. */
export function releaseBlockedReason(f: CheckoutFlags): string | null {
  const m = missingItems(f);
  if (m.length === 0) return null;
  return `Cannot release: ${m.join('; ')}`;
}

/**
 * Row status word.
 * released_stale = Release is on but a gate is no longer green (the paperwork or sim tick came off, or a course
 * was added to the picked list after release). Nothing is changed
 * automatically; the page just says so in amber.
 */
export function rowStatus(f: CheckoutFlags, released: boolean): { status: RowStatus; staleItems: string[] } {
  if (released) {
    // Any gate that is no longer green (paperwork, sim tick, a course added after release).
    const stale = missingItems(f);
    return stale.length > 0
      ? { status: 'released_stale', staleItems: stale }
      : { status: 'released', staleItems: [] };
  }
  return { status: canRelease(f) ? 'ready' : 'hold', staleItems: [] };
}

export const ROW_STATUS_LABELS: Record<RowStatus, string> = {
  hold: 'Hold',
  ready: 'Ready to release',
  released: 'Released',
  released_stale: 'Released',
};

export type PillTone = 'green' | 'teal' | 'grey' | 'amber';

export interface RowPill {
  /** Big status word shown on the row. */
  label: string;
  tone: PillTone;
  /** Short words for what is still missing (NOT CLEARED), or what went off (CHECK). */
  missing: string[];
  /** Paperwork items still to finish once the paperwork tick is on (shown in amber, also after release). */
  paperworkStillOpen: number;
}

/** Short words for the gates that are not green: "Paperwork", "Sim requirements", "Classes n of m". */
export function missingShortWords(f: CheckoutFlags): string[] {
  const out: string[] = [];
  if (!f.paperwork) out.push('Paperwork');
  if (!f.platinum) out.push('Sim requirements');
  if (f.courses.length === 0) out.push('Classes not picked');
  else {
    const passedCount = f.courses.length - incompleteCourses(f).length;
    if (passedCount < f.courses.length) out.push(`Classes ${passedCount} of ${f.courses.length}`);
  }
  return out;
}

/**
 * The obvious per-row status for the person at the door (display only, changes no gate).
 * GOOD TO LEAVE = released and all gates still green. READY = all gates green, Release not ticked.
 * CHECK = released but a gate went off. NOT CLEARED = anything else, with what is missing.
 * `openPaperworkItems` = Complio + mCE open items; it is only reported once the paperwork tick is on.
 */
export function rowPill(f: CheckoutFlags, released: boolean, openPaperworkItems: number): RowPill {
  const paperworkStillOpen = f.paperwork && openPaperworkItems > 0 ? openPaperworkItems : 0;
  const missing = missingShortWords(f);
  if (released) {
    if (missing.length > 0) {
      return { label: `CHECK - released but ${missing.join(', ')}`, tone: 'amber', missing, paperworkStillOpen };
    }
    return { label: 'GOOD TO LEAVE', tone: 'green', missing: [], paperworkStillOpen };
  }
  if (missing.length === 0) {
    return { label: 'READY - tick Release', tone: 'teal', missing: [], paperworkStillOpen };
  }
  return { label: 'NOT CLEARED', tone: 'grey', missing, paperworkStillOpen };
}

export type QuickTone = 'green' | 'red' | 'amber';

export interface QuickStatus {
  label: 'GOOD TO LEAVE' | 'NOT YET' | 'CHECK';
  tone: QuickTone;
  /** Plain words for what is missing under a red or amber pill. */
  missing: string[];
}

/** Go / no-go for the front-door Quick view. Display only: derived from rowPill, changes no gate. */
export function quickStatus(f: CheckoutFlags, released: boolean, openPaperworkItems: number): QuickStatus {
  const pill = rowPill(f, released, openPaperworkItems);
  if (pill.tone === 'green') return { label: 'GOOD TO LEAVE', tone: 'green', missing: [] };
  if (pill.tone === 'amber') return { label: 'CHECK', tone: 'amber', missing: pill.missing };
  if (pill.tone === 'teal') return { label: 'NOT YET', tone: 'red', missing: ['Release not ticked'] };
  return { label: 'NOT YET', tone: 'red', missing: pill.missing };
}

export type WriteCheck = { ok: true } | { ok: false; reason: string };

/**
 * Server-side guard for one tick/notes write. `current` is the live state at the moment of the
 * write (ticks re-read from the check-out tables).
 * For field 'course', `courseCode` must be one of the picked courses.
 */
export function checkWrite(
  field: CheckoutField,
  value: unknown,
  current: CheckoutFlags & { released: boolean },
  courseCode?: string,
): WriteCheck {
  if (field === 'notes') {
    if (value !== null && typeof value !== 'string') return { ok: false, reason: 'Notes must be text' };
    if (typeof value === 'string' && value.length > 4000) return { ok: false, reason: 'Note is too long' };
    return { ok: true };
  }
  if (typeof value !== 'boolean') return { ok: false, reason: 'Value must be true or false' };

  if (field === 'course') {
    if (!courseCode || !current.courses.includes(courseCode)) {
      return { ok: false, reason: 'That course is not picked for this check-out' };
    }
  }
  if (field === 'released' && value === true) {
    const reason = releaseBlockedReason(current);
    return reason ? { ok: false, reason } : { ok: true };
  }
  if ((field === 'paperwork_confirmed' || field === 'platinum_confirmed' || field === 'course') && value === false && current.released) {
    return { ok: false, reason: 'Take Release off first' };
  }
  return { ok: true };
}

// ── Complio open-item list ───────────────────────────────────────────────────

/**
 * Open (not done) Complio items for one student, using the Clinical Tracker COMPLIO tab's own rules
 * (app/clinical/clinical-tracker/page.tsx grid + complioAgg), not new ones:
 *  - MMR, Varicella, Tdap, Physical exam, Health insurance, BLS, Hospital orientation, Exhibits A&B,
 *    Attestation, Docs shared with sites: plain tick (the *_complete / flag column is true).
 *  - Hepatitis B: hep_b_complete OR hep_b_declination (tab's completion count).
 *  - COVID-19: covid_complete OR covid_exemption (lib/clinical-covid.ts: either one on file makes the other N/A).
 *  - TB: done by the QuantiFERON path (tb_questionnaire) OR both PPD 1 and PPD 2 (tab's TB grey-out rule;
 *    when all three are on file it is still done).
 *  - Flu: flu_shot_status 'received' OR flu_declination (tab's completion count).
 *  - Background check, Drug test: done only at status 'complete'.
 * Also an ordinary item: complio_complete ("Complio package paid"). NOT included: the CHH receipt/approval columns
 * (not shown on the tab's grid). `row` is null when the student has no compliance row: all items open.
 */
export function openComplioItems(row: Record<string, unknown> | null): OpenModule[] {
  const r = row || {};
  const t = (k: string) => r[k] === true;
  const checks: { key: string; label: string; done: boolean }[] = [
    { key: 'mmr_complete', label: 'MMR', done: t('mmr_complete') },
    { key: 'vzv_complete', label: 'Varicella', done: t('vzv_complete') },
    { key: 'hep_b_complete', label: 'Hepatitis B', done: t('hep_b_complete') || t('hep_b_declination') },
    { key: 'tdap_complete', label: 'Tdap', done: t('tdap_complete') },
    { key: 'covid', label: 'COVID-19 vaccine or exemption', done: t('covid_complete') || t('covid_exemption') },
    { key: 'tb', label: 'TB (two PPDs or QuantiFERON)', done: t('tb_questionnaire') || (t('tb_test_1_complete') && t('tb_test_2_complete')) },
    { key: 'physical_complete', label: 'Physical exam', done: t('physical_complete') },
    { key: 'health_insurance_complete', label: 'Health insurance', done: t('health_insurance_complete') },
    { key: 'bls_complete', label: 'AHA BLS Provider card', done: t('bls_complete') },
    { key: 'flu', label: 'Flu shot or declination', done: r['flu_shot_status'] === 'received' || t('flu_declination') },
    { key: 'hospital_orientation_complete', label: 'Hospital orientation form', done: t('hospital_orientation_complete') },
    { key: 'exhibit_complete', label: 'Exhibits A and B', done: t('exhibit_complete') },
    { key: 'background_check_status', label: 'Background check', done: r['background_check_status'] === 'complete' },
    { key: 'drug_test_status', label: 'Drug test', done: r['drug_test_status'] === 'complete' },
    { key: 'attestation_complete', label: 'Attestation', done: t('attestation_complete') },
    { key: 'docs_shared_with_sites', label: 'Docs shared with sites', done: t('docs_shared_with_sites') },
    // Package paid is an ordinary item (complio_complete means the package was paid for).
    { key: 'complio_package_paid', label: 'Complio package paid', done: t('complio_complete') },
  ];
  return checks.filter(c => !c.done).map(c => ({ key: c.key, label: c.label }));
}

// ── mCE open-module count ────────────────────────────────────────────────────

export type ThreeState = 'ordered' | 'in_progress' | 'complete' | null;

interface McePlain {
  key: string;
  label: string;
}
interface MceThree {
  key: string;
  label: string;
  threestate: true;
}
/** Same items, same order and same labels as MCE_SECTIONS on the Clinical Tracker mCE tab. */
export const MCE_ITEMS: (McePlain | MceThree)[] = [
  { key: 'bg_check_status', label: 'Background check', threestate: true },
  { key: 'drug_test_status', label: 'Drug test', threestate: true },
  { key: 'physical', label: 'Physical exam' },
  { key: 'insurance', label: 'Liability insurance' },
  { key: 'photo', label: 'Student photograph' },
  { key: 'tb', label: 'TB clearance' },
  { key: 'mmr', label: 'MMR' },
  { key: 'flu', label: 'Influenza vaccine' },
  { key: 'hep_b', label: 'Hepatitis B' },
  { key: 'tdap', label: 'Tdap' },
  { key: 'vzv', label: 'Varicella' },
  { key: 'covid', label: 'COVID-19 vaccine' },
  { key: 'bls', label: 'AHA BLS Provider' },
  { key: 'cs_attestation', label: 'CommonSpirit Attestation of Student Orientation' },
  { key: 'confidentiality', label: 'Confidentiality Statement' },
  { key: 'cultural_competency', label: 'NV cultural competency certificate' },
  { key: 'parking', label: 'Siena parking' },
  { key: 'eta_module', label: 'Educational Training Agreement parts IV/V' },
  { key: 'attestation_lgs', label: 'Attestation and Letter of Good Standing (LGS)' },
  { key: 'wpvp', label: 'WPVP training attestation' },
  { key: 'cs_orientation', label: 'CS clinical student orientation' },
  { key: 'orientation', label: 'Dignity Health (DH) orientation' },
  { key: 'conduct', label: 'Standards of conduct' },
  { key: 'wpvp_curriculum', label: 'Workplace Violence Prevention training curriculum' },
  { key: 'orientation_exam', label: 'Orientation exam' },
];

/** Vaccine items that are also satisfied by their own declination column. */
const DECLINATION_OF: Record<string, string> = {
  flu: 'flu_declination',
  hep_b: 'hep_b_declination',
  mmr: 'mmr_declination',
  tdap: 'tdap_declination',
  vzv: 'vzv_declination',
};

export interface OpenModule {
  key: string;
  label: string;
}

/**
 * Open (not done) mCE module boxes for one student.
 * - 3-state items (background check, drug test) are done only when 'complete' (the older boolean
 *   columns are retired and ignored).
 * - Plain items are done when true.
 * - A vaccine is also done when its declination is on file (the declination columns are not listed on
 *   their own: they are an alternative to the vaccine, not an extra requirement).
 * - COVID is counted by the mCE row's own box only, as the tracker's mCE tab shows it (no Complio cross-rule).
 * `mce` is null when the student has no mCE row at all: every item is then open.
 */
export function openMceModules(
  mce: Record<string, unknown> | null,
  mceComplete?: boolean | null,
): OpenModule[] {
  const row = mce || {};
  const open: OpenModule[] = [];
  for (const item of MCE_ITEMS) {
    const v = row[item.key];
    let done = 'threestate' in item ? v === 'complete' : v === true;
    if (!done && DECLINATION_OF[item.key]) done = row[DECLINATION_OF[item.key]] === true;
    if (!done) open.push({ key: item.key, label: item.label });
  }
  // `mceComplete` (compliance row's mce_complete) means the mCE package was paid; an ordinary item.
  // Omitted (undefined) = not considered.
  if (mceComplete !== undefined && mceComplete !== true) {
    open.push({ key: 'mce_package_paid', label: 'mCE package paid' });
  }
  return open;
}
