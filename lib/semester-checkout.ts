// End-of-semester check-out rules (pure, no I/O) shared by the API route, the page and the tests.
//
// A student may be RELEASED only when four things are green:
//   Complio (Rae's master tick), mCE (Rae's master tick), Platinum confirmed (Ben's tick),
//   Passing all classes (tick). Complio + mCE are the same two manual master ticks that
//   /api/clinical/tracker-readiness already defines as "ready"; this page introduces no new
//   completion criteria for them and never writes to the tables that hold them.
//
// The "open mCE module boxes" list is INFORMATIONAL ONLY. It never blocks Release.

export type CheckoutField = 'platinum_confirmed' | 'grades_passing' | 'released' | 'notes';

export type RowStatus = 'hold' | 'ready' | 'released' | 'released_stale';

export interface CheckoutFlags {
  complio: boolean;
  mce: boolean;
  platinum: boolean;
  grades: boolean;
}

export const MISSING_LABELS: Record<keyof CheckoutFlags, string> = {
  complio: 'Complio',
  mce: 'mCE',
  platinum: 'Platinum confirmed',
  grades: 'Passing all classes',
};

const ORDER: (keyof CheckoutFlags)[] = ['complio', 'mce', 'platinum', 'grades'];

/** Which of the four are not green, in column order, as display labels. */
export function missingItems(f: CheckoutFlags): string[] {
  return ORDER.filter(k => !f[k]).map(k => MISSING_LABELS[k]);
}

export function canRelease(f: CheckoutFlags): boolean {
  return missingItems(f).length === 0;
}

/** Plain reason shown on the disabled Release tick and returned by the server. */
export function releaseBlockedReason(f: CheckoutFlags): string | null {
  const m = missingItems(f);
  if (m.length === 0) return null;
  return `Cannot release: ${m.join(', ')} not green yet`;
}

/**
 * Row status word.
 * released_stale = Release is on but Rae has since unticked Complio or mCE. Nothing is changed
 * automatically; the page just says so in amber.
 */
export function rowStatus(f: CheckoutFlags, released: boolean): { status: RowStatus; staleItems: string[] } {
  if (released) {
    const stale = [!f.complio ? MISSING_LABELS.complio : null, !f.mce ? MISSING_LABELS.mce : null].filter(
      (x): x is string => x !== null,
    );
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

export type WriteCheck = { ok: true } | { ok: false; reason: string };

/**
 * Server-side guard for one tick/notes write. `current` is the live state at the moment of the
 * write (Complio/mCE re-read from the tracker tables, ticks from the check-out row).
 */
export function checkWrite(
  field: CheckoutField,
  value: unknown,
  current: CheckoutFlags & { released: boolean },
): WriteCheck {
  if (field === 'notes') {
    if (value !== null && typeof value !== 'string') return { ok: false, reason: 'Notes must be text' };
    if (typeof value === 'string' && value.length > 4000) return { ok: false, reason: 'Note is too long' };
    return { ok: true };
  }
  if (typeof value !== 'boolean') return { ok: false, reason: 'Value must be true or false' };

  if (field === 'released' && value === true) {
    const reason = releaseBlockedReason(current);
    return reason ? { ok: false, reason } : { ok: true };
  }
  if ((field === 'platinum_confirmed' || field === 'grades_passing') && value === false && current.released) {
    return { ok: false, reason: 'Take Release off first' };
  }
  return { ok: true };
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
 * - COVID is done by the vaccine OR an exemption on file ("either one makes the other N/A",
 *   lib/clinical-covid.ts). The exemption lives on the Complio row, so it is passed in.
 * `mce` is null when the student has no mCE row at all: every item is then open.
 */
export function openMceModules(
  mce: Record<string, unknown> | null,
  complioCovid: { covid_complete?: boolean | null; covid_exemption?: boolean | null } | null,
): OpenModule[] {
  const row = mce || {};
  const open: OpenModule[] = [];
  for (const item of MCE_ITEMS) {
    const v = row[item.key];
    let done = 'threestate' in item ? v === 'complete' : v === true;
    if (!done && DECLINATION_OF[item.key]) done = row[DECLINATION_OF[item.key]] === true;
    if (!done && item.key === 'covid') {
      done = complioCovid?.covid_complete === true || complioCovid?.covid_exemption === true;
    }
    if (!done) open.push({ key: item.key, label: item.label });
  }
  return open;
}
