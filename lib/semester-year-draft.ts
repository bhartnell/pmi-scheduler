/**
 * Pure rules for the "Set up a year" grid that are about what a person TYPED, not about dates:
 *   - keep typed entries across a reload (draft round trip, validated on the way back in),
 *   - which semester a group with no record is going into (look-twice line),
 *   - a term's own length ("Summer 2027 is 16 class weeks").
 * No DB, no clock, no React, no storage. The grid does the sessionStorage reads and writes in
 * try/catch and passes the text in and out of these functions.
 */
import { suggestedEnd, weekCounter, type NoClassRange } from './semester-setup-plan.ts';
import { longDate, type YearTerm } from './semester-year-plan.ts';

// ---- typed entries survive a reload (item 9) ---------------------------------------------------

export interface DraftCellEdit {
  first?: string;
  last?: string;
  days?: number[];
  later?: number[];
  labs?: boolean;
}
export interface DraftNewStart {
  key: string;
  abbr: 'PM' | 'EMT' | 'AEMT';
  groupNumber: number;
  days: number[];
  first: string;
}
/** Everything a person types into the grid. Nothing computed, nothing from the database. */
export interface GridDraft {
  ticks: Record<string, boolean>;
  edits: Record<string, DraftCellEdit>;
  choice: Record<string, Record<string, string[]>>;
  entered: Record<string, { stage: string; start: string }>;
  newStarts: DraftNewStart[];
  termDates: Record<string, { start_date: string; end_date: string }>;
}
export interface StoredDraft {
  v: 1;
  savedAt: string;
  draft: GridDraft;
}

export const DRAFT_VERSION = 1;

export function emptyDraft(): GridDraft {
  return { ticks: {}, edits: {}, choice: {}, entered: {}, newStarts: [], termDates: {} };
}

/** True when the draft holds anything a person typed. */
export function draftHasContent(d: GridDraft): boolean {
  return (
    Object.keys(d.ticks).length > 0 ||
    Object.keys(d.edits).length > 0 ||
    Object.keys(d.choice).length > 0 ||
    Object.keys(d.entered).length > 0 ||
    d.newStarts.length > 0 ||
    Object.keys(d.termDates).length > 0
  );
}

