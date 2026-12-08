import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { isSuperadmin, hasMinRole } from '@/lib/permissions';
import { requireAuth } from '@/lib/api-auth';
import { createDeletionRequestIfAbsent } from '@/lib/deletion-requests';
import { selectIdsToWrite } from '@/lib/cohort-test-flag';
import { logAuditEvent } from '@/lib/audit';

async function getCallerRole(email: string): Promise<string | null> {
  const supabase = getSupabaseAdmin();
  const { data } = await supabase
    .from('lab_users')
    .select('role')
    .ilike('email', email)
    .single();
  return data?.role ?? null;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth('instructor');

  if (auth instanceof NextResponse) return auth;

  const { user, session } = auth;

  const { id } = await params;

  try {
    const supabase = getSupabaseAdmin();

    const { data, error } = await supabase
      .from('cohorts')
      .select(`
        *,
        program:programs(id, name, abbreviation)
      `)
      .eq('id', id)
      .single();

    if (error) throw error;

    // ?students=1: the group's roster with each student's test flag, for the "also mark the
    // students as test?" prompt on the Cohorts page. Read-only.
    if (request.nextUrl.searchParams.get('students') === '1') {
      const { data: roster, error: rosterErr } = await supabase
        .from('students')
        .select('id, first_name, last_name, is_test')
        .eq('cohort_id', id)
        .order('last_name')
        .order('first_name');
      // A failed read must never look like an empty roster.
      if (rosterErr || !roster) {
        console.error('Error reading cohort roster:', rosterErr);
        return NextResponse.json({ success: false, error: 'Could not load the group\'s students' }, { status: 500 });
      }
      return NextResponse.json({ success: true, cohort: data, students: roster });
    }

    return NextResponse.json({ success: true, cohort: data });
  } catch (error) {
    console.error('Error fetching cohort:', error);
    return NextResponse.json({ success: false, error: 'Failed to fetch cohort' }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth('instructor');

  if (auth instanceof NextResponse) return auth;

  const { user, session } = auth;

  const { id } = await params;

  try {
    const supabase = getSupabaseAdmin();

    const body = await request.json();

    const allowedFields: Record<string, unknown> = {};
    if (body.name !== undefined) allowedFields.name = body.name;
    if (body.start_date !== undefined) allowedFields.start_date = body.start_date;
    if (body.end_date !== undefined) allowedFields.end_date = body.end_date;
    if (body.expected_end_date !== undefined) allowedFields.expected_end_date = body.expected_end_date;
    if (body.status !== undefined) allowedFields.status = body.status;
    if (body.is_active !== undefined) allowedFields.is_active = body.is_active;
    if (body.program_id !== undefined) allowedFields.program_id = body.program_id;
    if (body.description !== undefined) allowedFields.description = body.description;
    if (body.current_semester !== undefined) allowedFields.current_semester = body.current_semester;
    if (body.track_clinical_hours !== undefined) allowedFields.track_clinical_hours = body.track_clinical_hours;
    if (typeof body.is_test === 'boolean') allowedFields.is_test = body.is_test;

    if (Object.keys(allowedFields).length === 0) {
      return NextResponse.json({ error: 'No valid fields to update' }, { status: 400 });
    }

    // Optional carry-over: apply_to_students (with a boolean is_test) also sets students.is_test
    // for this group's students. Admin only, same as "Add test student". Only students whose
    // flag differs are written, and their ids are returned so the change can be undone.
    const applyToStudents = body.apply_to_students === true && typeof body.is_test === 'boolean';
    if (applyToStudents) {
      const callerRole = await getCallerRole(session.user.email);
      if (!callerRole || !hasMinRole(callerRole, 'admin')) {
        return NextResponse.json({ success: false, error: 'Marking students as test requires an admin' }, { status: 403 });
      }
    }

    const { data, error } = await supabase
      .from('cohorts')
      .update(allowedFields)
      .eq('id', id)
      .select(`
        *,
        program:programs(id, name, abbreviation)
      `)
      .single();

    if (error) throw error;

    if (applyToStudents) {
      const nextIsTest = body.is_test as boolean;
      // The group flag is already saved. From here a failure is reported as "group saved, students not changed".
      try {
        const { data: roster, error: rErr } = await supabase
          .from('students')
          .select('id, first_name, last_name, is_test')
          .eq('cohort_id', id);
        if (rErr) throw rErr;
        const ids = selectIdsToWrite(roster, nextIsTest, body.student_ids);
        if (ids.length > 0) {
          const { error: uErr } = await supabase
            .from('students')
            .update({ is_test: nextIsTest })
            .eq('cohort_id', id)
            .in('id', ids);
          if (uErr) throw uErr;
        }
        await logAuditEvent({
          user: { id: user.id, email: user.email, role: user.role },
          action: 'update',
          resourceType: 'cohort',
          resourceId: id,
          resourceDescription: `Test flag ${nextIsTest ? 'on' : 'off'} carried to ${ids.length} student(s)`,
          metadata: { is_test: nextIsTest, student_ids: ids },
        }).catch(() => {});
        return NextResponse.json({ success: true, cohort: data, students_changed: ids.length, student_ids: ids });
      } catch (studentErr) {
        console.error('Cohort saved but students not changed:', studentErr);
        return NextResponse.json({
          success: true,
          cohort: data,
          students_changed: 0,
          students_error: 'The group was saved, but its students were not changed.',
        });
      }
    }

    return NextResponse.json({ success: true, cohort: data });
  } catch (error) {
    console.error('Error updating cohort:', error);
    return NextResponse.json({ success: false, error: 'Failed to update cohort' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth('instructor');

  if (auth instanceof NextResponse) return auth;

  const { user, session } = auth;

  const callerRole = await getCallerRole(session.user.email);
  if (!callerRole || !isSuperadmin(callerRole)) {
    const { id } = await params;
    const supabase = getSupabaseAdmin();
    const { data: ch } = await supabase.from('cohorts').select('cohort_number').eq('id', id).maybeSingle();
    await createDeletionRequestIfAbsent(supabase, {
      itemType: 'cohort', itemId: id,
      itemName: ch?.cohort_number != null ? `Cohort ${ch.cohort_number}` : id, requestedBy: user.id,
    });
    return NextResponse.json({ error: 'Cohort deletion requires superadmin approval via deletion requests' }, { status: 403 });
  }

  const { id } = await params;

  try {
    const supabase = getSupabaseAdmin();

    const [{ count: students }, { count: labDays }] = await Promise.all([
      supabase.from('students').select('*', { count: 'exact', head: true }).eq('cohort_id', id),
      supabase.from('lab_days').select('*', { count: 'exact', head: true }).eq('cohort_id', id),
    ]);
    const blockers = [
      students ? `${students} student${students === 1 ? '' : 's'}` : null,
      labDays ? `${labDays} lab day${labDays === 1 ? '' : 's'}` : null,
    ].filter(Boolean);
    if (blockers.length > 0) {
      const { data: c } = await supabase.from('cohorts').select('is_test').eq('id', id).maybeSingle();
      return NextResponse.json({
        success: false,
        error: `Cannot delete this cohort: it still has ${blockers.join(' and ')}.` +
          (c?.is_test ? ' Use "Clear test data" to remove a test cohort in one step.' : ' Remove them first.'),
      }, { status: 400 });
    }

    const { error } = await supabase
      .from('cohorts')
      .delete()
      .eq('id', id);

    if (error) throw error;

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting cohort:', error);
    return NextResponse.json({ success: false, error: 'Failed to delete cohort' }, { status: 500 });
  }
}
