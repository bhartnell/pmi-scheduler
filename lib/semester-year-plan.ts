/**
 * Pure rules for "Set up a year": one group's WHOLE timeline, semester by semester.
 * No DB, no clock, no React. Every date comes from dates already on file (the group's
 * recorded semesters, the terms, the no-class ranges) or from one a person typed; a
 * projected date is marked as a projection and nothing is written from here.
 *
 * Rule: each next semester goes in the FIRST term that starts after the previous one
 * ends, and in no other. It starts on the first class day after `weeksOff` full weeks
 * off (breaks skipped), runs 15 class weeks, and a break that empties a whole week does
 * not count as a class week (a holiday only costs its day).
 */
import {
  firstOnOrAfter,
  scanClassWeeks,
  startAfterNoClass,
  suggestedEnd,
  suggestedStart,
  type NoClassRange,
} from './semester-setup-plan.ts';

export interface YearTerm {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
}

export interface RecordedStage {
  semester_id: string;
  stage_number: number;
  start_date: string;
  end_date: string;
  is_estimate?: boolean;
}

export type CellState = 'already' | 'will_create' | 'no_on_ground' | 'term_missing';

export interface YearCell {
  stage: number;
  start: string;
  end: string;
  classWeeks: number;
  /** The term this semester belongs in, or null when that term has not been made yet. */
  termId: string | null;
  termName: string | null;
  state: CellState;
  /** 'recorded' = a stage row exists; 'projected' = worked out from the one before it; 'entered' = typed by a person. */
  source: 'recorded' | 'projected' | 'entered';
  /** Only a projected or entered cell is an estimate. */
  isEstimate: boolean;
  winter: WinterFlag | null;
}

export interface WinterFlag {
  /** The December the semester crosses. */
  year: number;
  /** Last winter's break, moved a year forward, offered as a suggestion only. */
  suggestion: { start_date: string; end_date: string; label: string } | null;
}

function shift(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function plusYears(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y + n, m - 1, d));
  // Feb 29 in a non-leap year lands on Mar 1 in Date; pull it back to Feb 28.
  if (dt.getUTCMonth() !== m - 1) dt.setUTCDate(0);
  return dt.toISOString().slice(0, 10);
}

/** The season word a term made for these dates would carry: Spring Jan-Apr, Summer May-Aug, Fall Sep-Dec. */
export function suggestedTermName(start: string): string {
  const [y, m] = start.split('-').map(Number);
  const season = m <= 4 ? 'Spring' : m <= 8 ? 'Summer' : 'Fall';
  return `${season} ${y}`;
}

/**
 * Does a semester from `start` to `end` cross late December with no break entered for that winter?
 * A "break" is a no-class range that is not a holiday and touches Dec 20 - Jan 1. When it does, the
 * flag carries the most recent earlier winter's break, moved forward by whole years, as a suggestion.
 */
export function winterFlag(start: string, end: string, ranges: NoClassRange[] | undefined | null): WinterFlag | null {
  const startYear = Number(start.slice(0, 4));
  const endYear = Number(end.slice(0, 4));
  const breaks = (ranges ?? []).filter(r => r.kind !== 'holiday');
  for (let y = startYear; y <= endYear; y++) {
    const christmas = `${y}-12-25`;
    if (!(start <= christmas && christmas <= end)) continue;
    const winterStart = `${y}-12-20`;
    const winterEnd = `${y + 1}-01-01`;
    const covered = breaks.some(r => r.start_date <= winterEnd && r.end_date >= winterStart);
    if (covered) continue;
    // Most recent earlier winter that has an entered break.
    let best: NoClassRange | null = null;
    let bestYears = 0;
    for (const r of breaks) {
      for (let back = 1; back <= 5; back++) {
        const ws = `${y - back}-12-20`;
        const we = `${y - back + 1}-01-01`;
        if (r.start_date <= we && r.end_date >= ws) {
          if (best === null || back < bestYears) {
            best = r;
            bestYears = back;
          }
        }
      }
    }
    return {
      year: y,
      suggestion: best
        ? {
            start_date: plusYears(best.start_date, bestYears),
            end_date: plusYears(best.end_date, bestYears),
            label: best.label || 'Winter break',
          }
        : null,
    };
  }
  return null;
}

/** First term (by start date) that starts after `date`. */
export function firstTermAfter(terms: readonly YearTerm[], date: string): YearTerm | null {
  const sorted = [...terms].sort((a, b) => (a.start_date < b.start_date ? -1 : a.start_date > b.start_date ? 1 : 0));
  return sorted.find(t => t.start_date > date) ?? null;
}

function termContaining(terms: readonly YearTerm[], date: string): YearTerm | null {
  return terms.find(t => t.start_date <= date && date <= t.end_date) ?? null;
}

export interface GroupYearInput {
  cohortId: string;
  /** Weekdays the group meets (0 = Sunday). */
  weekdays: number[];
  /** The group's recorded semesters (stage rows), every term. */
  recorded: readonly RecordedStage[];
  /** Used only when the group has NO recorded semesters: the semester a person says it is in, and its first day. */
  entered?: { stage_number: number; start_date: string } | null;
  terms: readonly YearTerm[];
  ranges?: readonly NoClassRange[] | null;
  weeksOff: number;
  weekCount?: number;
  maxStage?: number;
  /** Term ids this group already has class days in. */
  termsWithClassDays: ReadonlySet<string>;
  /** Does this semester number have any on-ground class in the templates? */
  hasOnGround: (stage: number) => boolean;
}

