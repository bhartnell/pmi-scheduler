import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { hasMinRole } from '@/lib/permissions';
import { syncStages } from '@/lib/semester-stages';
import { logAuditEvent } from '@/lib/audit';

/**
 * Stage rows (public.cohort_semester_stages): "group G is semester N in term T from A to B".
 * Server-only table (RLS on, no policies): every read and write goes through here.
 *
 * GET   ?cohort_id=...      that group's stage rows
 *       ?preview=1          what "Move now" would do (writes nothing)
 * POST  { action: 'move_now' }   runs the same function as the daily job (admin press)
 * POST  { cohort_id, semester_id, stage_number, start_date, end_date, ... }
 *       records one stage row. Idempotent: the same group+term+number updates its dates;
 *       a row that disagrees (another number in that term, or that number in another term)
 *       is refused with 409. Never changes cohorts.current_semester and never changes a term.
 */
export async function GET(request: NextRequest) {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  if (!hasMinRole(auth.user.role, 'admin')) return NextResponse.json({ error: 'Access denied' }, { status: 403 });
  try {
    const params = new URL(request.url).searchParams;
    if (params.get('preview')) {
      const r = await syncStages({ dryRun: true, who: { label: 'preview' } });
      return NextResponse.json({ success: true, plan: r.plan });
    }
    const supabase = getSupabaseAdmin();
    let q = supabase
      .from('cohort_semester_stages')
      .select('id, cohort_id, semester_id, stage_number, start_date, end_date, class_weeks, has_class_days, is_estimate, source')
      .order('start_date', { ascending: true });
    const cohortId = params.get('cohort_id');
    if (cohortId) q = q.eq('cohort_id', cohortId);
    const { data, error } = await q;
    if (error) throw error;
    return NextResponse.json({ success: true, stages: data ?? [] });
  } catch (e) {
    console.error('[semester-stages GET]', e);
    return NextResponse.json({ error: 'Could not read stage rows' }, { status: 500 });
  }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function POST(request: NextRequest) {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  if (!hasMinRole(auth.user.role, 'admin')) return NextResponse.json({ error: 'Access denied' }, { status: 403 });
  try {
    const body = await request.json();
    if (body?.action === 'move_now') {
      const r = await syncStages({
        dryRun: false,
        who: { id: auth.user.id, email: auth.user.email, role: auth.user.role, label: `Move now by ${auth.user.email}` },
      });
      return NextResponse.json({
        success: r.ok,
        today: r.plan.today,
        moved: r.applied.map(a => ({ group: a.label, from: a.from, to: a.to })),
        held_down: r.plan.held_down.map(a => ({ group: a.label, stored: a.from, stages_say: a.to })),
        unchanged: r.plan.unchanged,
        errors: r.errors,
      });
    }

    const { cohort_id, semester_id, stage_number, start_date, end_date } = body ?? {};
    const stage = Number(stage_number);
    if (!cohort_id || !semester_id || !Number.isInteger(stage) || stage < 1) {
      return NextResponse.json({ error: 'cohort_id, semester_id and a stage_number of 1 or more are required' }, { status: 400 });
    }
    if (!DATE.test(String(start_date)) || !DATE.test(String(end_date)) || end_date < start_date) {
      return NextResponse.json({ error: 'start_date and end_date must be dates, end not before start' }, { status: 400 });
    }
    const supabase = getSupabaseAdmin();
    const { data: existing, error: eErr } = await supabase
      .from('cohort_semester_stages')
      .select('id, semester_id, stage_number')
      .eq('cohort_id', cohort_id)
      .or(`semester_id.eq.${semester_id},stage_number.eq.${stage}`);
    if (eErr) throw eErr;
    const clash = (existing ?? []).find(r => !(r.semester_id === semester_id && r.stage_number === stage));
    if (clash) {
      return NextResponse.json(
        { error: `This group already has a different record (semester ${clash.stage_number}) for that term or number. Nothing was changed.` },
        { status: 409 }
      );
    }
    const fields = {
      start_date,
      end_date,
      class_weeks: Number.isInteger(body.class_weeks) ? body.class_weeks : null,
      has_class_days: body.has_class_days !== false,
      is_estimate: body.is_estimate === true,
      source: typeof body.source === 'string' ? body.source.slice(0, 120) : 'semester-setup',
      updated_at: new Date().toISOString(),
    };
    const same = (existing ?? [])[0];
    const { data, error } = same
      ? await supabase.from('cohort_semester_stages').update(fields).eq('id', same.id).select('id').single()
      : await supabase
          .from('cohort_semester_stages')
          .insert({ cohort_id, semester_id, stage_number: stage, created_by: auth.user.email, ...fields })
          .select('id')
          .single();
    if (error) throw error;
    await logAuditEvent({
      user: { id: auth.user.id, email: auth.user.email, role: auth.user.role },
      action: same ? 'update' : 'create',
      resourceType: 'cohort',
      resourceId: cohort_id,
      resourceDescription: `semester ${stage} record ${start_date} to ${end_date}`,
      metadata: { kind: 'semester_stage_record', stage_row_id: data?.id, semester_id },
    });
    return NextResponse.json({ success: true, id: data?.id, updated: !!same });
  } catch (e) {
    console.error('[semester-stages POST]', e);
    return NextResponse.json({ error: 'Could not save the stage record' }, { status: 500 });
  }
}
