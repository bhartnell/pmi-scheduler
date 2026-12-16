/**
 * Pure words and numbers for ONE cell of "Set up a year": the live week counter, the suggested
 * first and last day, and the gap to the semester before. No DB, no clock, no React.
 *
 * It only COMBINES rules that already exist (weekCounter, suggestedEnd, scanClassWeeks in
 * lib/semester-setup-plan.ts and nextSemesterStart in lib/semester-year-plan.ts); it holds no
 * second copy of any of them. Nothing here changes a date: every suggestion is offered, and a
 * person presses Use.
 */
import {
  mondayOfWeek,
  noClassRangeFor,
  suggestedEnd,
  weekCounter,
  weekdayOf,
  WEEKDAY_NAMES,
  type NoClassRange,
} from './semester-setup-plan.ts';
import { longDate, nextSemesterStart } from './semester-year-plan.ts';

export interface CellWeekInput {
  /** The first and last day NOW in the cell (typed, or the projection when nothing was typed). */
  first: string;
  last: string;
  /** Class weekdays (0 = Sunday). For a two-step semester these are the week-1 days. */
  days: readonly number[];
  /** Weekdays from class week 2 on (the same as `days` for every semester but a two-step one). */
  laterDays: readonly number[];
  ranges: readonly NoClassRange[];
  /** The last day of the group's previous semester (as shown now), or null for its first. */
  prevEnd: string | null;
  weeksOff: number;
  prevStage?: number;
  weekCount?: number;
}

export interface CellWeekLine {
  /** "15 class weeks", "13 class weeks (2 short of 15)", "16 class weeks (1 over)"; null when it cannot be counted. */
  countText: string | null;
  ok: boolean;
  noClassWeeksText: string | null;
  holidayText: string | null;
  /** The 15th class week's last class day on these class days, breaks skipped. */
  suggestedEnd: string | null;
  showUseEnd: boolean;
  /** Previous semester's last day + the weeks off, a break in the way moved past. */
  suggestedStart: string | null;
  showUseStart: boolean;
  gapText: string | null;
  gapAmber: boolean;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** Class days inside [first, last] that a holiday (not a break) takes. */
export function holidayDaysTaken(first: string, last: string, days: readonly number[], laterDays: readonly number[], ranges: readonly NoClassRange[]): number {
  const holidays = ranges.filter(r => r.kind === 'holiday');
  if (holidays.length === 0 || !first || !last || last < first) return 0;
  const wanted = new Set<number>([...days, ...laterDays]);
  let n = 0;
  const [y, m, d] = first.split('-').map(Number);
  const cur = new Date(Date.UTC(y, m - 1, d));
  for (let guard = 0; guard < 400; guard++) {
    const iso = cur.toISOString().slice(0, 10);
    if (iso > last) break;
    if (wanted.has(cur.getUTCDay()) && noClassRangeFor(iso, holidays as NoClassRange[])) n++;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return n;
}

/** Whole weeks between the previous semester's last week and this one's first week, minus the week it takes to move. */
export function weeksBetween(prevEnd: string, first: string): number {
  const a = Date.parse(`${mondayOfWeek(prevEnd)}T00:00:00Z`);
  const b = Date.parse(`${mondayOfWeek(first)}T00:00:00Z`);
  return Math.round((b - a) / (7 * 86400000)) - 1;
}

export function cellWeekLine(input: CellWeekInput): CellWeekLine {
  const target = input.weekCount ?? 15;
  const empty: CellWeekLine = {
    countText: null, ok: false, noClassWeeksText: null, holidayText: null,
    suggestedEnd: null, showUseEnd: false, suggestedStart: null, showUseStart: false, gapText: null, gapAmber: false,
  };
  const days = [...input.days].sort((a, b) => a - b);
  const later = input.laterDays.length > 0 ? [...input.laterDays].sort((a, b) => a - b) : days;
  if (!input.first || days.length === 0) return empty;
  const opts = { week1Weekdays: days, noClassRanges: input.ranges as NoClassRange[] };

  const out: CellWeekLine = { ...empty };
  const counter = input.last ? weekCounter(input.first, input.last, later, { ...opts, target }) : null;
  if (counter) {
    out.ok = counter.ok;
    out.countText =
      counter.difference === 0
        ? `${counter.classWeeks} class weeks`
        : counter.difference < 0
          ? `${counter.classWeeks} class weeks (${-counter.difference} short of ${target})`
          : `${counter.classWeeks} class weeks (${counter.difference} over)`;
    if (counter.noClassWeeks > 0) out.noClassWeeksText = plural(counter.noClassWeeks, 'no-class week');
    const taken = holidayDaysTaken(input.first, input.last, days, later, input.ranges);
    if (taken > 0) out.holidayText = `a holiday takes ${plural(taken, 'class day')}`;
  }

  const end = suggestedEnd(input.first, later, { ...opts, weekCount: target });
  out.suggestedEnd = end;
  out.showUseEnd = !!end && end !== input.last;

  if (input.prevEnd) {
    const start = nextSemesterStart(input.prevEnd, input.weeksOff, days, input.ranges);
    out.suggestedStart = start;
    out.showUseStart = !!start && start !== input.first;
    const gap = weeksBetween(input.prevEnd, input.first);
    const which = input.prevStage ? `semester ${input.prevStage}` : 'the semester before';
    if (gap < 0) {
      out.gapText = `Starts before ${which} ends.`;
      out.gapAmber = true;
    } else {
      out.gapText = gap === 0 ? `No week off after ${which}.` : `${plural(gap, 'week')} off after ${which}.`;
      out.gapAmber = gap !== input.weeksOff;
    }
  }
  return out;
}

/** "Mon, Apr 12, 2027" for a Use button. */
export function dateWithDayWords(date: string): string {
  return `${WEEKDAY_NAMES[weekdayOf(date)]}, ${longDate(date)}`;
}
