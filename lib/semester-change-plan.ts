// "Change a semester": the pure part. Works out, from the SAME week rules the generator uses
// (classWeekOffsets / firstOnOrAfter in lib/semester-setup-plan.ts), where every (class week, day index)
// of one group's semester lands on the NEW days, and which old weekday is which day index. The database
// function change_semester_dates (migration 20261217) takes this plan and does the matching and the write
// in one all-or-nothing step, so the preview and the write cannot disagree.

import {
  classWeekOffsets, dayMappingFromWeekdays, firstOnOrAfter, noClassRangeFor, shiftDate, weekdayOf,
  WEEKDAY_NAMES, type NoClassRange,
} from './semester-setup-plan.ts';

export interface ChangePlanInput {
  /** Weekdays (0=Sun) the group meets on in class week 1 today / after the change. */
  oldWeek1Days: number[];
  newWeek1Days: number[];
  /** From class week 2. Omit or empty = same as week 1. */
  oldLaterDays?: number[] | null;
  newLaterDays?: number[] | null;
  /** First class day of the NEW plan (any date; the first class day is found from it, as the generator does). */
  firstDay: string;
  lastDay: string;
  /** Breaks + holidays (kind 'holiday' loses only its day; a break can empty a week out of the count). */
  ranges: NoClassRange[];
  weekCount?: number;
  /** True when the new first/last differ from the term's standard dates (the own-dates row is then needed). */
  ownDates?: boolean;
  recordOnly?: boolean;
}

export interface PlanCell {
  week: number;
  day_index: number;
  date: string;
  dow: number;
  /** No-class label when the new date is a no-class day, else null. */
  hold: string | null;
}

export interface ChangePlan {
  old_week1: Record<string, number>;
  old_later: Record<string, number>;
  cells: PlanCell[];
  /** The class days the page saw saved (union of week 1 and later). The function refuses if they changed since. */
  old_class_days: number[];
  new_class_days: number[];
  first_day: string;
  last_day: string;
  own_dates: boolean;
  record_only: boolean;
}

/** weekday -> day index, for the days a group meets on (day 1 = earliest weekday of the week, Mon first). */
export function weekdayToIndex(weekdays: number[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [idx, wd] of Object.entries(dayMappingFromWeekdays(weekdays))) out[String(wd)] = Number(idx);
  return out;
}

export function buildChangePlan(input: ChangePlanInput): ChangePlan {
  const weekCount = input.weekCount ?? 15;
  const oldLater = input.oldLaterDays && input.oldLaterDays.length > 0 ? input.oldLaterDays : input.oldWeek1Days;
  const newLater = input.newLaterDays && input.newLaterDays.length > 0 ? input.newLaterDays : input.newWeek1Days;
  const plan: ChangePlan = {
    old_week1: weekdayToIndex(input.oldWeek1Days),
    old_later: weekdayToIndex(oldLater),
    cells: [],
    old_class_days: Array.from(new Set([...input.oldWeek1Days, ...oldLater])),
    new_class_days: Array.from(new Set([...input.newWeek1Days, ...newLater])),
    first_day: input.firstDay,
    last_day: input.lastDay,
    own_dates: !!input.ownDates,
    record_only: !!input.recordOnly,
  };
  if (input.recordOnly) return plan;
  const week1Map = dayMappingFromWeekdays(input.newWeek1Days);
  const laterMap = dayMappingFromWeekdays(newLater);
  const { offsets } = classWeekOffsets(input.firstDay, input.newWeek1Days, newLater, input.ranges, weekCount);
  for (let w = 1; w <= weekCount; w++) {
    if (offsets[w] === undefined) continue;
    const map = w === 1 ? week1Map : laterMap;
    for (const [idxStr, wd] of Object.entries(map)) {
      const date = shiftDate(firstOnOrAfter(input.firstDay, wd), 7 * offsets[w]);
      const hit = noClassRangeFor(date, input.ranges);
      plan.cells.push({ week: w, day_index: Number(idxStr), date, dow: wd, hold: hit ? (hit.label || 'no class') : null });
    }
  }
  return plan;
}

/** The last class day of a plan (the latest cell that is not a no-class day). */
export function lastClassDay(cells: PlanCell[]): string | null {
  const live = cells.filter(c => !c.hold).map(c => c.date).sort();
  return live.length ? live[live.length - 1] : null;
}

/** First Friday on or after a date: a record-only semester ends on the Friday of its week (Ben, 12-17). */
export function fridayOfWeek(date: string): string {
  return firstOnOrAfter(date, 5);
}

/** "Tue/Wed" for [3,2]. */
export function daysLabel(weekdays: number[]): string {
  const sorted = Array.from(new Set(weekdays)).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  return sorted.map(d => WEEKDAY_NAMES[d]).join('/');
}

export interface ChangeRow {
  table: 'pmi_schedule_blocks' | 'lab_days';
  id: string;
  label: string | null;
  week: number | null;
  old_date: string;
  new_date: string | null;
  action: 'move' | 'move_cancel' | 'move_restore' | 'archive';
  note: string | null;
}

export interface ChangeAnswer {
  ok: boolean;
  dry_run: boolean;
  batch_id: string | null;
  refusals: string[];
  changes: ChangeRow[];
  stays: Array<{ table: string; id: string; label: string | null; week: number | null; date: string | null }>;
  counts: Record<string, number>;
  days_without_a_block: number;
  old_dates: { start: string | null; end: string | null };
  new_dates: { start: string; end: string };
}

/** What the screen says under BEFORE / AFTER, counted from the function's own list. */
export function summarize(answer: ChangeAnswer) {
  const blocks = answer.changes.filter(c => c.table === 'pmi_schedule_blocks');
  const labs = answer.changes.filter(c => c.table === 'lab_days');
  return {
    classMoves: blocks.filter(c => c.action === 'move' || c.action === 'move_restore').length,
    classCancelled: blocks.filter(c => c.action === 'move_cancel').length,
    classRestored: blocks.filter(c => c.action === 'move_restore').length,
    labMoves: labs.filter(c => c.action === 'move').length,
    labArchived: labs.filter(c => c.action === 'archive').length,
    staysClass: answer.stays.filter(s => s.table === 'pmi_schedule_blocks').length,
    staysLab: answer.stays.filter(s => s.table === 'lab_days').length,
  };
}

/** The weekday of a date, named. */
export function dayName(date: string): string {
  return WEEKDAY_NAMES[weekdayOf(date)];
}
