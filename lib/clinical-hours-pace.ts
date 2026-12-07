// Clinical hours pace maths (RAE 2/3). Pure functions: no I/O, no "now" read inside.
// The two dates come from cohort_key_dates (clinicals_begin / clinicals_end), set from the
// hours page. They are NEVER computed and never fall back to the program start/end:
// when either is missing there is no projection and no Behind flag.

export const MS_PER_WEEK = 7 * 24 * 60 * 60 * 1000;

/** Parse a 'YYYY-MM-DD' (or ISO) date at local noon so time zones cannot shift the day. */
export function parseDay(value: string | null | undefined): Date | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  return Number.isNaN(d.getTime()) ? null : d;
}

export interface CohortPaceInput {
  avgEarned: number;
  required: number;
  clinicalsBegin: string | null | undefined;
  hoursDue: string | null | undefined;
  now: Date;
}

export type CohortPace =
  | { kind: 'dates-not-set' }
  | { kind: 'invalid-dates' }
  | { kind: 'complete' }
  | { kind: 'not-started'; begin: Date; due: Date }
  | { kind: 'no-pace'; begin: Date; due: Date }
  | {
      kind: 'projected';
      begin: Date;
      due: Date;
      hoursPerWeek: number;
      projectedDate: Date;
      weeksLate: number; // 0 when on or before the due date
    };

export function cohortPace(i: CohortPaceInput): CohortPace {
  const begin = parseDay(i.clinicalsBegin);
  const due = parseDay(i.hoursDue);
  if (!begin || !due) return { kind: 'dates-not-set' };
  if (due.getTime() <= begin.getTime()) return { kind: 'invalid-dates' };
  if (i.avgEarned >= i.required) return { kind: 'complete' };

  const weeksElapsed = (i.now.getTime() - begin.getTime()) / MS_PER_WEEK;
  if (weeksElapsed <= 0) return { kind: 'not-started', begin, due };

  const hoursPerWeek = i.avgEarned / weeksElapsed;
  if (hoursPerWeek <= 0) return { kind: 'no-pace', begin, due };

  const weeksRemaining = (i.required - i.avgEarned) / hoursPerWeek;
  const projectedDate = new Date(i.now.getTime() + weeksRemaining * MS_PER_WEEK);
  const weeksLate =
    projectedDate.getTime() > due.getTime() ? (projectedDate.getTime() - due.getTime()) / MS_PER_WEEK : 0;
  return { kind: 'projected', begin, due, hoursPerWeek, projectedDate, weeksLate };
}

export type StudentPace = 'ahead' | 'on-track' | 'behind' | 'unknown';

/** Per-student status over the same clinicals_begin -> hours-due window. */
export function studentPace(
  earned: number,
  required: number,
  clinicalsBegin: string | null | undefined,
  hoursDue: string | null | undefined,
  now: Date
): StudentPace {
  const begin = parseDay(clinicalsBegin);
  const due = parseDay(hoursDue);
  if (!begin || !due || due.getTime() <= begin.getTime()) return 'unknown';
  if (earned >= required) return 'ahead';
  const total = (due.getTime() - begin.getTime()) / MS_PER_WEEK;
  const elapsed = Math.min(Math.max(0, (now.getTime() - begin.getTime()) / MS_PER_WEEK), total);
  const proportional = (elapsed / total) * required;
  if (proportional === 0) return 'unknown';
  const ratio = earned / proportional;
  if (ratio > 1.05) return 'ahead';
  if (ratio < 0.8) return 'behind';
  return 'on-track';
}

/**
 * State of the clinical-dates request. 'error' (failed, refused or no response) must never be shown
 * as "Clinical dates not set"; that message is only for a successful load that returned no dates.
 */
export type DatesLoadState = 'loaded' | 'error';
export function datesLoadState(res: { success?: boolean } | null | undefined): DatesLoadState {
  return res && res.success ? 'loaded' : 'error';
}
