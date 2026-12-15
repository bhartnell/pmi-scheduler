import type { SupabaseClient } from '@supabase/supabase-js';
import { clampWeeksOff, WEEKS_OFF_DEFAULT } from './semester-setup-plan.ts';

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
 * program schedules that belong to each semester. Each semester gets one
 * EXACT server-side count (count: 'exact', head: true), so the API's
 * 1000-row read cap can never make a semester that has class days read as
 * having none. Returns null if any count failed, so callers never claim
 * "no class days" on a failed or untrusted read.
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
    .in('semester_id', semesterIds)
    .limit(1000);
  if (sErr) return null;
  // A capped read of the schedule list could hide schedules: refuse instead.
  if ((schedules ?? []).length >= 1000) return null;
  const idsBySemester = new Map<string, string[]>();
  for (const s of schedules ?? []) {
    const sem = s.semester_id as string;
    const list = idsBySemester.get(sem) ?? [];
    list.push(s.id as string);
    idsBySemester.set(sem, list);
  }
  for (const [sem, scheduleIds] of idsBySemester) {
    const { count, error } = await supabase
      .from('pmi_schedule_blocks')
      .select('id', { count: 'exact', head: true })
      .in('program_schedule_id', scheduleIds);
    if (error || typeof count !== 'number') return null;
    counts.set(sem, count);
  }
  return counts;
}
