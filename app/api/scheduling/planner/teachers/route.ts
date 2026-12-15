import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { TEACHER_ROLES } from '@/lib/course-template-edit';

/**
 * GET /api/scheduling/planner/teachers
 * Active people who can teach a course (same roles as the Set up a semester
 * drop-down). Read-only. Used by the Course templates editor so its
 * instructor drop-down does not list students or guests.
 */
export async function GET() {
  try {
    const auth = await requireAuth('instructor');
    if (auth instanceof NextResponse) return auth;

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('lab_users')
      .select('id, name, email, role')
      .in('role', [...TEACHER_ROLES])
      .eq('is_active', true)
      .order('name');
    if (error) throw error;
    return NextResponse.json({ success: true, users: data ?? [] });
  } catch (err) {
    console.error('Error fetching teachers list:', err);
    return NextResponse.json({ success: false, error: 'Failed to fetch teachers' }, { status: 500 });
  }
}
