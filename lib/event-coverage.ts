// COVERAGE 1/4: pure helpers for event_coverage requests (no DB access here).
export const COVERAGE_SOURCE_TYPES = ['planner_block', 'lab_day'] as const;
export type CoverageSourceType = (typeof COVERAGE_SOURCE_TYPES)[number];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface CoverageRequestInput {
  source_type: CoverageSourceType;
  source_id: string;
  event_date: string;
  note: string | null;
}

export function parseCoverageRequest(body: unknown): { ok: true; value: CoverageRequestInput } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!COVERAGE_SOURCE_TYPES.includes(b.source_type as CoverageSourceType)) {
    return { ok: false, error: 'source_type must be planner_block or lab_day' };
  }
  if (typeof b.source_id !== 'string' || !UUID_RE.test(b.source_id)) {
    return { ok: false, error: 'source_id must be a uuid' };
  }
  if (typeof b.event_date !== 'string' || !DATE_RE.test(b.event_date) || Number.isNaN(Date.parse(b.event_date))) {
    return { ok: false, error: 'event_date must be YYYY-MM-DD' };
  }
  const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 500) : null;
  return { ok: true, value: { source_type: b.source_type as CoverageSourceType, source_id: b.source_id, event_date: b.event_date, note } };
}

/** Who may cancel / reassign an open request. Admins (admin+) may reassign; the asker may cancel. */
export function canCancelCoverage(requestedBy: string, userId: string, isAdmin: boolean): boolean {
  return requestedBy === userId || isAdmin;
}

export function canReassignCoverage(isAdmin: boolean): boolean {
  return isAdmin;
}