/**
 * Every semester of one group from its first (or latest recorded) one through `maxStage`,
 * in order. Recorded semesters keep their recorded dates; later ones are projected.
 */
export function projectGroupYear(input: GroupYearInput): YearCell[] {
  const weekCount = input.weekCount ?? 15;
  const maxStage = input.maxStage ?? 4;
  const ranges = (input.ranges ?? []) as NoClassRange[];
  const weekdays = [...input.weekdays].sort((a, b) => a - b);
  const cells: YearCell[] = [];
  if (weekdays.length === 0) return cells;

  const stateFor = (stage: number, termId: string | null): CellState => {
    if (!termId) return 'term_missing';
    if (input.termsWithClassDays.has(termId)) return 'already';
    if (!input.hasOnGround(stage)) return 'no_on_ground';
    return 'will_create';
  };
  const termName = (id: string | null) => (id ? input.terms.find(t => t.id === id)?.name ?? null : null);

  const recorded = [...input.recorded].sort((a, b) => a.stage_number - b.stage_number);
  for (const s of recorded) {
    cells.push({
      stage: s.stage_number,
      start: s.start_date,
      end: s.end_date,
      classWeeks: weekCount,
      termId: s.semester_id,
      termName: termName(s.semester_id),
      state: stateFor(s.stage_number, s.semester_id),
      source: 'recorded',
      isEstimate: !!s.is_estimate,
      winter: winterFlag(s.start_date, s.end_date, ranges),
    });
  }

  let last: YearCell | null = cells[cells.length - 1] ?? null;
  if (!last && input.entered) {
    const start = firstOnOrAfter(input.entered.start_date, weekdays[0]);
    const end = suggestedEnd(start, weekdays, { noClassRanges: ranges, weekCount });
    if (end) {
      const term = termContaining(input.terms, start);
      last = {
        stage: input.entered.stage_number,
        start,
        end,
        classWeeks: weekCount,
        termId: term?.id ?? null,
        termName: term?.name ?? null,
        state: stateFor(input.entered.stage_number, term?.id ?? null),
        source: 'entered',
        isEstimate: true,
        winter: winterFlag(start, end, ranges),
      };
      cells.push(last);
    }
  }
  if (!last) return cells;

  while (last.stage < maxStage && cells.length < 12) {
    let start = suggestedStart(last.end, input.weeksOff);
    if (!start) break;
    const moved = startAfterNoClass(last.end, start, ranges);
    if (moved) start = moved.start;
    start = firstOnOrAfter(start, weekdays[0]);
    const end = suggestedEnd(start, weekdays, { noClassRanges: ranges, weekCount });
    if (!end) break;
    const term = firstTermAfter(input.terms, last.end);
    const next: YearCell = {
      stage: last.stage + 1,
      start,
      end,
      classWeeks: scanClassWeeks(start, weekdays, { noClassRanges: ranges }).filter(w => !w.skipped && w.dates[w.dates.length - 1] <= end).length,
      termId: term?.id ?? null,
      termName: term?.name ?? null,
      state: stateFor(last.stage + 1, term?.id ?? null),
      source: 'projected',
      isEstimate: true,
      winter: winterFlag(start, end, ranges),
    };
    cells.push(next);
    last = next;
  }
  return cells;
}

/** Offer for a term the timeline needs that does not exist yet. Editable; made only on a press. */
export interface MissingTermOffer {
  name: string;
  start_date: string;
  end_date: string;
  /** The groups and semesters waiting on it. */
  needed_by: Array<{ cohortId: string; stage: number }>;
}

/**
 * One offer per missing term: the earliest start and latest end of the cells that need it,
 * named for the season of the earliest start. A cell whose dates fall in the same season-year
 * shares one offer. Never changes an existing term.
 */
export function missingTermOffers(cellsByGroup: ReadonlyArray<{ cohortId: string; cells: readonly YearCell[] }>): MissingTermOffer[] {
  const byName = new Map<string, MissingTermOffer>();
  for (const g of cellsByGroup) {
    for (const c of g.cells) {
      if (c.state !== 'term_missing') continue;
      const name = suggestedTermName(c.start);
      const cur = byName.get(name);
      if (!cur) {
        byName.set(name, { name, start_date: c.start, end_date: c.end, needed_by: [{ cohortId: g.cohortId, stage: c.stage }] });
      } else {
        if (c.start < cur.start_date) cur.start_date = c.start;
        if (c.end > cur.end_date) cur.end_date = c.end;
        cur.needed_by.push({ cohortId: g.cohortId, stage: c.stage });
      }
    }
  }
  return [...byName.values()].sort((a, b) => (a.start_date < b.start_date ? -1 : 1));
}

/** Plain words for a cell state. */
export function cellStateWords(state: CellState): string {
  switch (state) {
    case 'already':
      return 'Already on the calendar';
    case 'will_create':
      return 'Will be created';
    case 'no_on_ground':
      return 'No on-ground classes';
    case 'term_missing':
      return 'Term not made yet';
  }
}
