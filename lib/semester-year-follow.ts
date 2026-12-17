/**
 * Pure rules for "Set up a year": what a change in one cell or one term does to the rest.
 * No DB, no clock, no React. It only COMBINES rules that already exist
 * (nextSemesterStart in lib/semester-year-plan.ts; suggestedEnd, scanClassWeeks, weekCounter in
 * lib/semester-setup-plan.ts; weeksBetween in lib/semester-year-cell.ts) and holds no second copy.
 *
 * Nothing here writes or silently overwrites a date a person typed:
 *   - an UNTOUCHED projected cell re-works from the cell before it (and says it follows);
 *   - a TYPED cell keeps its dates and, when it no longer lines up, says so and offers Follow;
 *   - a later TERM only ever gets a suggestion; a person presses Use, then Save term dates.
 */
import { effectiveLaterDays, mondayOfWeek, startAfterNoClass, suggestedEnd, weekdayOf, type NoClassRange } from './semester-setup-plan.ts';
import { weeksBetween } from './semester-year-cell.ts';
import {
  followingSeasonName,
  longDate,
  nextSemesterStart,
  suggestedTermName,
  winterFlag,
  type MissingTermOffer,
  type WinterFlag,
  type YearCell,
  type YearTerm,
} from './semester-year-plan.ts';

/** What a person typed into one cell (a subset of the grid's CellEdit). */
export interface TypedCell {
  first?: string;
  last?: string;
  days?: readonly number[];
  later?: readonly number[];
}

export interface FollowContext {
  weekdays: readonly number[];
  ranges: readonly NoClassRange[];
  weeksOff: number;
  weekCount?: number;
  /** Semesters whose real default from-week-2 days are the first class day only (paramedic semester 3). */
  oneDayLaterStages?: readonly number[];
}

export interface EffectiveCell {
  stage: number;
  /** The first and last day NOW in the cell: typed, re-worked from the cell before, or as laid out. */
  first: string;
  last: string;
  /** A person typed a first or last day in this cell. */
  typed: boolean;
  /** Re-worked from the cell before after a change: "follows semester N". */
  follows: number | null;
  /** A typed cell that no longer lines up with the one before it. */
  doesNotFollow: { prevStage: number; weeks: number; suggestedStart: string; suggestedEnd: string | null } | null;
  /** The cell starts on or before the previous cell's last day. */
  overlapsPrevious: boolean;
  /** Worked out from the dates now in the cell, not from the first layout. */
  winter: WinterFlag | null;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}


/**
 * One group's cells, in semester order, with every untouched projected cell re-worked from the cell
 * before it. A recorded cell keeps its recorded dates; a typed cell keeps what was typed.
 */
export function followGroupCells(cells: readonly YearCell[], typed: Readonly<Record<number, TypedCell | undefined>>, ctx: FollowContext): EffectiveCell[] {
  const weekCount = ctx.weekCount ?? 15;
  const out: EffectiveCell[] = [];
  const ordered = [...cells].sort((a, b) => a.stage - b.stage);
  for (const c of ordered) {
    const t = typed[c.stage];
    const prev = out[out.length - 1] ?? null;
    const prevCell = prev ? ordered.find(x => x.stage === prev.stage) ?? null : null;
    const days = [...(t?.days ?? ctx.weekdays)].sort((a, b) => a - b);
    // The cell's own from-week-2 days: typed, else the real default (first day only for paramedic semester 3).
    const later =
      t?.later && t.later.length > 0
        ? [...t.later].sort((a, b) => a - b)
        : ctx.oneDayLaterStages?.includes(c.stage)
          ? effectiveLaterDays(days, null, true)
          : days;
    const opts = { week1Weekdays: days, noClassRanges: ctx.ranges as NoClassRange[] };

    // A recorded cell always shows and uses its recorded dates; an emptied box is "not typed" (items 8 and 12).
    const tFirst = c.source === 'recorded' ? undefined : t?.first || undefined;
    const tLast = c.source === 'recorded' ? undefined : t?.last || undefined;
    let first = tFirst ?? c.start;
    let last = tLast ?? c.end;
    let follows: number | null = null;

    if (c.source !== 'recorded') {
      // Start: a projected cell follows the cell before unless a person typed it.
      if (c.source === 'projected' && tFirst === undefined && prev) {
        const s = nextSemesterStart(prev.last, ctx.weeksOff, days, ctx.ranges);
        if (s) first = s;
      }
      // End: 15 class weeks from the first day on these class days, unless a person typed it.
      if (tLast === undefined && days.length > 0) {
        const e = suggestedEnd(first, later, { ...opts, weekCount });
        if (e) last = e;
      }
      if (c.source === 'projected' && prev && (first !== c.start || last !== c.end) && tFirst === undefined) follows = prev.stage;
    }

    const typedHere = tFirst !== undefined || tLast !== undefined;
    const overlapsPrevious = !!prev && first <= prev.last;
    let doesNotFollow: EffectiveCell['doesNotFollow'] = null;
    if (prev && typedHere && prevCell) {
      const suggested = nextSemesterStart(prev.last, ctx.weeksOff, days, ctx.ranges);
      if (suggested && suggested !== first && !overlapsPrevious) {
        doesNotFollow = {
          prevStage: prev.stage,
          weeks: Math.max(0, weeksBetween(prev.last, first)),
          suggestedStart: suggested,
          suggestedEnd: suggestedEnd(suggested, later, { ...opts, weekCount }),
        };
      } else if (suggested && overlapsPrevious) {
        doesNotFollow = { prevStage: prev.stage, weeks: 0, suggestedStart: suggested, suggestedEnd: suggestedEnd(suggested, later, { ...opts, weekCount }) };
      }
    }

    out.push({
      stage: c.stage,
      first,
      last,
      typed: typedHere,
      follows,
      doesNotFollow,
      overlapsPrevious,
      winter: winterFlag(first, last, ctx.ranges as NoClassRange[]),
    });
  }
  return out;
}

