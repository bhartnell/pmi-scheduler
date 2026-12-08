/**
 * Pure planning helpers for /admin/semester-setup ("Set up a semester").
 *
 * No DB, no clock, no React. Every date is a YYYY-MM-DD string treated as
 * UTC midnight, the same convention as lib/semester-cascade.ts. Nothing here
 * invents a date: every date that comes out is computed from dates a person
 * typed or that already exist in the database.
 *
 * Two functions deliberately MIRROR existing server rules so the page can
 * preview without writing anything. If either server rule changes, change
 * the mirror and its test in the same commit:
 *   - computeClassDates   mirrors POST /api/scheduling/planner/generate
 *                         (first occurrence of the weekday on or after the
 *                          start date, one block per week, first_half /
 *                          second_half week ranges)
 *   - resolveSemesterForDate mirrors lib/planner-semester.ts
 *                         resolveSemesterIdForDate (cohort own-dates window
 *                         first, then the standard semester windows)
 */

// Self-contained on purpose: tests run under plain `node --test` (no bundler),
// which cannot resolve extensionless sibling imports. Same UTC-midnight
// convention as lib/semester-cascade.ts.
function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function daysBetween(lhs: string, rhs: string): number {
  const [ly, lm, ld] = lhs.split('-').map(Number);
  const [ry, rm, rd] = rhs.split('-').map(Number);
  return Math.round((Date.UTC(ly, lm - 1, ld) - Date.UTC(ry, rm - 1, rd)) / 86400000);
}

export const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** JS weekday (0 = Sunday) of a YYYY-MM-DD string. */
export function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** The Monday of the week that contains `date`. */
export function mondayOfWeek(date: string): string {
  const dow = weekdayOf(date);
  const back = dow === 0 ? 6 : dow - 1;
  return shiftDate(date, -back);
}

/**
 * Suggested standard start: the Monday that follows `weeksOff` full weeks off
 * after the week of the last class day. Last class Fri Dec 11 with one week
 * off gives Mon Dec 21 (week of Dec 14 is the week off). Returns null when
 * there is no last class day to count from. It only SUGGESTS; the page fills
 * the input only when the person presses Use.
 */
