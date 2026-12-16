// Pure rules for "a group's semester number follows the dates" (no imports, so tests run on plain node).
// The database side (daily job, Move now) is lib/semester-stages.ts.
// `today` is a Pacific YYYY-MM-DD string.

export interface StageRow {
  id: string;
  cohort_id: string;
  semester_id: string;
  stage_number: number;
  start_date: string;
  end_date: string;
}

/**
 * The stage a group is in on `today`: the latest stage whose start has arrived.
 * Between stages it stays on the one just finished. If NO stage has started yet
 * (or the group has none) the answer is null ("no answer"): callers leave the
 * stored number alone.
 */
export function stageForDate<T extends { start_date: string; stage_number: number }>(
  stages: readonly T[] | null | undefined,
  today: string
): T | null {
  let best: T | null = null;
  for (const s of stages ?? []) {
    if (!s.start_date || s.start_date > today) continue;
    if (
      best === null ||
      s.start_date > best.start_date ||
      (s.start_date === best.start_date && s.stage_number > best.stage_number)
    ) {
      best = s;
    }
  }
  return best;
}

export type MoveKind = 'up' | 'down' | 'same' | 'none';

export interface GroupForSync {
  id: string;
  label: string;
  current_semester: number | null;
  is_active: boolean | null;
  is_archived: boolean | null;
  is_test: boolean | null;
}

export interface PlannedMove {
  cohort_id: string;
  label: string;
  from: number | null;
  to: number;
  kind: Exclude<MoveKind, 'none' | 'same'>;
  stage_id: string;
  stage_start: string;
}

export interface SyncPlan {
  today: string;
  moves: PlannedMove[];
  /** Groups whose stored number is AHEAD of what their stage rows say. Never applied by the job. */
  held_down: PlannedMove[];
  unchanged: number;
  skipped_no_stage: number;
  skipped_archived_or_test: number;
}

/**
 * Pure: what the job would do. Writes nothing.
 * - Only groups that have stage rows are considered.
 * - Never an archived, inactive or test group.
 * - Only when the answer differs from the stored number.
 * - A move DOWN is reported in held_down and never applied by the job (it is a
 *   judgment call: the stored number is ahead of the stage rows).
 */
export function planStageSync(
  groups: readonly GroupForSync[],
  stagesByCohort: ReadonlyMap<string, readonly StageRow[]>,
  today: string
): SyncPlan {
  const plan: SyncPlan = { today, moves: [], held_down: [], unchanged: 0, skipped_no_stage: 0, skipped_archived_or_test: 0 };
  for (const g of groups) {
    if (g.is_archived || g.is_test || g.is_active === false) {
      plan.skipped_archived_or_test++;
      continue;
    }
    const stages = stagesByCohort.get(g.id);
    if (!stages || stages.length === 0) {
      plan.skipped_no_stage++;
      continue;
    }
    const answer = stageForDate(stages, today);
    if (!answer) {
      plan.skipped_no_stage++; // no stage has started yet: leave the number alone
      continue;
    }
    if (g.current_semester === answer.stage_number) {
      plan.unchanged++;
      continue;
    }
    const move: PlannedMove = {
      cohort_id: g.id,
      label: g.label,
      from: g.current_semester,
      to: answer.stage_number,
      kind: g.current_semester !== null && answer.stage_number < g.current_semester ? 'down' : 'up',
      stage_id: answer.id,
      stage_start: answer.start_date,
    };
    if (move.kind === 'down') plan.held_down.push(move);
    else plan.moves.push(move);
  }
  return plan;
}


export type RowSemesterSource = 'recorded' | 'projected' | 'from_current' | 'not_recorded' | 'manual';
// 'manual' = a person picked the number by hand on the row: it keeps its own value and shows no note.

/**
 * The semester number a Set up row shows for one group in one term. Pure.
 * - A stage row for this group and this term wins ('recorded').
 * - A group that already has class days here but no stage row has no recorded number
 *   (older terms): null, 'not_recorded'. Nothing that depends on the number is offered.
 * - Otherwise, if the group has stage rows: one more than the highest semester that ended
 *   before this term started ('projected'); null when that passes `maxStage`.
 * - Otherwise (no stage rows at all) the old guess, current + 1, flagged 'from_current'.
 */
export function rowSemesterNumber(args: {
  stages: ReadonlyArray<{ semester_id: string; stage_number: number; end_date: string }>;
  termId: string;
  termStart: string;
  scheduledHere: boolean;
  currentSemester: number | null | undefined;
  maxStage?: number;
}): { number: number | null; source: RowSemesterSource } {
  const max = args.maxStage ?? 4;
  const here = args.stages.find(s => s.semester_id === args.termId);
  if (here) return { number: here.stage_number, source: 'recorded' };
  if (args.scheduledHere) return { number: null, source: 'not_recorded' };
  if (args.stages.length > 0) {
    const before = args.stages.filter(s => s.end_date < args.termStart).map(s => s.stage_number);
    const next = before.length > 0 ? Math.max(...before) + 1 : null;
    return next !== null && next <= max ? { number: next, source: 'projected' } : { number: null, source: 'not_recorded' };
  }
  const cur = Number.isFinite(args.currentSemester as number) ? (args.currentSemester as number) : 0;
  const next = Math.max(0, cur) + 1;
  return next >= 1 && next <= max ? { number: next, source: 'from_current' } : { number: null, source: 'not_recorded' };
}