/** "starts 3 weeks after semester 3 ends" for a typed cell that does not follow. */
export function doesNotFollowWords(d: NonNullable<EffectiveCell['doesNotFollow']>): string {
  return d.weeks === 0
    ? `does not follow: starts before semester ${d.prevStage} ends`
    : `does not follow: starts ${plural(d.weeks, 'week')} after semester ${d.prevStage} ends`;
}

/** Two semesters of one group that overlap, as plain words (item 12). Empty when none. */
export function overlapWords(label: string, eff: readonly EffectiveCell[], include: (stage: number) => boolean = () => true): string[] {
  const words: string[] = [];
  for (let i = 1; i < eff.length; i++) {
    if (!eff[i].overlapsPrevious || !include(eff[i].stage)) continue;
    const a = eff[i - 1];
    const b = eff[i];
    words.push(
      `${label} semester ${b.stage} starts ${longDate(b.first)}, on or before semester ${a.stage} ends ${longDate(a.last)}. Fix one of the two dates.`
    );
  }
  return words;
}

// ---- terms -----------------------------------------------------------------------------------

/** Weekdays a term runs on for the suggestion (Monday to Friday; a term is not a group's schedule). */
const TERM_WEEKDAYS = [1, 2, 3, 4, 5];

export interface TermSuggestion {
  termId: string;
  start_date: string;
  end_date: string;
  /** "Suggested: May 17, 2027 to Aug 27, 2027 (previous term's last day + 1 week off, 15 class weeks)." */
  words: string;
  /** Why it is shown. */
  reason: 'earlier_term_changed' | 'does_not_line_up';
  /** This term already has class days, so changing its dates moves nothing that exists. */
  hasClassDays: boolean;
}