export function suggestedStart(lastClassDay: string | null, weeksOff: number): string | null {
  if (!lastClassDay) return null;
  const weeks = Math.max(0, Math.floor(weeksOff));
  return shiftDate(mondayOfWeek(lastClassDay), (weeks + 1) * 7);
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** "4 weeks", "2 days", "1 week and 3 days" for a positive day count. */
export function wordsForDays(days: number): string {
  const n = Math.abs(days);
  const weeks = Math.floor(n / 7);
  const rest = n % 7;
  if (weeks === 0) return plural(rest, 'day');
  if (rest === 0) return plural(weeks, 'week');
  return `${plural(weeks, 'week')} and ${plural(rest, 'day')}`;
}

export interface OwnDatesDiff {
  /** True when the group's first or last day differs from the standard window. */
  isOwn: boolean;
  /** "starts 4 weeks before the standard start", or null when it matches. */
  startWords: string | null;
  /** "ends 1 week after the standard end", or null when it matches. */
  endWords: string | null;
}

export function ownDatesDiff(
  standardStart: string,
  standardEnd: string,
  firstDay: string,
  lastDay: string
): OwnDatesDiff {
  const ds = daysBetween(firstDay, standardStart);
  const de = daysBetween(lastDay, standardEnd);
  return {
    isOwn: ds !== 0 || de !== 0,
    startWords:
      ds === 0 ? null : `starts ${wordsForDays(ds)} ${ds < 0 ? 'before' : 'after'} the standard start`,
    endWords:
      de === 0 ? null : `ends ${wordsForDays(de)} ${de < 0 ? 'before' : 'after'} the standard end`,
  };
}

/**
 * The semester number a group would be in next. `currentSemester` is the
 * number the cohort row says it is in now; null/0 means none yet. Returns
 * null when there is no next semester (already in 4).
 */
export function nextSemesterNumber(currentSemester: number | null | undefined): number | null {
  const c = Number.isFinite(currentSemester as number) ? (currentSemester as number) : 0;
  const next = Math.max(0, c) + 1;
  return next >= 1 && next <= 4 ? next : null;
}

/** A continuing group is listed when its next semester is 2 to 4. */
export function isContinuingCandidate(currentSemester: number | null | undefined): boolean {
  const n = nextSemesterNumber(currentSemester);
  return n !== null && n >= 2;
}

/** Next group number for a program: highest existing number + 1 (1 when none). */
export function nextGroupNumber(existing: Array<number | string | null | undefined>): number {
  let max = 0;
  for (const v of existing) {
    const n = typeof v === 'string' ? parseFloat(v) : v;
    if (typeof n === 'number' && Number.isFinite(n) && n > max) max = n;
  }
  return Math.floor(max) + 1;
}

export interface TemplateLine {
  course_code: string;
  course_name: string;
  duration_type: string | null;
  day_index: number;
  is_online: boolean | null;
}

/**
 * day_index -> weekday map from the weekdays a person picked. Day 1 is the
 * earliest weekday of the week, day 2 the next, and so on (Mon/Tue = {1:1,2:2}).
 */
export function dayMappingFromWeekdays(weekdays: number[]): Record<number, number> {
  const sorted = Array.from(new Set(weekdays)).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  const out: Record<number, number> = {};
  sorted.forEach((w, i) => {
    out[i + 1] = w;
  });
  return out;
}

/**
 * Every class date the generator would write, from the same template rows it
 * reads. Mirrors the week rules in POST /api/scheduling/planner/generate.
 * Online templates are skipped there, so they are skipped here.
 */
export function computeClassDates(
  templates: TemplateLine[],
  dayMapping: Record<number, number>,
  startDate: string
): string[] {
  const dates: string[] = [];
  for (const t of templates) {
    if (t.is_online) continue;
    const weekday = dayMapping[t.day_index];
    if (weekday === undefined) continue;
    const dow = weekdayOf(startDate);
    let until = weekday - dow;
    if (until < 0) until += 7;
    const first = shiftDate(startDate, until);
    let startWeek = 1;
    let endWeek = 15;
    if (t.duration_type === 'first_half') {
      endWeek = t.day_index === 1 ? 8 : 7;
    } else if (t.duration_type === 'second_half') {
      startWeek = t.day_index === 1 ? 9 : 8;
    }
    for (let w = startWeek; w <= endWeek; w++) dates.push(shiftDate(first, (w - 1) * 7));
  }
  return dates;
}

export interface SemesterWindowRow {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  is_active?: boolean;
}

export interface OwnWindow {
  semester_id: string;
  start_date: string;
  end_date: string;
}

/**
 * Which semester the generator would file `date` under, or null when none.
 * Own-dates window first, then the earliest active semester window that
 * contains the date. `ownWindow` is the group's window for THIS semester.
 */
export function resolveSemesterForDate(
  date: string,
  ownWindow: OwnWindow | null,
  semesters: SemesterWindowRow[]
): string | null {
  if (ownWindow && date >= ownWindow.start_date && date <= ownWindow.end_date) {
    return ownWindow.semester_id;
  }
  const hit = semesters
    .filter(s => s.is_active !== false && s.start_date <= date && date <= s.end_date)
    .sort((a, b) => (a.start_date < b.start_date ? -1 : a.start_date > b.start_date ? 1 : 0))[0];
  return hit?.id ?? null;
}

export interface RowPreview {
  classDayCount: number;
  firstClassDay: string | null;
  lastClassDay: string | null;
  /** Dates filed under a different semester than the one being set up. */
  filedElsewhere: Array<{ semesterId: string; semesterName: string; dates: string[] }>;
  /** Dates no semester contains. */
  unfiled: string[];
}

export function previewRow(args: {
  dates: string[];
  semesterId: string;
  ownWindow: OwnWindow | null;
  semesters: SemesterWindowRow[];
}): RowPreview {
  const sorted = [...args.dates].sort();
  const elsewhere = new Map<string, string[]>();
  const unfiled: string[] = [];
  for (const d of sorted) {
    const id = resolveSemesterForDate(d, args.ownWindow, args.semesters);
    if (id === null) unfiled.push(d);
    else if (id !== args.semesterId) {
      const list = elsewhere.get(id) ?? [];
      list.push(d);
      elsewhere.set(id, list);
    }
  }
  return {
    classDayCount: sorted.length,
    firstClassDay: sorted[0] ?? null,
    lastClassDay: sorted[sorted.length - 1] ?? null,
    filedElsewhere: Array.from(elsewhere.entries()).map(([semesterId, dates]) => ({
      semesterId,
      semesterName: args.semesters.find(s => s.id === semesterId)?.name ?? '(unnamed semester)',
      dates,
    })),
    unfiled,
  };
}

export interface SetupRow {
  key: string;
  kind: 'continuing' | 'new';
  include: boolean;
  cohortId: string | null;
  programAbbr: string;
  groupNumber: number;
  semesterNumber: number;
  firstDay: string;
  lastDay: string;
  classDays: number[];
  /** Blocks this group already has in the semester being set up. */
  existingBlockCount: number;
  /** An own-dates row already exists for this group and semester. */
  hasOwnWindow: boolean;
}

export type PlanStep =
  | { step: 'create_group'; programAbbr: string; groupNumber: number }
  | { step: 'upsert_program_schedule'; classDays: number[] }
  | { step: 'set_own_dates'; start: string; end: string }
  | { step: 'remove_own_dates' }
  | { step: 'generate'; startDate: string; semesterNumber: number }
  | { step: 'set_current_semester'; semesterNumber: number };

export type RowPlan =
  | { ok: true; steps: PlanStep[] }
  | { ok: false; reason: string };

/**
 * What Create would do for one row, in order. A group that already has blocks
 * in this semester is refused with a plain message and nothing is planned
 * (Create is additive only, never clear_existing).
 */
export function buildRowPlan(
  row: SetupRow,
  standardStart: string,
  standardEnd: string,
  semesterLabel: string
): RowPlan {
  const label = `${row.programAbbr} Group ${row.groupNumber}`;
  if (!row.firstDay || !row.lastDay) return { ok: false, reason: `${label}: first and last day are required.` };
  if (row.lastDay < row.firstDay) return { ok: false, reason: `${label}: last day is before first day.` };
  if (row.classDays.length === 0) return { ok: false, reason: `${label}: pick at least one class day.` };
  if (row.existingBlockCount > 0) {
    return {
      ok: false,
      reason: `${label} already has ${row.existingBlockCount} class days in ${semesterLabel}. Nothing was changed. Remove or edit them on the planner if they are wrong.`,
    };
  }
  const steps: PlanStep[] = [];
  if (row.kind === 'new') steps.push({ step: 'create_group', programAbbr: row.programAbbr, groupNumber: row.groupNumber });
  steps.push({ step: 'upsert_program_schedule', classDays: row.classDays });
  const own = ownDatesDiff(standardStart, standardEnd, row.firstDay, row.lastDay).isOwn;
  if (own) steps.push({ step: 'set_own_dates', start: row.firstDay, end: row.lastDay });
  else if (row.hasOwnWindow) steps.push({ step: 'remove_own_dates' });
  steps.push({ step: 'generate', startDate: row.firstDay, semesterNumber: row.semesterNumber });
  steps.push({ step: 'set_current_semester', semesterNumber: row.semesterNumber });
  return { ok: true, steps };
}

/** Plain-words line for a step, used on the confirm panel and in errors. */
export function describeStep(s: PlanStep): string {
  switch (s.step) {
    case 'create_group':
      return `create ${s.programAbbr} Group ${s.groupNumber}`;
    case 'upsert_program_schedule':
      return `add to this semester (${s.classDays.map(d => WEEKDAY_NAMES[d]).join(', ')})`;
    case 'set_own_dates':
      return `save its own dates ${s.start} to ${s.end}`;
    case 'remove_own_dates':
      return 'remove its own dates (back to the standard)';
    case 'generate':
      return `write class days from ${s.startDate}`;
    case 'set_current_semester':
      return `move it to semester ${s.semesterNumber}`;
  }
}

/** What the real generator (dry_run: true) answers; only the fields compared. */
export interface DryRunSummary {
  block_count: number;
  breakdown: Array<{ semester_id: string; block_count: number }>;
  unmapped_dates: string[];
}

/**
 * Compare the page's own preview with the real generator's dry run before any
 * class day is written. Returns plain-words differences; an empty list means
 * they agree (total, per-semester counts, and dates under no semester).
 * Note the generator files by date, so the counts it reports per semester are
 * the ones that will actually be written.
 */
export function compareDryRun(preview: RowPreview, dry: DryRunSummary, semesterId: string): string[] {
  const diffs: string[] = [];
  if (preview.classDayCount !== dry.block_count) {
    diffs.push(`Total class days: page preview ${preview.classDayCount}, generator ${dry.block_count}.`);
  }
  const unmapped = dry.unmapped_dates?.length ?? 0;
  if (preview.unfiled.length !== unmapped) {
    diffs.push(`Dates under no semester: page preview ${preview.unfiled.length}, generator ${unmapped}.`);
  }
  const realBySem = new Map<string, number>();
  for (const b of dry.breakdown ?? []) realBySem.set(b.semester_id, (realBySem.get(b.semester_id) ?? 0) + b.block_count);
  // Dates under no semester are pinned to the semester being set up, so they
  // are counted there by the generator.
  const previewElsewhere = preview.filedElsewhere.reduce((n, f) => n + f.dates.length, 0);
  const previewHere = preview.classDayCount - previewElsewhere;
  const realHere = realBySem.get(semesterId) ?? 0;
  if (previewHere !== realHere) {
    diffs.push(`In this semester: page preview ${previewHere}, generator ${realHere}.`);
  }
  for (const f of preview.filedElsewhere) {
    const real = realBySem.get(f.semesterId) ?? 0;
    if (real !== f.dates.length) {
      diffs.push(`${f.semesterName}: page preview ${f.dates.length}, generator ${real}.`);
    }
  }
  return diffs;
}

/**
 * A new group must not duplicate an existing one: same program and number.
 * Returns the stop message, or null when it is safe to create.
 */
export function duplicateGroupMessage(
  programAbbr: string,
  groupNumber: number,
  loaded: Array<{ program_abbreviation: string | null; cohort_number: number }>
): string | null {
  const abbr = programAbbr.trim().toLowerCase();
  const same = (a: string | null) => {
    const x = (a ?? '').trim().toLowerCase();
    return x === abbr || (['pm', 'paramedic'].includes(x) && ['pm', 'paramedic'].includes(abbr));
  };
  return loaded.some(g => same(g.program_abbreviation) && Number(g.cohort_number) === Number(groupNumber))
    ? `${programAbbr} Group ${groupNumber} already exists`
    : null;
}

/** True when a semester update answered 207 with a failed own-dates write. */
export function ownDatesWriteFailed(body: { override_upsert_error?: unknown; override_delete_error?: unknown } | null | undefined): boolean {
  return !!(body && (body.override_upsert_error || body.override_delete_error));
}
