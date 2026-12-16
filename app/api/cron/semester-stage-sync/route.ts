import { NextRequest, NextResponse } from 'next/server';
import { syncStages } from '@/lib/semester-stages';

// Daily: a group's semester number follows its stage rows (cohort_semester_stages).
// Writes only cohorts.current_semester, only for groups that have stage rows, only when
// the date rule's answer differs, never an archived/test group, never a move DOWN
// (those are returned as held_down for a person). Each move writes an audit row.
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && request.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const r = await syncStages({ dryRun: false, who: { label: 'semester-stage-sync job' } });
    return NextResponse.json({
      success: r.ok,
      today: r.plan.today,
      moved: r.applied.map(a => ({ group: a.label, from: a.from, to: a.to })),
      held_down: r.plan.held_down.map(a => ({ group: a.label, stored: a.from, stages_say: a.to })),
      unchanged: r.plan.unchanged,
      errors: r.errors,
    });
  } catch (error) {
    console.error('[cron/semester-stage-sync] failed:', error);
    return NextResponse.json({ success: false, error: 'sync failed' }, { status: 500 });
  }
}