export function serializeDraft(d: GridDraft, savedAt: string): string {
  const stored: StoredDraft = { v: DRAFT_VERSION, savedAt, draft: d };
  return JSON.stringify(stored);
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const isDayList = (x: unknown): x is number[] => Array.isArray(x) && x.every(n => Number.isInteger(n) && n >= 0 && n <= 6);
const isIso = (x: unknown): x is string => typeof x === 'string' && ISO.test(x);

/**
 * Read a stored draft back. Anything that does not have exactly the expected shape is dropped
 * (a bad entry is skipped, a bad whole value returns null) so a stale or damaged value can never
 * put a wrong date in a box.
 */
export function parseDraft(raw: string | null | undefined): StoredDraft | null {
  if (!raw) return null;
  let j: unknown;
  try {
    j = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(j) || j.v !== DRAFT_VERSION || typeof j.savedAt !== 'string' || !isObj(j.draft)) return null;
  const src = j.draft;
  const out = emptyDraft();

  if (isObj(src.ticks)) for (const [k, v] of Object.entries(src.ticks)) if (typeof v === 'boolean') out.ticks[k] = v;

  if (isObj(src.edits)) {
    for (const [k, v] of Object.entries(src.edits)) {
      if (!isObj(v)) continue;
      const e: DraftCellEdit = {};
      if (isIso(v.first)) e.first = v.first;
      if (isIso(v.last)) e.last = v.last;
      if (isDayList(v.days)) e.days = v.days;
      if (isDayList(v.later)) e.later = v.later;
      if (typeof v.labs === 'boolean') e.labs = v.labs;
      if (Object.keys(e).length > 0) out.edits[k] = e;
    }
  }

  if (isObj(src.choice)) {
    for (const [cell, courses] of Object.entries(src.choice)) {
      if (!isObj(courses)) continue;
      const c: Record<string, string[]> = {};
      for (const [course, ids] of Object.entries(courses)) {
        if (Array.isArray(ids) && ids.every(i => typeof i === 'string')) c[course] = ids as string[];
      }
      if (Object.keys(c).length > 0) out.choice[cell] = c;
    }
  }

  if (isObj(src.entered)) {
    for (const [k, v] of Object.entries(src.entered)) {
      if (!isObj(v)) continue;
      const stage = typeof v.stage === 'string' && /^[1-4]?$/.test(v.stage) ? v.stage : '';
      const start = v.start === '' || isIso(v.start) ? (v.start as string) : '';
      if (stage || start) out.entered[k] = { stage, start };
    }
  }

  if (Array.isArray(src.newStarts)) {
    for (const n of src.newStarts) {
      if (!isObj(n)) continue;
      if (typeof n.key !== 'string' || !/^new-(PM|EMT|AEMT)-\d+$/.test(n.key)) continue;
      if (n.abbr !== 'PM' && n.abbr !== 'EMT' && n.abbr !== 'AEMT') continue;
      if (typeof n.groupNumber !== 'number' || !Number.isInteger(n.groupNumber) || n.groupNumber < 1) continue;
      if (!isDayList(n.days)) continue;
      const first = n.first === '' || isIso(n.first) ? (n.first as string) : '';
      out.newStarts.push({ key: n.key, abbr: n.abbr, groupNumber: n.groupNumber, days: n.days, first });
    }
  }

  if (isObj(src.termDates)) {
    for (const [k, v] of Object.entries(src.termDates)) {
      if (isObj(v) && isIso(v.start_date) && isIso(v.end_date)) out.termDates[k] = { start_date: v.start_date, end_date: v.end_date };
    }
  }
  return { v: DRAFT_VERSION, savedAt: j.savedAt, draft: out };
}

/**
 * Drop what was typed for cells whose Create finished (the cell is real now). Keys look like
 * "<cohortKey>:<stage>". A new start whose first semester finished is dropped too (the real group
 * replaces it). Everything else is kept.
 */
export function dropFinishedCells(d: GridDraft, finishedKeys: readonly string[]): GridDraft {
  const done = new Set(finishedKeys);
  const without = <T>(m: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(m).filter(([k]) => !done.has(k)));
  const madeStarts = new Set(finishedKeys.filter(k => k.endsWith(':1')).map(k => k.slice(0, -2)));
  return {
    ticks: without(d.ticks),
    edits: without(d.edits),
    choice: without(d.choice),
    entered: d.entered,
    newStarts: d.newStarts.filter(n => !madeStarts.has(n.key)),
    termDates: d.termDates,
  };
}

/** The highest number used in a restored new-start key, so the grid's counter never reuses one. */
export function maxNewStartSeq(starts: readonly DraftNewStart[]): number {
  return starts.reduce((m, n) => Math.max(m, Number(n.key.split('-').pop()) || 0), 0);
}

/** "Restored what you typed at 2:41 PM." The time is shown in the viewer's own clock. */
export function restoredWords(savedAtIso: string): string {
  const d = new Date(savedAtIso);
  if (Number.isNaN(d.getTime())) return 'Restored what you typed.';
  return `Restored what you typed at ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.`;
}

// ---- which semester to enter for a group with no record (item 7) --------------------------------

export interface WhichSemesterInput {
  label: string;
  /** The semester number a person entered ('' when none). */
  enteredStage: string;
  /** The first day entered ('' when none). */
  enteredStart: string;
  /** The group's current semester number on file (cohorts.current_semester). */
  currentSemester: number | null;
  /** The latest term that already holds class days for this group, from the year route. */
  lastTermWithClassDays: { name: string; end_date: string } | null;
}

export const WHICH_SEMESTER_PROMPT =
  'No semester recorded. Which semester does this group START on the day you enter? (the one it is going into)';

/**
 * The look-twice line. A warning only: it never blocks and never changes what was entered.
 * Fires when the entered number is not above the group's current semester AND the day entered is
 * after the last term that already holds class days for the group (so the group has already run
 * semester N). The calendar term end is what the route knows; it is named as such, not as an exact
 * last class day.
 */
export function whichSemesterWarning(i: WhichSemesterInput): string | null {
  const n = parseInt(i.enteredStage, 10);
  if (!Number.isFinite(n) || n < 1 || !i.enteredStart || !i.currentSemester || !i.lastTermWithClassDays) return null;
  if (n > i.currentSemester) return null;
  if (!(i.enteredStart > i.lastTermWithClassDays.end_date)) return null;
  const t = i.lastTermWithClassDays;
  if (i.currentSemester >= 4) return null;
  return `${i.label} already ran semester ${i.currentSemester} (class days are on the calendar through ${t.name}, which ends ${longDate(t.end_date)}). Did you mean semester ${i.currentSemester + 1}?`;
}

// ---- a term's own length (small item 3) --------------------------------------------------------

const TERM_WEEKDAYS = [1, 2, 3, 4, 5];

export interface TermLengthHint {
  classWeeks: number;
  difference: number;
  suggestedLast: string | null;
  words: string;
}

/** Null when the term is exactly the target length, or its length cannot be worked out. */
export function termLengthHint(term: Pick<YearTerm, 'name' | 'start_date' | 'end_date'>, ranges: readonly NoClassRange[], target = 15): TermLengthHint | null {
  const opts = { week1Weekdays: TERM_WEEKDAYS, noClassRanges: ranges as NoClassRange[] };
  const c = weekCounter(term.start_date, term.end_date, TERM_WEEKDAYS, { ...opts, target });
  if (!c || c.difference === 0) return null;
  const last = suggestedEnd(term.start_date, TERM_WEEKDAYS, { ...opts, weekCount: target });
  const how = c.difference < 0 ? `${-c.difference} short of ${target}` : `${c.difference} over ${target}`;
  return {
    classWeeks: c.classWeeks,
    difference: c.difference,
    suggestedLast: last,
    words: `${term.name} is ${c.classWeeks} class weeks (${how}).${last ? ` Suggested last day ${longDate(last)}.` : ''}`,
  };
}

/** The line shown before the suggestion on the term AFTER a term that is not 15 weeks. */
export function termAfterLengthWords(prev: Pick<YearTerm, 'name' | 'end_date'>, hint: TermLengthHint): string {
  return `${hint.words} The suggestion below starts from its last day, ${longDate(prev.end_date)}.`;
}
