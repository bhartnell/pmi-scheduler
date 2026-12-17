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
export function shiftDate(date: string, days: number): string {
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

/** A school-wide no-class date range (inclusive), e.g. winter break. */
export interface NoClassRange {
  start_date: string;
  end_date: string;
  label?: string | null;
  /**
   * 'break' (default): a week left with no class days is skipped and the 15
   * class weeks carry on after it. 'holiday': only the class day on it is not
   * created; the week still counts and the end date does not move.
   */
  kind?: 'break' | 'holiday';
}

/** The range that contains `date`, or null. */
export function noClassRangeFor(date: string, ranges: NoClassRange[] | undefined | null): NoClassRange | null {
  for (const r of ranges ?? []) {
    if (r.start_date && r.end_date && date >= r.start_date && date <= r.end_date) return r;
  }
  return null;
}

/** First date on or after `startDate` that falls on `weekday` (0 = Sunday). */
export function firstOnOrAfter(startDate: string, weekday: number): string {
  let until = weekday - weekdayOf(startDate);
  if (until < 0) until += 7;
  return shiftDate(startDate, until);
}

export interface ClassWeekOffsets {
  /** offsets[n] = calendar weeks after the first occurrence for class week n (index 0 unused). */
  offsets: number[];
  /** Whole calendar weeks skipped because every class day fell in a no-class range. */
  skippedWeeks: Array<{ weekOf: string; label: string }>;
}

/**
 * Where each class week lands on the calendar. With no ranges, class week n
 * is calendar week n - 1 (the generator's original rule). A calendar week
 * whose class days ALL fall inside a no-class range is skipped and the class
 * week count carries on after it. Week 1 uses `week1Weekdays`, later weeks
 * use `laterWeekdays`. This one function is used by the generator and by the
 * page preview so they cannot disagree.
 */
export function classWeekOffsets(
  startDate: string,
  week1Weekdays: number[],
  laterWeekdays: number[],
  ranges: NoClassRange[] | undefined | null,
  weekCount = 15
): ClassWeekOffsets {
  const offsets: number[] = [0];
  const skippedWeeks: Array<{ weekOf: string; label: string }> = [];
  // Only BREAKS can empty a week out of the count; a holiday just costs its day.
  const breaks = (ranges ?? []).filter(r => r.kind !== 'holiday');
  let n = 1;
  for (let k = 0; n <= weekCount && k < 200; k++) {
    const set = n === 1 ? week1Weekdays : laterWeekdays;
    const dates = set.map(wd => shiftDate(firstOnOrAfter(startDate, wd), 7 * k));
    if (breaks.length > 0 && dates.length > 0 && dates.every(d => noClassRangeFor(d, breaks))) {
      skippedWeeks.push({
        weekOf: mondayOfWeek(dates[0]),
        label: noClassRangeFor(dates[0], breaks)?.label || 'no class',
      });
      continue;
    }
    offsets[n] = k;
    n++;
  }
  return { offsets, skippedWeeks };
}

export interface ClassPlanOptions {
  /** day_index -> weekday for class week 1 only. Defaults to dayMapping. */
  week1DayMapping?: Record<number, number> | null;
  noClassRanges?: NoClassRange[] | null;
  weekCount?: number;
}

export interface ClassPlan {
  dates: string[];
  /** Class days dropped because they sit inside a no-class range in a week that otherwise meets. */
  notCreated: Array<{ date: string; label: string; course_code: string }>;
  skippedWeeks: Array<{ weekOf: string; label: string }>;
  /** Class weeks that carry at least one class day. */
  classWeeks: number;
  /** Half-semester switch dates worked out from the class dates this plan writes. */
  halfSwitches: HalfSwitch[];
}

/**
 * Every class date the generator would write, with what was left out and why.
 * Mirrors the week rules in POST /api/scheduling/planner/generate (which calls
 * the same helpers). Online templates are skipped there, so they are skipped here.
 */
export function computeClassPlan(
  templates: TemplateLine[],
  dayMapping: Record<number, number>,
  startDate: string,
  opts: ClassPlanOptions = {}
): ClassPlan {
  const week1Map = opts.week1DayMapping ?? dayMapping;
  const ranges = opts.noClassRanges ?? [];
  const weekCount = opts.weekCount ?? 15;
  const { offsets, skippedWeeks } = classWeekOffsets(
    startDate,
    Object.values(week1Map),
    Object.values(dayMapping),
    ranges,
    weekCount
  );
  const dates: string[] = [];
  const notCreated: ClassPlan['notCreated'] = [];
  const weeksWithDays = new Set<number>();
  const switchBlocks: HalfSwitchBlock[] = [];
  for (const t of templates) {
    if (t.is_online) continue;
    let startWeek = 1;
    let endWeek = weekCount;
    if (t.duration_type === 'first_half') {
      endWeek = t.day_index === 1 ? 8 : 7;
    } else if (t.duration_type === 'second_half') {
      startWeek = t.day_index === 1 ? 9 : 8;
    }
    for (let w = startWeek; w <= endWeek; w++) {
      const weekday = (w === 1 ? week1Map : dayMapping)[t.day_index];
      if (weekday === undefined || offsets[w] === undefined) continue;
      const date = shiftDate(firstOnOrAfter(startDate, weekday), 7 * offsets[w]);
      const hit = noClassRangeFor(date, ranges);
      if (hit) {
        notCreated.push({ date, label: hit.label || 'no class', course_code: t.course_code });
      } else {
        dates.push(date);
        weeksWithDays.add(w);
        if (t.duration_type === 'first_half' || t.duration_type === 'second_half') {
          switchBlocks.push({ block_date: date, course_code: t.course_code, duration_type: t.duration_type });
        }
      }
    }
  }
  return { dates, notCreated, skippedWeeks, classWeeks: weeksWithDays.size, halfSwitches: halfSemesterSwitches(switchBlocks) };
}

/** Class dates only. Same as computeClassPlan(...).dates. */
export function computeClassDates(
  templates: TemplateLine[],
  dayMapping: Record<number, number>,
  startDate: string,
  opts: ClassPlanOptions = {}
): string[] {
  return computeClassPlan(templates, dayMapping, startDate, opts).dates;
}

/**
 * When a no-class range sits in the gap between the last class day and the
 * suggested start (or holds the suggested start), the first Monday after it.
 * Null when no range is in the way. Only a suggestion; the page fills the
 * input only when the person presses Use.
 */
export function startAfterNoClass(
  lastClassDay: string | null,
  suggested: string | null,
  ranges: NoClassRange[] | undefined | null
): { start: string; label: string } | null {
  if (!lastClassDay || !suggested) return null;
  let start = suggested;
  let label = '';
  for (let guard = 0; guard < 20; guard++) {
    // A range overlapping the days from the day after the last class through the start.
    const hit = (ranges ?? []).find(r => r.start_date <= start && r.end_date > lastClassDay && r.end_date >= start);
    if (!hit) break;
    const next = shiftDate(hit.end_date, 1);
    start = weekdayOf(next) === 1 ? next : shiftDate(mondayOfWeek(next), 7);
    label = hit.label || 'no class';
  }
  return start !== suggested ? { start, label } : null;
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
  /** Class weeks that carry at least one class day (set when a plan was passed). */
  classWeeks?: number;
  /** Class days left out because a no-class range covers them. */
  notCreated?: Array<{ date: string; label: string; course_code: string }>;
  /** Whole weeks skipped because every class day fell in a no-class range. */
  skippedWeeks?: Array<{ weekOf: string; label: string }>;
  /** Half-semester switch dates (last first-half class day, first second-half class day). */
  halfSwitches?: HalfSwitch[];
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
  plan?: ClassPlan;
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
    classWeeks: args.plan?.classWeeks,
    notCreated: args.plan?.notCreated,
    skippedWeeks: args.plan?.skippedWeeks,
    halfSwitches: args.plan?.halfSwitches,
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

/**
 * What a program's course template for one semester looks like, decided by DATA
 * (never by the semester number): 'none' = no course lines at all,
 * 'all_online' = every line is online (nothing can land on a weekday),
 * 'has_on_ground' = at least one on-ground line.
 */
export type TemplateKind = 'none' | 'all_online' | 'has_on_ground';

export function templateKindOf(lines: Array<{ is_online?: boolean | null }>): TemplateKind {
  if (lines.length === 0) return 'none';
  return lines.every(l => !!l.is_online) ? 'all_online' : 'has_on_ground';
}

/** One plain line saying why an all-online row needs no class days; names the courses from the template. */
export function noOnGroundNote(
  semesterNumber: number,
  lines: Array<{ course_code?: string | null; course_name?: string | null }>
): string {
  const names: string[] = [];
  for (const l of lines) {
    const code = (l.course_code ?? '').trim();
    const name = (l.course_name ?? '').trim();
    const full = code && !name.toLowerCase().startsWith(code.toLowerCase()) ? `${code} ${name}`.trim() : name || code;
    if (full && !names.includes(full)) names.push(full);
  }
  const list = names.length > 0 ? ` (${names.join(', ')}, all online)` : '';
  return `Semester ${semesterNumber} has no on-ground classes${list}. No class days are written.`;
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
  /**
   * Weekdays the group meets on from class week 2 on. `classDays` is where week 1
   * meets. null/undefined = same as classDays (the original single-set behaviour).
   */
  fromWeek2Days?: number[] | null;
  /**
   * Year grid only. 'no_on_ground': the semester has no on-ground classes, so only its own dates
   * and the semester record are written (no program schedule, no generator, no labs), whatever the
   * template data says. 'stage_only': the group already has class days in this term; only the
   * semester record is written (nothing else, no class days).
   */
  recordOnly?: 'no_on_ground' | 'stage_only';
  /**
   * What the course template says for this row's program and semester. Only
   * 'all_online' changes the plan: no class days are needed or written.
   * undefined / 'none' / 'has_on_ground' keep today's behaviour.
   */
  templateKind?: TemplateKind;
}

/**
 * The weekdays a row meets on from week 2. A person's pick wins; otherwise
 * `oneDayDefault` (paramedic semester 3) gives the earliest class day only;
 * otherwise the same days as week 1.
 */
export function effectiveLaterDays(
  classDays: number[],
  fromWeek2Days: number[] | null | undefined,
  oneDayDefault: boolean
): number[] {
  if (fromWeek2Days && fromWeek2Days.length > 0) return fromWeek2Days;
  if (oneDayDefault && classDays.length > 1) {
    const first = dayMappingFromWeekdays(classDays)[1];
    return first === undefined ? classDays : [first];
  }
  return classDays;
}

/** True when two weekday sets are the same days. */
export function sameDays(a: number[], b: number[]): boolean {
  const x = Array.from(new Set(a)).sort();
  const y = Array.from(new Set(b)).sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

export type PlanStep =
  | { step: 'create_group'; programAbbr: string; groupNumber: number }
  | { step: 'upsert_program_schedule'; classDays: number[] }
  | { step: 'set_own_dates'; start: string; end: string }
  | { step: 'remove_own_dates' }
  | { step: 'generate'; startDate: string; semesterNumber: number }
  | { step: 'place_labs'; startDate: string; semesterNumber: number; labsOnly: boolean }
  // Phase A: Create RECORDS "this group is semester N in this term from A to B"; it no longer
  // moves the group's current semester. The number follows the dates (lib/semester-stages.ts).
  | { step: 'record_stage'; semesterNumber: number; start: string; end: string; hasClassDays: boolean };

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
  semesterLabel: string,
  /** "Also place labs from the lab template" is ticked for this row. */
  placeLabs = false
): RowPlan {
  const label = `${row.programAbbr} Group ${row.groupNumber}`;
  if (!row.firstDay || !row.lastDay) return { ok: false, reason: `${label}: first and last day are required.` };
  if (row.lastDay < row.firstDay) return { ok: false, reason: `${label}: last day is before first day.` };
  if (!(row.semesterNumber >= 1)) return { ok: false, reason: `${label}: semester not recorded for this term, so nothing was changed.` };
  if (row.recordOnly === 'stage_only') {
    const only: PlanStep[] = [];
    if (row.kind === 'new') return { ok: false, reason: `${label}: a new group cannot be recorded without its class days.` };
    only.push({ step: 'record_stage', semesterNumber: row.semesterNumber, start: row.firstDay, end: row.lastDay, hasClassDays: true });
    return { ok: true, steps: only };
  }
  const allOnline = row.templateKind === 'all_online' || row.recordOnly === 'no_on_ground';
  if (!allOnline && row.classDays.length === 0) return { ok: false, reason: `${label}: pick at least one class day.` };
  if (row.existingBlockCount > 0 && placeLabs && row.kind === 'continuing') {
    // Labs only: the class days already exist, so write nothing for them.
    // Only lab days are added, each linked to the lab block already on its date.
    return { ok: true, steps: [{ step: 'place_labs', startDate: row.firstDay, semesterNumber: row.semesterNumber, labsOnly: true }] };
  }
  if (row.existingBlockCount > 0) {
    return {
      ok: false,
      reason: `${label} already has ${row.existingBlockCount} class days in ${semesterLabel}. Nothing was changed. Remove or edit them on the planner if they are wrong.`,
    };
  }
  const steps: PlanStep[] = [];
  if (row.kind === 'new') steps.push({ step: 'create_group', programAbbr: row.programAbbr, groupNumber: row.groupNumber });
  if (allOnline) {
    // No on-ground class: no program schedule, no generator call (it answers
    // 400 "No blocks to generate" for an all-online template), no labs. Only the
    // group's own dates and its move to this semester are written.
    const ownOnline = ownDatesDiff(standardStart, standardEnd, row.firstDay, row.lastDay).isOwn;
    if (ownOnline) steps.push({ step: 'set_own_dates', start: row.firstDay, end: row.lastDay });
    else if (row.hasOwnWindow) steps.push({ step: 'remove_own_dates' });
    steps.push({ step: 'record_stage', semesterNumber: row.semesterNumber, start: row.firstDay, end: row.lastDay, hasClassDays: false });
    return { ok: true, steps };
  }
  // The days the group meets on at any point in this semester (week 1 and later).
  const allDays = Array.from(new Set([...row.classDays, ...(row.fromWeek2Days ?? [])]));
  steps.push({ step: 'upsert_program_schedule', classDays: allDays });
  const own = ownDatesDiff(standardStart, standardEnd, row.firstDay, row.lastDay).isOwn;
  if (own) steps.push({ step: 'set_own_dates', start: row.firstDay, end: row.lastDay });
  else if (row.hasOwnWindow) steps.push({ step: 'remove_own_dates' });
  steps.push({ step: 'generate', startDate: row.firstDay, semesterNumber: row.semesterNumber });
  if (placeLabs) steps.push({ step: 'place_labs', startDate: row.firstDay, semesterNumber: row.semesterNumber, labsOnly: false });
  steps.push({ step: 'record_stage', semesterNumber: row.semesterNumber, start: row.firstDay, end: row.lastDay, hasClassDays: true });
  return { ok: true, steps };
}

/**
 * What a press of Create does for one group.
 * - A group with finished steps this page session is CONTINUED from the plan it was
 *   started with (never re-planned from refreshed counts, which would call a group whose
 *   class days were just written "already has class days" and refuse it).
 * - A group with no finished steps is planned fresh, exactly as before.
 */
export type ResumeDecision =
  | { action: 'run'; steps: PlanStep[]; resumed: boolean }
  | { action: 'refuse'; reason: string }
  | { action: 'complete' };

export function decideResume(
  startedPlan: RowPlan | null | undefined,
  finishedSteps: ReadonlySet<string> | string[] | null | undefined,
  freshPlan: RowPlan
): ResumeDecision {
  const finished = new Set<string>(finishedSteps ? Array.from(finishedSteps) : []);
  if (finished.size > 0 && startedPlan && startedPlan.ok) {
    const remaining = startedPlan.steps.filter(s => !finished.has(s.step));
    if (remaining.length === 0) return { action: 'complete' };
    return { action: 'run', steps: remaining, resumed: true };
  }
  if (!freshPlan.ok) return { action: 'refuse', reason: freshPlan.reason };
  return { action: 'run', steps: freshPlan.steps, resumed: false };
}

/** Row/Preview line for a group that is part-way through. */
export function halfDoneLine(written: PlanStep[], remaining: PlanStep[]): string {
  const wrote = written.some(s => s.step === 'generate')
    ? 'class days written'
    : written.length > 0 ? 'part written' : 'nothing written yet';
  return `${wrote}; still to do: ${remaining.map(describeStep).join('; ')}`;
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
    case 'place_labs':
      return s.labsOnly
        ? 'add lab days from the lab template, linked to the lab blocks already on the schedule'
        : 'add lab days from the lab template, linked to the new lab blocks';
    case 'record_stage':
      return `record it as semester ${s.semesterNumber} for this term (its number changes on the first day, ${s.start})`;
  }
}

/** What the real generator (dry_run: true) answers; only the fields compared. */
export interface DryRunSummary {
  block_count: number;
  breakdown: Array<{ semester_id: string; block_count: number }>;
  unmapped_dates: string[];
  /** Class days the generator left out because of a no-class range. */
  not_created?: Array<{ date: string }>;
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
  const dryNotCreated = dry.not_created?.length ?? 0;
  const previewNotCreated = preview.notCreated?.length ?? 0;
  if (dryNotCreated !== previewNotCreated) {
    diffs.push(`Class days left out by no-class dates: page preview ${previewNotCreated}, generator ${dryNotCreated}.`);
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

// ───────────────────────── Labs from the lab template (BUILD C) ─────────────────────────
//
// Which weekday a template lab lands on, and which dates are skipped, for the
// Set up a semester screen. Pure and shared: the page preview and
// POST /api/scheduling/planner/semester-labs both call computeLabPlan, so they
// cannot disagree. Additive by design: nothing here deletes or replaces.
//
// The weekday rule (confirmed on the card against live data, 2026-12-14):
//   - exactly ONE lab block that week  -> every lab template of that week goes
//     on that block's day, whatever its day_number
//   - exactly TWO lab blocks that week -> day_number 1 / 2 pick the first / second
//     lab block by day_index
//   - no lab block that week           -> no lab day (reported)
//   - anything else (3+ blocks, a day_number with no block) -> not created and
//     reported. The data does not settle it, so nothing is guessed.

/** The lab-type lines of a semester's course template (pmi_course_templates, block_type = 'lab'). */
export interface LabBlockLine {
  course_name: string;
  duration_type: string | null;
  day_index: number;
  start_time: string | null;
  end_time: string | null;
  is_online?: boolean | null;
}

/** A lab_day_templates row, with its station count. */
export interface LabTemplateLine {
  id: string;
  name: string | null;
  week_number: number | null;
  day_number: number | null;
  category?: string | null;
  station_count: number;
}

export interface ExistingLabDay {
  date: string;
  semester: number | null;
  week_number: number | null;
  day_number: number | null;
}

export interface LabDayPlanItem {
  date: string;
  week: number;
  dayNumber: number;
  title: string;
  templateId: string;
  stationCount: number;
  /** The lab block this lab day links to (its title, 'HH:MM-HH:MM'). */
  blockLabel: string;
  startTime: string | null;
  endTime: string | null;
}

export type LabNotCreatedKind = 'no_class' | 'no_lab_block' | 'exists' | 'same_day' | 'unsettled';

export interface LabNotCreated {
  date: string | null;
  week: number;
  dayNumber: number;
  title: string;
  kind: LabNotCreatedKind;
  reason: string;
}

export interface LabPlan {
  create: LabDayPlanItem[];
  notCreated: LabNotCreated[];
}

/** Template categories that belong to the AHA course generator, not to lab placement. */
export const NON_LAB_PLACEMENT_CATEGORIES = ['certification'];

/** Short "HH:MM" of a time string, or ''. */
function hhmm(t: string | null | undefined): string {
  return t ? t.slice(0, 5) : '';
}

/** First and last class week a course line runs (same rule as the generator). */
function lineWeeks(line: { duration_type: string | null; day_index: number }, weekCount: number): [number, number] {
  if (line.duration_type === 'first_half') return [1, line.day_index === 1 ? 8 : 7];
  if (line.duration_type === 'second_half') return [line.day_index === 1 ? 9 : 8, weekCount];
  return [1, weekCount];
}

/** Why a semester cannot place labs at all, in plain words, or null when it can. */
export function labPlacementBlocker(
  labTemplateCount: number,
  blockLines: LabBlockLine[]
): string | null {
  if (labTemplateCount === 0) return 'No lab templates exist for this program and semester.';
  if (blockLines.filter(b => !b.is_online).length === 0) {
    return "This semester's course template has no lab block, so there is no day to put labs on.";
  }
  return null;
}

export function computeLabPlan(args: {
  labTemplates: LabTemplateLine[];
  blockLines: LabBlockLine[];
  dayMapping: Record<number, number>;
  week1DayMapping?: Record<number, number> | null;
  startDate: string;
  noClassRanges?: NoClassRange[] | null;
  existing?: ExistingLabDay[];
  semesterNumber: number;
  weekCount?: number;
  /**
   * Labs-only mode (the group's class days already exist): a lab day is created
   * only on a date that really has a lab block. Pass the dates that do.
   */
  datesWithLabBlock?: Set<string> | null;
}): LabPlan {
  const weekCount = args.weekCount ?? 15;
  const ranges = args.noClassRanges ?? [];
  const week1Map = args.week1DayMapping ?? args.dayMapping;
  const lines = args.blockLines.filter(b => !b.is_online);
  const templates = args.labTemplates.filter(
    t => !NON_LAB_PLACEMENT_CATEGORIES.includes((t.category ?? '').toLowerCase())
  );
  const { offsets } = classWeekOffsets(
    args.startDate,
    Object.values(week1Map),
    Object.values(args.dayMapping),
    ranges,
    weekCount
  );
  const existing = args.existing ?? [];
  const existingKey = new Set(
    existing
      .filter(e => e.semester === args.semesterNumber && e.week_number != null && e.day_number != null)
      .map(e => `${e.week_number}-${e.day_number}`)
  );
  const existingDates = new Set(existing.map(e => e.date));

  const sorted = [...templates].sort(
    (a, b) => (a.week_number ?? 1) - (b.week_number ?? 1) || (a.day_number ?? 1) - (b.day_number ?? 1)
  );
  const candidates: LabDayPlanItem[] = [];
  const notCreated: LabNotCreated[] = [];

  for (const t of sorted) {
    const week = t.week_number ?? 1;
    const dayNumber = t.day_number ?? 1;
    const title = t.name || `Week ${week} Day ${dayNumber}`;
    const skip = (kind: LabNotCreatedKind, reason: string, date: string | null = null) =>
      notCreated.push({ date, week, dayNumber, title, kind, reason });

    if (offsets[week] === undefined) {
      skip('unsettled', `Week ${week} is past the ${weekCount} class weeks of this semester.`);
      continue;
    }
    // Lab blocks that run in this class week, in day order.
    const active = lines
      .filter(l => {
        const [s, e] = lineWeeks(l, weekCount);
        return week >= s && week <= e && (week === 1 ? week1Map : args.dayMapping)[l.day_index] !== undefined;
      })
      .sort((a, b) => a.day_index - b.day_index);
    let block: LabBlockLine | undefined;
    if (active.length === 0) {
      skip('no_lab_block', `No lab block in class week ${week}.`);
      continue;
    } else if (active.length === 1) {
      block = active[0];
    } else if (active.length === 2 && (dayNumber === 1 || dayNumber === 2)) {
      block = active[dayNumber - 1];
    } else {
      skip(
        'unsettled',
        active.length > 2
          ? `Class week ${week} has ${active.length} lab blocks; the template does not say which one day ${dayNumber} means.`
          : `Lab template day ${dayNumber} has no matching lab block in class week ${week}.`
      );
      continue;
    }
    const weekday = (week === 1 ? week1Map : args.dayMapping)[block.day_index];
    const date = shiftDate(firstOnOrAfter(args.startDate, weekday), 7 * offsets[week]);
    const hit = noClassRangeFor(date, ranges);
    if (hit) {
      skip('no_class', `No class: ${hit.label || 'no-class date'}.`, date);
      continue;
    }
    if (args.datesWithLabBlock && !args.datesWithLabBlock.has(date)) {
      skip('no_lab_block', 'No lab block on this date in the group\'s schedule.', date);
      continue;
    }
    if (existingKey.has(`${week}-${dayNumber}`)) {
      skip('exists', 'A lab day already exists for this group, semester, week and day.', date);
      continue;
    }
    if (existingDates.has(date)) {
      skip('exists', 'This group already has a lab day on this date.', date);
      continue;
    }
    candidates.push({
      date,
      week,
      dayNumber,
      title,
      templateId: t.id,
      stationCount: t.station_count,
      blockLabel: `${block.course_name} ${hhmm(block.start_time)}-${hhmm(block.end_time)}`.trim(),
      startTime: block.start_time,
      endTime: block.end_time,
    });
  }

  // Two templates on one date: keep the lower day number, report the rest.
  const create: LabDayPlanItem[] = [];
  const byDate = new Map<string, LabDayPlanItem>();
  for (const c of candidates) {
    const kept = byDate.get(c.date);
    if (!kept) {
      byDate.set(c.date, c);
      create.push(c);
    } else {
      notCreated.push({
        date: c.date,
        week: c.week,
        dayNumber: c.dayNumber,
        title: c.title,
        kind: 'same_day',
        reason: `Another lab template ("${kept.title}") already takes this date; one lab block holds one lab day.`,
      });
    }
  }
  create.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { create, notCreated };
}

/** What the real route (dry_run: true) answers; only the fields compared. */
export interface LabDryRunSummary {
  create: Array<{ date: string; week: number; dayNumber: number }>;
  not_created: Array<{ kind: LabNotCreatedKind; date: string | null }>;
}

/**
 * Compare the page's lab preview with the route's dry run before any lab day
 * is written. Empty list = they agree. The route also knows which lab days
 * already exist, so it may move days from "create" to "exists"; the page
 * preview cannot see those, so create + exists on the route must equal the
 * page's create list, date for date.
 */
export function compareLabDryRun(preview: LabPlan, dry: LabDryRunSummary): string[] {
  const diffs: string[] = [];
  const mine = preview.create.map(c => c.date).sort();
  const theirs = [
    ...dry.create.map(c => c.date),
    ...dry.not_created.filter(n => n.kind === 'exists' && n.date).map(n => n.date as string),
  ].sort();
  if (mine.length !== theirs.length) {
    diffs.push(`Lab days: page preview ${mine.length}, route ${theirs.length}.`);
  } else {
    const off = mine.findIndex((d, i) => d !== theirs[i]);
    if (off >= 0) diffs.push(`Lab day dates differ (page ${mine[off]}, route ${theirs[off]}).`);
  }
  const myNo = preview.notCreated.filter(n => n.kind !== 'exists').length;
  const theirNo = dry.not_created.filter(n => n.kind !== 'exists').length;
  if (myNo !== theirNo) diffs.push(`Lab days left out: page preview ${myNo}, route ${theirNo}.`);
  return diffs;
}

// ---------------------------------------------------------------------------
// BUILD E: suggested end date + live class-week counter
// ---------------------------------------------------------------------------

/** Class dates (one per class weekday) of calendar week `k` after the start. */
function weekDates(startDate: string, weekdays: number[], k: number): string[] {
  return weekdays.map(wd => shiftDate(firstOnOrAfter(startDate, wd), 7 * k)).sort();
}

export interface WeekScanOptions {
  /** Weekdays (0 = Sunday) for class week 1. Defaults to laterWeekdays. */
  week1Weekdays?: number[] | null;
  noClassRanges?: NoClassRange[] | null;
}

export interface WeekScanWeek {
  /** Calendar week number after the start (0 = the week of the start). */
  calendarWeek: number;
  /** The class dates of that calendar week. */
  dates: string[];
  /** True when every class day falls in a break: the week does not count. */
  skipped: boolean;
  /** Class week number (1-based) when it counts, otherwise null. */
  classWeek: number | null;
}

/**
 * One walk over the calendar weeks from `startDate`, the same skip rule as
 * classWeekOffsets: only a BREAK that covers every class day of a week skips
 * it. A holiday week still counts as a class week. Used for both the
 * suggested end and the live week counter, so the two cannot disagree.
 */
export function scanClassWeeks(
  startDate: string,
  laterWeekdays: number[],
  opts: WeekScanOptions = {},
  maxCalendarWeeks = 80
): WeekScanWeek[] {
  const week1 = opts.week1Weekdays && opts.week1Weekdays.length > 0 ? opts.week1Weekdays : laterWeekdays;
  const breaks = (opts.noClassRanges ?? []).filter(r => r.kind !== 'holiday');
  const out: WeekScanWeek[] = [];
  if (!startDate || laterWeekdays.length === 0) return out;
  let n = 0;
  for (let k = 0; k < maxCalendarWeeks; k++) {
    const dates = weekDates(startDate, n === 0 ? week1 : laterWeekdays, k);
    const skipped = breaks.length > 0 && dates.every(d => noClassRangeFor(d, breaks));
    if (!skipped) n++;
    out.push({ calendarWeek: k, dates, skipped, classWeek: skipped ? null : n });
  }
  return out;
}

/** Last class day of class week `weekCount` (default 15) from `startDate`, or null. */
export function suggestedEnd(
  startDate: string,
  laterWeekdays: number[],
  opts: WeekScanOptions & { weekCount?: number } = {}
): string | null {
  const target = opts.weekCount ?? 15;
  const hit = scanClassWeeks(startDate, laterWeekdays, opts).find(w => w.classWeek === target && !w.skipped);
  return hit ? hit.dates[hit.dates.length - 1] : null;
}

export interface WeekCounter {
  /** Class weeks whose class days all sit on or before the end date. */
  classWeeks: number;
  /** Calendar weeks inside the window skipped because a break covers every class day. */
  noClassWeeks: number;
  /** classWeeks - 15 (negative = short). */
  difference: number;
  /** Plain verdict: "15 class weeks", "14 class weeks - 1 short", "16 class weeks - 1 over". */
  verdict: string;
  ok: boolean;
}

/**
 * How many class weeks the typed start-to-end holds. A week counts when its
 * last class day is on or before the end date; a holiday week still counts.
 */
export function weekCounter(
  startDate: string,
  endDate: string,
  laterWeekdays: number[],
  opts: WeekScanOptions & { target?: number } = {}
): WeekCounter | null {
  if (!startDate || !endDate || endDate < startDate || laterWeekdays.length === 0) return null;
  const target = opts.target ?? 15;
  let classWeeks = 0;
  let noClassWeeks = 0;
  for (const w of scanClassWeeks(startDate, laterWeekdays, opts)) {
    if (w.dates[w.dates.length - 1] > endDate) break;
    if (w.skipped) noClassWeeks++;
    else classWeeks++;
  }
  const difference = classWeeks - target;
  const verdict =
    difference === 0
      ? `${classWeeks} class weeks`
      : difference < 0
        ? `${classWeeks} class weeks - ${-difference} short`
        : `${classWeeks} class weeks - ${difference} over`;
  return { classWeeks, noClassWeeks, difference, verdict, ok: difference === 0 };
}

/** Weeks off between semesters: saved default 1, allowed 0 to 4. */
export const WEEKS_OFF_DEFAULT = 1;
export const WEEKS_OFF_MAX = 4;
export function clampWeeksOff(value: unknown): number {
  const n = typeof value === 'string' ? parseInt(value, 10) : typeof value === 'number' ? Math.floor(value) : NaN;
  if (!Number.isFinite(n)) return WEEKS_OFF_DEFAULT;
  return Math.min(WEEKS_OFF_MAX, Math.max(0, n));
}

export interface HalfSwitchBlock {
  /** The block's date (YYYY-MM-DD). */
  block_date: string;
  /** Course code, when known. Otherwise it is read from the title. */
  course_code?: string | null;
  /** 'first_half' / 'second_half' when known. Otherwise read from the title suffix the generator writes. */
  duration_type?: string | null;
  title?: string | null;
  /** Switches are worked out per group schedule. */
  program_schedule_id?: string | null;
}

export interface HalfSwitch {
  program_schedule_id: string | null;
  first_half_course: string;
  first_half_ends: string;
  second_half_course: string;
  second_half_starts: string;
}

/** The generator writes "(Wks 1-8)" on first-half titles and "(Wks 9-15)" on second-half titles. */
function halfOfTitle(title: string | null | undefined): 'first_half' | 'second_half' | null {
  const m = /\(Wks\s+(\d+)\s*-\s*(\d+)\)\s*$/.exec(title ?? '');
  if (!m) return null;
  const from = Number(m[1]);
  const to = Number(m[2]);
  if (from === 1 && to < 15) return 'first_half';
  if (from > 1 && to === 15) return 'second_half';
  return null;
}

function courseOf(b: HalfSwitchBlock): string {
  if (b.course_code) return b.course_code;
  const t = (b.title ?? '').replace(/\s*\(Wks\s+\d+\s*-\s*\d+\)\s*$/, '').trim();
  const m = /^[A-Za-z]{2,5}\s?\d{2,4}[A-Za-z]?/.exec(t);
  return (m ? m[0] : t) || 'Course';
}

/**
 * Where the half-semester switch falls, worked out from the REAL class blocks
 * (last block of each first-half course, first block of each second-half
 * course), never from a formula, so it stays right after hand edits. Within a
 * group schedule, the i-th first-half course (by last date) is paired with the
 * i-th second-half course (by first date).
 */
export function halfSemesterSwitches(blocks: HalfSwitchBlock[]): HalfSwitch[] {
  type Acc = { last: Map<string, string>; first: Map<string, string> };
  const groups = new Map<string, Acc>();
  for (const b of blocks) {
    if (!b.block_date) continue;
    const half = b.duration_type === 'first_half' || b.duration_type === 'second_half' ? b.duration_type : halfOfTitle(b.title);
    if (!half) continue;
    const gk = b.program_schedule_id ?? '';
    const g = groups.get(gk) ?? { last: new Map(), first: new Map() };
    groups.set(gk, g);
    const code = courseOf(b);
    if (half === 'first_half') {
      const cur = g.last.get(code);
      if (!cur || b.block_date > cur) g.last.set(code, b.block_date);
    } else {
      const cur = g.first.get(code);
      if (!cur || b.block_date < cur) g.first.set(code, b.block_date);
    }
  }
  const out: HalfSwitch[] = [];
  for (const [gk, g] of groups) {
    const a = [...g.last.entries()].sort((x, y) => x[1].localeCompare(y[1]) || x[0].localeCompare(y[0]));
    const c = [...g.first.entries()].sort((x, y) => x[1].localeCompare(y[1]) || x[0].localeCompare(y[0]));
    for (let i = 0; i < Math.min(a.length, c.length); i++) {
      out.push({ program_schedule_id: gk || null, first_half_course: a[i][0], first_half_ends: a[i][1], second_half_course: c[i][0], second_half_starts: c[i][1] });
    }
  }
  return out;
}

/** Day-note text per date: "EMS 111 ends", "EMS 131 starts". Feeds the shared day-note slot. */
export function halfSwitchNotesByDate(switches: HalfSwitch[]): Map<string, string[]> {
  const m = new Map<string, string[]>();
  const add = (d: string, t: string) => {
    const l = m.get(d) ?? [];
    if (!l.includes(t)) l.push(t);
    m.set(d, l);
  };
  for (const s of switches) {
    add(s.first_half_ends, `${s.first_half_course} ends`);
    add(s.second_half_starts, `${s.second_half_course} starts`);
  }
  return m;
}