function shiftDay(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/**
 * The suggested dates for the term after one ending `prevEnd`: ONE rule for suggestions and for missing terms.
 * A suggested term never starts in the few days before a break: when a break (not a holiday) begins within
 * the first week of the start, the term starts the Monday after the break instead and `afterBreak` names it.
 */
export function termAfter(prevEnd: string, weeksOff: number, ranges: readonly NoClassRange[], weekCount = 15): { start_date: string; end_date: string; afterBreak?: string } | null {
  // A term always starts on a Monday and a holiday never moves that start (Ben: a term is the full weeks
  // involved, so Mon 2027-01-18, MLK Day, is a real start). BREAKS move it as before. The END still
  // sees every range, so a holiday costs only its day there.
  const breaks = ranges.filter(r => r.kind !== 'holiday');
  let start = nextSemesterStart(prevEnd, weeksOff, TERM_WEEKDAYS, breaks);
  if (!start) return null;
  let afterBreak: string | undefined;
  for (let guard = 0; guard < 5; guard++) {
    const cur: string = start;
    const hit = ranges.find(r => r.kind !== 'holiday' && r.start_date > cur && r.start_date <= shiftDay(cur, 6));
    if (!hit) break;
    const next = shiftDay(hit.end_date, 1);
    start = weekdayOf(next) === 1 ? next : shiftDay(mondayOfWeek(next), 7);
    const moved = startAfterNoClass(prevEnd, start, breaks as NoClassRange[]);
    if (moved) start = moved.start;
    afterBreak = hit.label || 'the break';
  }
  const end = suggestedEnd(start, TERM_WEEKDAYS, { noClassRanges: ranges as NoClassRange[], weekCount });
  if (!end) return null;
  return afterBreak ? { start_date: start, end_date: end, afterBreak } : { start_date: start, end_date: end };
}

/**
 * A suggestion under a LATER term, only when there is a real reason: (a) an earlier term was typed in this
 * session (differs from what is saved), or (b) the term OVERLAPS the one before it. A gap longer than the
 * weeks-off setting is NOT a reason (the winter gap always is). A term that has already started (its SAVED
 * first day is `today` or earlier) never gets one. Never fills a box: the grid shows it with a Use button.
 */
export function termSuggestions(
  shown: readonly YearTerm[],
  saved: readonly YearTerm[],
  ranges: readonly NoClassRange[],
  weeksOff: number,
  termsWithClassDays: ReadonlySet<string>,
  weekCount = 15,
  today?: string
): TermSuggestion[] {
  const sort = (ts: readonly YearTerm[]) => [...ts].sort((a, b) => (a.start_date < b.start_date ? -1 : a.start_date > b.start_date ? 1 : 0));
  const sorted = sort(shown);
  const savedBy = new Map(saved.map(t => [t.id, t]));
  const out: TermSuggestion[] = [];
  let changedBefore = false;
  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i];
    const s = savedBy.get(t.id);
    const thisChanged = !!s && (s.start_date !== t.start_date || s.end_date !== t.end_date);
    if (i > 0) {
      const prev = sorted[i - 1];
      const started = !!today && (s?.start_date ?? t.start_date) <= today;
      const overlaps = t.start_date <= prev.end_date;
      if (!started && (changedBefore || overlaps)) {
        const sug = termAfter(prev.end_date, weeksOff, ranges, weekCount);
        const differs = !!sug && (sug.start_date !== t.start_date || sug.end_date !== t.end_date);
        if (sug && differs) {
          const off = weeksOff === 0 ? 'no week off' : `${plural(weeksOff, 'week')} off`;
          const has = termsWithClassDays.has(t.id);
          const winter = winterFlag(sug.start_date, sug.end_date, ranges as NoClassRange[]);
          out.push({
            termId: t.id,
            start_date: sug.start_date,
            end_date: sug.end_date,
            words:
              `Suggested: ${longDate(sug.start_date)} to ${longDate(sug.end_date)} (previous term's last day + ${off}, ${weekCount} class weeks${sug.afterBreak ? `, after ${sug.afterBreak}` : ''}).` +
              (winter ? ` No winter break is saved for December ${winter.year}, so this suggestion ignores it.` : '') +
              (has ? ' This term already has class days; changing its dates does not move them.' : ''),
            reason: changedBefore ? 'earlier_term_changed' : 'does_not_line_up',
            hasClassDays: has,
          });
        }
      }
    }
    if (thisChanged) changedBefore = true;
  }
  return out;
}

/**
 * EVERY missing term the laid-out timelines need, in order, each with the term suggestion (previous
 * term's last day + weeks off, 15 class weeks, after any saved break), not the dates of the first cell
 * that needs it. Each is still made by its own press. `neededUntil` is the latest last day of any cell
 * whose term does not exist yet.
 */
export function missingTermChain(
  existing: readonly YearTerm[],
  neededUntil: string | null,
  neededCells: ReadonlyArray<{ cohortId: string; stage: number; start: string }>,
  ranges: readonly NoClassRange[],
  weeksOff: number,
  weekCount = 15
): MissingTermOffer[] {
  if (!neededUntil || existing.length === 0) return [];
  const names = new Set(existing.map(t => t.name));
  let prevEnd = existing.reduce((m, t) => (t.end_date > m ? t.end_date : m), existing[0].end_date);
  let prevName = [...existing].sort((a, b) => (a.end_date < b.end_date ? -1 : 1))[existing.length - 1].name;
  const offers: MissingTermOffer[] = [];
  for (let i = 0; i < 6; i++) {
    const t = termAfter(prevEnd, weeksOff, ranges, weekCount);
    if (!t) break;
    let name = suggestedTermName(t.start_date);
    for (let k = 0; k < 6 && names.has(name); k++) name = followingSeasonName(name);
    if (names.has(name)) name = followingSeasonName(prevName);
    names.add(name);
    offers.push({ name, start_date: t.start_date, end_date: t.end_date, needed_by: [] });
    prevEnd = t.end_date;
    prevName = name;
    if (t.end_date >= neededUntil) break;
  }
  for (const c of neededCells) {
    const hit = offers.find(o => c.start <= o.end_date) ?? offers[offers.length - 1];
    if (hit) hit.needed_by.push({ cohortId: c.cohortId, stage: c.stage });
  }
  return offers;
}

/** A group is on its own dates when a recorded semester of it sits outside its term (Group 15). */
export function groupOnOwnDates(recorded: ReadonlyArray<{ semester_id: string; start_date: string; end_date: string }>, terms: readonly YearTerm[]): boolean {
  return recorded.some(r => {
    const t = terms.find(x => x.id === r.semester_id);
    return !!t && (r.start_date < t.start_date || r.end_date > t.end_date);
  });
}
