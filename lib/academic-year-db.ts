import type { SupabaseClient } from '@supabase/supabase-js';
import { clampWeeksOff, WEEKS_OFF_DEFAULT } from '@/lib/semester-setup-plan';

export const WEEKS_OFF_SETTING_KEY = 'system.semester_setup.weeks_off_default';

/** Gap between semesters in days, from the saved weeks-off setting (default 1 week). Read-only. */
export async function readBreakDays(supabase: SupabaseClient): Promise<number> {
  const { data, error } = await supabase
    .from('system_settings')
    .select('value')
    .eq('key', WEEKS_OFF_SETTING_KEY)
    .maybeSingle();
  const weeks = error || !data ? WEEKS_OFF_DEFAULT : clampWeeksOff(data.value);
  return weeks * 7;
}

/**
 * Scheduled class blocks per semester id (read-only count), through the
 * program schedules that belong to each semester. Returns null if it could
 * not be counted, so callers never claim "no class days" on a failed read.
 */
export async function countClassBlocksBySemester(
  supabase: SupabaseClient,
  semesterIds: string[]
): Promise<Map<string, number> | null> {
  const counts = new Map<string, number>(semesterIds.map(id => [id, 0]));
  if (semesterIds.length === 0) return counts;
  const { data: schedules, error: sErr } = await supabase
    .from('pmi_program_schedules')
    .select('id, semester_id')
    .in('semester_id', semesterIds);
  if (sErr) return null;
  const semBySchedule = new Map((schedules ?? []).map(s => [s.id as string, s.semester_id as string]));
  const scheduleIds = Array.from(semBySchedule.keys());
  if (scheduleIds.length === 0) return counts;
  const { data: blocks, error: bErr } = await supabase
    .from('pmi_schedule_blocks')
    .select('program_schedule_id')
    .in('program_schedule_id', scheduleIds)
    .limit(20000);
  if (bErr) return null;
  for (const b of blocks ?? []) {
    const sem = semBySchedule.get(b.program_schedule_id as string);
    if (sem) counts.set(sem, (counts.get(sem) ?? 0) + 1);
  }
  return counts;
}
