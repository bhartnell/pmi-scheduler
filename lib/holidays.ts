/**
 * Yearly school holidays as RULES (BUILD D, Set up a semester).
 *
 * A holiday is stored as a rule, never as a date, so it works itself out every
 * year for every semester and program: a fixed month/day (July 4), the nth
 * weekday of a month (MLK Day = 3rd Monday of January) or the last weekday of
 * a month (Memorial Day = last Monday of May), with an optional "and the next
 * day" (Thanksgiving + the Friday after).
 *
 * Pure: no DB, no clock, no React. Every date is a YYYY-MM-DD string treated as
 * UTC midnight. Self-contained on purpose (tests run under plain `node --test`).
 *
 * A HOLIDAY is not a BREAK. A break (hand-entered range) lets an empty week be
 * skipped so the 15 class weeks carry on after it. A holiday only removes the
 * class day on it; the semester end date does not move.
 */

export type HolidayRuleType = 'fixed' | 'nth_weekday' | 'last_weekday';

export interface HolidayRule {
  id: string;
  label: string;
  rule_type: HolidayRuleType;
  /** 1-12 */
  month: number;
  /** fixed: day of month (1-31) */
  day?: number | null;
  /** nth_weekday / last_weekday: 0 = Sunday ... 6 = Saturday */
  weekday?: number | null;
  /** nth_weekday: 1-5 */
  nth?: number | null;
  /** "and the next day" (Thanksgiving + the Friday after) */
  include_next_day?: boolean | null;
  is_active?: boolean | null;
}

/** A one-year change to one holiday. The rule itself is never changed. */
export interface HolidayAdjustment {
  rule_id: string;
  year: number;
  /** 'day' = the rule's own date, 'next_day' = its "and the next day" date. */
  part?: 'day' | 'next_day' | null;
  action: 'off' | 'move';
  moved_to?: string | null;
  is_active?: boolean | null;
}

