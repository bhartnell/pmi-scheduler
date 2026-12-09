import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { requireAuth } from '@/lib/api-auth';
import { hasMinRole } from '@/lib/permissions';
import { parseCoverageRequest, canCancelCoverage, canReassignCoverage } from '@/lib/event-coverage';

// COVERAGE 1/4: store-only. No instructor swap, no calendar sync, no email (children 3/4).

// GET - list coverage requests (default: open, today and later)
export async function GET(request: NextRequest) {
  const auth = await requireAuth('volunteer_instructor');
  if (auth instanceof NextResponse) return auth;
  try {
    const status = new URL(request.url).searchParams.get('status') || 'open';
    if (!['open', 'covered', 'cancelled'].includes(status)) {
      return NextResponse.json({ success: false, error: 'invalid status' }, { status: 400 });
    }
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
    const { data, error } = await getSupabaseAdmin()
      .from('event_coverage')
      .select('*, requester:lab_users!event_coverage_requested_by_fkey(id, name, email)')
      .eq('status', status)
      .gte('event_date', today)
      .order('event_date', { ascending: true });
    if (error) throw error;
    return NextResponse.json({ success: true, requests: data || [] });
  } catch (error) {
    console.error('Error listing event coverage:', error);
    return NextResponse.json({ success: false, error: 'Failed to list coverage requests' }, { status: 500 });
  }
}

// POST - request coverage for an event the signed-in user teaches (own events only)
export async function POST(request: NextRequest) {
  const auth = await requireAuth('instructor');
  if (auth instanceof NextResponse) return auth;
  const { user } = auth;
  try {
    const parsed = parseCoverageRequest(await request.json().catch(() => null));
    if (!parsed.ok) return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
    const { source_type, source_id, event_date, note } = parsed.value;
    const supabase = getSupabaseAdmin();

    let teaches = false;
    if (source_type === 'lab_day') {
      const { data } = await supabase.from('lab_day_roles').select('id')
        .eq('lab_day_id', source_id).eq('instructor_id', user.id).limit(1);
      teaches = (data?.length ?? 0) > 0;
    } else {
      const { data } = await supabase.from('pmi_block_instructors').select('id')
        .eq('schedule_block_id', source_id).eq('instructor_id', user.id).limit(1);
      teaches = (data?.length ?? 0) > 0;
    }
    if (!teaches) {
      return NextResponse.json({ success: false, error: 'You can only request coverage for an event you teach' }, { status: 403 });
    }

    const { data: row, error } = await supabase.from('event_coverage')
      .insert({ source_type, source_id, event_date, requested_by: user.id, note })
      .select('*').single();
    if (error) {
      if (error.code === '23505') {
        return NextResponse.json({ success: false, error: 'Coverage is already requested for this event' }, { status: 409 });
      }
      throw error;
    }
    return NextResponse.json({ success: true, request: row });
  } catch (error) {
    console.error('Error creating event coverage request:', error);
    return NextResponse.json({ success: false, error: 'Failed to request coverage' }, { status: 500 });
  }
}

// PATCH - { id, action: 'cancel' } by the asker or an admin; { id, action: 'reassign', requested_by } admin only
export async function PATCH(request: NextRequest) {
  const auth = await requireAuth('instructor');
  if (auth instanceof NextResponse) return auth;
  const { user } = auth;
  try {
    const body = await request.json().catch(() => ({}));
    const { id, action } = body as { id?: string; action?: string };
    if (!id || !['cancel', 'reassign'].includes(action || '')) {
      return NextResponse.json({ success: false, error: 'id and action (cancel|reassign) required' }, { status: 400 });
    }
    const isAdmin = hasMinRole(user.role, 'admin');
    const supabase = getSupabaseAdmin();
    const { data: existing } = await supabase.from('event_coverage').select('*').eq('id', id).single();
    if (!existing) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    if (existing.status !== 'open') {
      return NextResponse.json({ success: false, error: 'Only open requests can be changed' }, { status: 409 });
    }

    const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (action === 'cancel') {
      if (!canCancelCoverage(existing.requested_by, user.id, isAdmin)) {
        return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
      }
      update.status = 'cancelled';
    } else {
      if (!canReassignCoverage(isAdmin)) return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
      const newAsker = (body as { requested_by?: string }).requested_by;
      if (!newAsker) return NextResponse.json({ success: false, error: 'requested_by required' }, { status: 400 });
      update.requested_by = newAsker;
    }
    const { data: row, error } = await supabase.from('event_coverage').update(update).eq('id', id).select('*').single();
    if (error) throw error;
    return NextResponse.json({ success: true, request: row });
  } catch (error) {
    console.error('Error updating event coverage request:', error);
    return NextResponse.json({ success: false, error: 'Failed to update coverage request' }, { status: 500 });
  }
}
