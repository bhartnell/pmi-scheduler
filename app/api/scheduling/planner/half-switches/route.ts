import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { halfSemesterSwitches, halfSwitchNotesByDate } from '@/lib/semester-setup-plan';

/**
 * GET ?semester_id=<uuid>  OR  ?start=YYYY-MM-DD&end=YYYY-MM-DD  (any signed-in user, read-only)
 * With start/end, every semester that overlaps the range is used, so a switch
 * whose two dates sit in different weeks still pairs up.
 * The half-semester switch dates for one semester, worked out from the REAL
 * class blocks (last block of each first-half course, first block of each
 * second-half course), so they stay right after hand edits. Nothing is written.
 * Returns { switches, notes: { 'YYYY-MM-DD': ['EMS 111 ends', ...] } } for the
 * shared day-note slot on the schedule views.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth();
    if (auth instanceof NextResponse) return auth;
    const sp = new URL(request.url).searchParams;
    const semesterId = sp.get('semester_id') ?? '';
    const start = sp.get('start') ?? '';
    const end = sp.get('end') ?? '';
    const DATE = /^\d{4}-\d{2}-\d{2}$/;
    const supabase = getSupabaseAdmin();
    let semesterIds: string[];
    if (UUID.test(semesterId)) {
      semesterIds = [semesterId];
    } else if (DATE.test(start) && DATE.test(end) && end >= start) {
      const { data: sems, error: sErr } = await supabase
        .from('pmi_semesters').select('id').lte('start_date', end).gte('end_date', start);
      if (sErr) throw sErr;
      semesterIds = (sems ?? []).map(x => x.id as string);
      if (semesterIds.length === 0) return NextResponse.json({ switches: [], notes: {} });
    } else {
      return NextResponse.json({ error: 'semester_id, or start and end, is required' }, { status: 400 });
    }
    const { data, error } = await supabase
      .from('pmi_schedule_blocks')
      .select('title, date, program_schedule_id')
      .in('semester_id', semesterIds)
      .neq('status', 'cancelled')
      .like('title', '%(Wks %')
      .not('date', 'is', null)
      .limit(5000);
    if (error) throw error;
    const switches = halfSemesterSwitches(
      (data ?? []).map(b => ({ title: b.title, block_date: b.date as string, program_schedule_id: b.program_schedule_id }))
    );
    const notes: Record<string, string[]> = {};
    for (const [d, list] of halfSwitchNotesByDate(switches)) notes[d] = list;
    return NextResponse.json({ switches, notes });
  } catch (err: unknown) {
    console.error('Half switches GET error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unknown error' }, { status: 500 });
  }
}
