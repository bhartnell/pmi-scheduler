// A group's semester number follows the dates (Set up a year, Phase A).
//
// The record: public.cohort_semester_stages = "group G is semester N (stage) in
// term T from A to B". The number on cohorts.current_semester is written ONLY by
// syncStages() below (daily job and the admin "Move now" press), never by the
// Set up a semester Create step.
//
// stageForDate is pure. `today` is a Pacific YYYY-MM-DD string.

import { getSupabaseAdmin } from '@/lib/supabase';
import { logAuditEvent } from '@/lib/audit';
import { todayPacific } from '@/lib/lab-day-event-replan';
import { planStageSync, type StageRow, type GroupForSync, type PlannedMove, type SyncPlan } from '@/lib/semester-stage-rules';

export { stageForDate, planStageSync, rowSemesterNumber } from '@/lib/semester-stage-rules';
export type { StageRow, GroupForSync, PlannedMove, SyncPlan, RowSemesterSource } from '@/lib/semester-stage-rules';

export async function loadSyncInputs() {
  const supabase = getSupabaseAdmin();
  const { data: stageRows, error: sErr } = await supabase
    .from('cohort_semester_stages')
    .select('id, cohort_id, semester_id, stage_number, start_date, end_date');
  if (sErr) throw sErr;
  const stagesByCohort = new Map<string, StageRow[]>();
  for (const r of (stageRows ?? []) as StageRow[]) {
    const list = stagesByCohort.get(r.cohort_id) ?? [];
    list.push(r);
    stagesByCohort.set(r.cohort_id, list);
  }
  const ids = Array.from(stagesByCohort.keys());
  if (ids.length === 0) return { groups: [] as GroupForSync[], stagesByCohort };
  const { data: cohorts, error: cErr } = await supabase
    .from('cohorts')
    .select('id, cohort_number, current_semester, is_active, is_archived, is_test, program:programs!cohorts_program_id_fkey(abbreviation)')
    .in('id', ids);
  if (cErr) throw cErr;
  const groups: GroupForSync[] = (cohorts ?? []).map(c => {
    const program = Array.isArray(c.program) ? c.program[0] : c.program;
    return {
      id: c.id as string,
      label: `${program?.abbreviation ?? ''} Group ${c.cohort_number}`.trim(),
      current_semester: (c.current_semester as number | null) ?? null,
      is_active: c.is_active as boolean | null,
      is_archived: c.is_archived as boolean | null,
      is_test: c.is_test as boolean | null,
    };
  });
  return { groups, stagesByCohort };
}

export interface SyncResult {
  ok: boolean;
  dry_run: boolean;
  plan: SyncPlan;
  applied: Array<PlannedMove & { audited: boolean }>;
  errors: string[];
}

/**
 * Runs the job. dryRun = true writes nothing. The ONLY thing written is
 * cohorts.current_semester, one row at a time, guarded by "still the number we read"
 * so a number someone changed in between is not overwritten. Each move writes an audit row.
 */
export async function syncStages(opts: {
  dryRun: boolean;
  who: { id?: string; email?: string; role?: string; label: string };
  today?: string;
}): Promise<SyncResult> {
  const today = opts.today ?? todayPacific();
  const { groups, stagesByCohort } = await loadSyncInputs();
  const plan = planStageSync(groups, stagesByCohort, today);
  const result: SyncResult = { ok: true, dry_run: opts.dryRun, plan, applied: [], errors: [] };
  if (opts.dryRun) return result;

  const supabase = getSupabaseAdmin();
  for (const m of plan.moves) {
    let q = supabase.from('cohorts').update({ current_semester: m.to }).eq('id', m.cohort_id);
    q = m.from === null ? q.is('current_semester', null) : q.eq('current_semester', m.from);
    const { data, error } = await q.select('id');
    if (error) {
      result.ok = false;
      result.errors.push(`${m.label}: ${error.message}`);
      continue;
    }
    if (!data || data.length === 0) {
      result.errors.push(`${m.label}: number changed while the job ran; left alone`);
      continue;
    }
    await logAuditEvent({
      user: { id: opts.who.id, email: opts.who.email ?? opts.who.label, role: opts.who.role },
      action: 'update',
      resourceType: 'cohort',
      resourceId: m.cohort_id,
      resourceDescription: `${m.label}: semester ${m.from ?? 'none'} -> ${m.to} by date (${opts.who.label})`,
      metadata: {
        kind: 'semester_stage_sync',
        old_semester: m.from,
        new_semester: m.to,
        stage_row_id: m.stage_id,
        stage_start: m.stage_start,
        today,
      },
    });
    result.applied.push({ ...m, audited: true });
  }
  return result;
}