export interface ResolvedHoliday {
  rule_id: string;
  label: string;
  part: 'day' | 'next_day';
  year: number;
  /** The date the rule gives before any one-year change. */
  rule_date: string;
  /** The date this holiday counts on (rule_date, or moved_to). */
  date: string;
  /** Switched off for this year: counts as no no-class day. */
  off: boolean;
  moved: boolean;
  /** Landed on a Saturday or Sunday and nobody has moved or switched it off yet. */
  needsMove: boolean;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function iso(y: number, m: number, d: number): string {
  return `${y}-${pad(m)}-${pad(d)}`;
}

function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** The date a rule gives in `year`, or null when the rule is incomplete or has no such date. */
export function ruleDateForYear(rule: HolidayRule, year: number): string | null {
  const m = rule.month;
  if (!Number.isInteger(m) || m < 1 || m > 12) return null;
  if (rule.rule_type === 'fixed') {
    const d = rule.day;
    if (!Number.isInteger(d) || (d as number) < 1 || (d as number) > daysInMonth(year, m)) return null;
    return iso(year, m, d as number);
  }
  const wd = rule.weekday;
  if (!Number.isInteger(wd) || (wd as number) < 0 || (wd as number) > 6) return null;
  if (rule.rule_type === 'nth_weekday') {
    const n = rule.nth;
    if (!Number.isInteger(n) || (n as number) < 1 || (n as number) > 5) return null;
    const first = iso(year, m, 1);
    const ahead = (((wd as number) - weekdayOf(first)) + 7) % 7;
    const day = 1 + ahead + ((n as number) - 1) * 7;
    return day <= daysInMonth(year, m) ? iso(year, m, day) : null; // no 5th such weekday this year
  }
  if (rule.rule_type === 'last_weekday') {
    const last = iso(year, m, daysInMonth(year, m));
    const back = ((weekdayOf(last) - (wd as number)) + 7) % 7;
    return shiftDate(last, -back);
  }
  return null;
}

/**
 * Every holiday (active rules only) for one calendar year, with the one-year
 * adjustments applied. A fixed-date holiday that lands on a weekend is NOT
 * moved: it stays on its real date and `needsMove` is true until an admin moves
 * or switches it off.
 */
export function resolveHolidaysForYear(
  rules: HolidayRule[],
  adjustments: HolidayAdjustment[],
  year: number
): ResolvedHoliday[] {
  const out: ResolvedHoliday[] = [];
  for (const rule of rules) {
    if (rule.is_active === false) continue;
    const base = ruleDateForYear(rule, year);
    if (!base) continue;
    const parts: Array<{ part: 'day' | 'next_day'; date: string; label: string }> = [
      { part: 'day', date: base, label: rule.label },
    ];
    if (rule.include_next_day) {
      parts.push({ part: 'next_day', date: shiftDate(base, 1), label: `Day after ${rule.label}` });
    }
    for (const p of parts) {
      const adj = adjustments.find(
        a => a.is_active !== false && a.rule_id === rule.id && a.year === year && (a.part ?? 'day') === p.part
      );
      const off = adj?.action === 'off';
      const movedTo = adj?.action === 'move' && adj.moved_to && /^\d{4}-\d{2}-\d{2}$/.test(adj.moved_to) ? adj.moved_to : null;
      const date = movedTo ?? p.date;
      const dow = weekdayOf(date);
      out.push({
        rule_id: rule.id,
        label: p.label,
        part: p.part,
        year,
        rule_date: p.date,
        date,
        off,
        moved: !!movedTo,
        needsMove: !off && !movedTo && (dow === 0 || dow === 6),
      });
    }
  }
  return out;
}

/** Every holiday whose counting date falls in [start, end] (switched-off ones included, flagged `off`), earliest first. */
export function holidaysInRange(
  rules: HolidayRule[],
  adjustments: HolidayAdjustment[],
  start: string,
  end: string
): ResolvedHoliday[] {
  if (!start || !end || end < start) return [];
  const y0 = Number(start.slice(0, 4));
  const y1 = Number(end.slice(0, 4));
  const out: ResolvedHoliday[] = [];
  // One year either side: a holiday moved across New Year's still lands in range.
  for (let y = y0 - 1; y <= y1 + 1; y++) {
    for (const h of resolveHolidaysForYear(rules, adjustments, y)) {
      if (h.date >= start && h.date <= end) out.push(h);
    }
  }
  return out.sort((a, b) => (a.date === b.date ? a.label.localeCompare(b.label) : a.date < b.date ? -1 : 1));
}

/** A no-class entry the planning helpers understand (same shape as NoClassRange). */
export interface HolidayNoClass {
  start_date: string;
  end_date: string;
  label: string;
  kind: 'holiday';
}

/** Holidays that count (not switched off) as one-day no-class entries tagged kind 'holiday'. */
export function holidayNoClassRanges(holidays: ResolvedHoliday[]): HolidayNoClass[] {
  const seen = new Set<string>();
  const out: HolidayNoClass[] = [];
  for (const h of holidays) {
    if (h.off) continue;
    const key = `${h.date}|${h.label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ start_date: h.date, end_date: h.date, label: h.label, kind: 'holiday' });
  }
  return out;
}

export interface TaggedRange {
  start_date: string;
  end_date: string;
  label?: string | null;
  kind?: 'break' | 'holiday';
}

/**
 * THE shared answer to "the no-class days for this date range": hand-entered
 * breaks (kind 'break') + holidays from the rules with one-year adjustments
 * (kind 'holiday'). The page, the class preview, the generate dry run, the lab
 * route and the timeline all take their ranges from here.
 */
export function noClassForRange(
  breaks: Array<{ start_date: string; end_date: string; label?: string | null }>,
  rules: HolidayRule[],
  adjustments: HolidayAdjustment[],
  start: string,
  end: string
): TaggedRange[] {
  const tagged: TaggedRange[] = breaks.map(b => ({ start_date: b.start_date, end_date: b.end_date, label: b.label ?? null, kind: 'break' as const }));
  return [...tagged, ...holidayNoClassRanges(holidaysInRange(rules, adjustments, start, end))];
}
