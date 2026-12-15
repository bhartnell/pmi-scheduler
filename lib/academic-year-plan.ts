/**
 * Pure planning helpers for the academic-year routes (POST create and
 * PUT recalculate). No database calls: the routes load the rows, these
 * functions decide what a write would do, so the same rules are tested once.
 */

export interface PlannedSemester {
  number: number;
  name: string;
  start_date: string;
  end_date: string;
}

export interface ExistingOwnRow {
  id: string;
  semester_number: number | null;
  name: string;
  start_date: string;
  end_date: string;
  /** Scheduled class blocks already sitting in this semester. */
  class_day_count?: number;
}

export interface NamedRow {
  id: string;
  name: string;
  academic_year_id: string | null;
  semester_number: number | null;
}

export interface RecalcLine {
  number: number;
  name: string;
  start_date: string;
  end_date: string;
  /** null = a new row would be added; otherwise the row that would be changed. */
  existing: null | {
    id: string;
    name: string;
    start_date: string;
    end_date: string;
    class_day_count: number;
  };
  /** true when an existing row's name or dates would change. */
  changes: boolean;
}

/**
 * Names that would collide with a semester NOT in this year's own slots.
 * A row already belonging to this year + slot with the same name is the
 * one that would be refreshed, so it is not a clash.
 */
export function findNameClashes(
  planned: PlannedSemester[],
  yearId: string | null,
  namedRows: NamedRow[]
): string[] {
  const byNum = new Map(planned.map(p => [p.number, p]));
  const clashes = namedRows.filter(r => {
    const mine =
      yearId !== null &&
      r.academic_year_id === yearId &&
      r.semester_number !== null &&
      byNum.get(r.semester_number)?.name === r.name;
    return !mine;
  });
  return Array.from(new Set(clashes.map(c => c.name)));
}

export function duplicateNames(planned: PlannedSemester[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const p of planned) {
    if (seen.has(p.name)) dup.add(p.name);
    seen.add(p.name);
  }
  return Array.from(dup);
}

/** What Recalculate would do, slot by slot. Pure. */
export function buildRecalcPlan(planned: PlannedSemester[], own: ExistingOwnRow[]): RecalcLine[] {
  const byNum = new Map(own.filter(o => o.semester_number !== null).map(o => [o.semester_number as number, o]));
  return planned.map(p => {
    const e = byNum.get(p.number);
    if (!e) return { ...p, existing: null, changes: false };
    return {
      ...p,
      existing: {
        id: e.id,
        name: e.name,
        start_date: e.start_date,
        end_date: e.end_date,
        class_day_count: e.class_day_count ?? 0,
      },
      changes: e.name !== p.name || e.start_date !== p.start_date || e.end_date !== p.end_date,
    };
  });
}

/** Plain sentence naming each semester and the dates it would overwrite. */
export function describeRecalcLine(l: RecalcLine): string {
  if (!l.existing) return `${l.name} would be added (${l.start_date} to ${l.end_date}).`;
  const days =
    l.existing.class_day_count > 0
      ? ` It has ${l.existing.class_day_count} class day${l.existing.class_day_count === 1 ? '' : 's'} on the schedule.`
      : ' It has no class days on the schedule.';
  if (!l.changes) return `${l.existing.name} already has these dates (${l.start_date} to ${l.end_date}).${days}`;
  return `${l.existing.name} (${l.existing.start_date} to ${l.existing.end_date}) would become ${l.name} (${l.start_date} to ${l.end_date}).${days}`;
}

/**
 * Recalculate never re-dates a semester that has class days. Returns a plain
 * sentence naming each such semester and its count, or null when it is safe
 * (every semester that would change has no class days).
 */
export function recalcBlockedMessage(plan: RecalcLine[]): string | null {
  const blocked = plan.filter(l => l.existing && l.changes && l.existing.class_day_count > 0);
  if (blocked.length === 0) return null;
  const parts = blocked.map(
    l => `${l.existing!.name} has ${l.existing!.class_day_count} class day${l.existing!.class_day_count === 1 ? '' : 's'}`
  );
  return (
    `Nothing was changed. ${parts.join('; ')}, so its dates are not re-set from here. ` +
    'To change the dates of a semester that has class days, use Set up a semester and "Save standard dates".'
  );
}
