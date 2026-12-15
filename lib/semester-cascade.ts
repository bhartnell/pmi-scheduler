/**
 * Semester-cascade calculator.
 *
 * Given the S1 start date for an academic year, compute the
 * canonical three semester windows (a year is Spring, Summer, Fall) + their break weeks. The PMI
 * Paramedic Program runs:
 *
 *   - 15-week semesters (weeks 1–15 inclusive, 105 days)
 *   - 1-week review break between consecutive semesters
 *   - Each next semester therefore starts 16 weeks after the
 *     previous one's start (S1 + 16w = S2 start, etc.)
 *
 * Date convention used here:
 *   - start_date  = the FIRST day of week 1
 *   - end_date    = the LAST day of week 15 (inclusive) =
 *                   start_date + 14*7 + 6 days = start_date + 104 days
 *
 * The calculator is pure (no DB, no time-zone trickery — all dates
 * are treated as UTC midnight YYYY-MM-DD strings) so the same code
 * powers both the live preview in the admin UI and the server-side
 * "cascade-create 3 semesters" endpoint.
 */

export interface SemesterWindow {
  number: 1 | 2 | 3;
  /** Season + year of the start date (see semesterNameForStart) */
  name: string;
  /** YYYY-MM-DD */
  start_date: string;
  /** YYYY-MM-DD (inclusive) */
  end_date: string;
}

export interface BreakWindow {
  /** "after S1" / "after S2" */
  label: string;
  /** YYYY-MM-DD — first day of the break week */
  start_date: string;
  /** YYYY-MM-DD — last day of the break week (inclusive) */
  end_date: string;
}

export interface CascadeResult {
  s1_start_date: string;
  semesters: [SemesterWindow, SemesterWindow, SemesterWindow];
  breaks: [BreakWindow, BreakWindow];
}

const SEMESTER_DAYS = 105;        // 15 weeks × 7
const SEMESTER_LAST_DAY_OFFSET = 104; // inclusive end is start + 104
const BREAK_DAYS = 7;             // 1 review-break week

/**
 * A semester is named for the season of its own start date, not for its
 * position in the year chain:
 *   Jan-Apr start -> "Spring <year>"
 *   May-Jul start -> "Summer <year>"
 *   Aug-Nov start -> "Fall <year>"
 *   Dec start     -> "Spring <next year>" (the term that runs into the new year)
 * Pure function of a YYYY-MM-DD string.
 */
export function semesterNameForStart(startDate: string): string {
  const [y, m] = startDate.split('-').map(Number);
  if (m === 12) return `Spring ${y + 1}`;
  if (m <= 4) return `Spring ${y}`;
  if (m <= 7) return `Summer ${y}`;
  return `Fall ${y}`;
}

/** Add `days` to a YYYY-MM-DD string. */
function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  // Use UTC to avoid DST drift around break boundaries.
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/** Difference (lhs - rhs) in days. */
export function daysBetween(lhs: string, rhs: string): number {
  const [ly, lm, ld] = lhs.split('-').map(Number);
  const [ry, rm, rd] = rhs.split('-').map(Number);
  const a = Date.UTC(ly, lm - 1, ld);
  const b = Date.UTC(ry, rm - 1, rd);
  return Math.round((a - b) / (1000 * 60 * 60 * 24));
}

/**
 * Compute the year's three semesters + two break gaps from an S1 start
 * date. The dates are only a starting point: they do not know about
 * no-class dates or holidays (real dates are set on Set up a semester). Names come from each semester's own start date. `year` is
 * kept for API compatibility and no longer affects names.
 */
export function cascadeFromS1Start(
  s1StartDate: string,
  _year: number,
  /** Days off between semesters. Default 7 (one week); pass 14 for two. */
  breakDays: number = BREAK_DAYS
): CascadeResult {
  const s1Start = s1StartDate;
  const nextOffset = SEMESTER_DAYS + breakDays;
  const semesters: SemesterWindow[] = [];
  const breaks: BreakWindow[] = [];

  for (let i = 0; i < 3; i++) {
    const start = addDays(s1Start, i * nextOffset);
    const end = addDays(start, SEMESTER_LAST_DAY_OFFSET);
    const num = (i + 1) as 1 | 2 | 3;
    semesters.push({
      number: num,
      name: semesterNameForStart(start),
      start_date: start,
      end_date: end,
    });

    if (i < 2) {
      // Break starts the day AFTER the semester ends.
      const breakStart = addDays(end, 1);
      const breakEnd = addDays(breakStart, breakDays - 1);
      breaks.push({
        label: `Break after S${num}`,
        start_date: breakStart,
        end_date: breakEnd,
      });
    }
  }

  return {
    s1_start_date: s1Start,
    semesters: semesters as CascadeResult['semesters'],
    breaks: breaks as CascadeResult['breaks'],
  };
}

/**
 * Given an existing semester's start_date and a NEW desired
 * start_date, compute the day delta. Used by the cascade-shift
 * endpoint to forward-propagate a date change to subsequent
 * semesters within the same academic year.
 */
export function cascadeShiftDelta(oldStart: string, newStart: string): number {
  return daysBetween(newStart, oldStart);
}

/**
 * Apply a positive/negative delta to a YYYY-MM-DD string. Re-export
 * of the internal addDays helper so callers don't reach for `Date`.
 */
export function shiftDate(dateStr: string, deltaDays: number): string {
  return addDays(dateStr, deltaDays);
}
