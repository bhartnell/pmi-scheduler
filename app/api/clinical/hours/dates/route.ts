import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { requireAuth } from '@/lib/api-auth';
import { logAuditEvent } from '@/lib/audit';

// Per-cohort clinical window for the hours tracker: "Clinicals begin" and "Hours due".
// Stored in cohort_key_dates.clinicals_begin / clinicals_end (one row per cohort, unique on cohort_id).
// Nothing computes or defaults these; they are only ever set from the hours page.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth('lead_instructor');
    if (auth instanceof NextResponse) return auth;

    const cohortId = new URL(request.url).searchParams.get('cohortId');
    if (!cohortId) {
      return NextResponse.json({ success: false, error: 'Cohort ID required' }, { status: 400 });
    }

    const { data, error } = await getSupabaseAdmin()
      .from('cohort_key_dates')
      .select('clinicals_begin, clinicals_end')
      .eq('cohort_id', cohortId)
      .maybeSingle();
    if (error) throw error;

    return NextResponse.json({
      success: true,
      clinicals_begin: data?.clinicals_begin ?? null,
      clinicals_end: data?.clinicals_end ?? null,
    });
  } catch (error) {
    console.error('Error fetching clinical dates:', error);
    return NextResponse.json({ success: false, error: 'Failed to fetch clinical dates' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth('lead_instructor');
    if (auth instanceof NextResponse) return auth;
    const { user } = auth;

    const body = await request.json();
    const cohortId: string | undefined = body.cohort_id;
    const begin: string | null = body.clinicals_begin ?? null;
    const end: string | null = body.clinicals_end ?? null;

    if (!cohortId) {
      return NextResponse.json({ success: false, error: 'Cohort ID required' }, { status: 400 });
    }
    for (const v of [begin, end]) {
      if (v !== null && !DATE_RE.test(v)) {
        return NextResponse.json({ success: false, error: 'Dates must be YYYY-MM-DD' }, { status: 400 });
      }
    }
    if (begin && end && end <= begin) {
      return NextResponse.json({ success: false, error: 'Hours due must be after clinicals begin' }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const { data: existing, error: readErr } = await supabase
      .from('cohort_key_dates')
      .select('id, clinicals_begin, clinicals_end')
      .eq('cohort_id', cohortId)
      .maybeSingle();
    if (readErr) throw readErr;

    const now = new Date().toISOString();
    const result = existing
      ? await supabase
          .from('cohort_key_dates')
          .update({ clinicals_begin: begin, clinicals_end: end, updated_at: now })
          .eq('id', existing.id)
          .select('clinicals_begin, clinicals_end')
          .single()
      : await supabase
          .from('cohort_key_dates')
          .insert({ cohort_id: cohortId, clinicals_begin: begin, clinicals_end: end })
          .select('clinicals_begin, clinicals_end')
          .single();
    if (result.error) throw result.error;

    logAuditEvent({
      user: { id: user.id, email: user.email, role: user.role },
      action: 'clinical_hours_updated',
      resourceType: 'clinical_hours',
      resourceId: cohortId,
      resourceDescription: `Set clinical hours window (cohort_key_dates) for cohort ${cohortId}`,
      metadata: {
        cohortId,
        before: existing ? { clinicals_begin: existing.clinicals_begin, clinicals_end: existing.clinicals_end } : null,
        after: { clinicals_begin: begin, clinicals_end: end },
      },
    }).catch(console.error);

    return NextResponse.json({ success: true, ...result.data });
  } catch (error) {
    console.error('Error saving clinical dates:', error);
    return NextResponse.json({ success: false, error: 'Failed to save clinical dates' }, { status: 500 });
  }
}
