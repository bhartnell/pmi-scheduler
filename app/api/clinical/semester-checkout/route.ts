import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { requireAuth } from '@/lib/api-auth';
import { logAuditEvent } from '@/lib/audit';
import { checkWrite, openMceModules, type CheckoutField } from '@/lib/semester-checkout';

// ---------------------------------------------------------------------------
// /api/clinical/semester-checkout
//
// End-of-semester check-out. Rae's Complio + mCE master ticks are READ live from
// student_compliance_docs (this route never writes to it or to student_mce_modules).
// Ben's Platinum / Passing-all-classes / Release ticks and the per-student note live in
// semester_checkouts (RLS on, no policies: service role only, i.e. this route).
// No DELETE: nothing is ever removed here.
//
// GET  (instructor+)
//   no cohortId      -> { groups }  active, non-test paramedic groups for the picker
//   ?cohortId&semester -> rows for that group + semester
//   A failed read of ANY source returns an error naming it; it is never reported as
//   "not complete" or as an empty list.
// POST (lead_instructor+) one field for one student. The Release rule is re-checked here against
//   the live flags at the moment of the write; the page's disabled state is not the guard.
// ---------------------------------------------------------------------------

const FIELDS: CheckoutField[] = ['platinum_confirmed', 'grades_passing', 'released', 'notes'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(what: string, status = 500) {
  return NextResponse.json({ success: false, error: `Could not load ${what}`, source: what }, { status });
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth('instructor');
    if (auth instanceof NextResponse) return auth;

    const supabase = getSupabaseAdmin();
    const { searchParams } = new URL(request.url);
    const cohortId = searchParams.get('cohortId');

    // Group picker
    if (!cohortId) {
      const { data, error } = await supabase
        .from('cohorts')
        .select('id, cohort_number, current_semester, program:programs(abbreviation)')
        .eq('is_active', true)
        .eq('is_archived', false)
        .eq('is_test', false) // same filter as notTest() in lib/test-data.ts (inlined: the helper's generics overflow the type checker here)
        .order('cohort_number', { ascending: false });
      if (error) return fail('groups');
      const groups = (data || [])
        .filter(c => {
          const abbr = (c as unknown as { program: { abbreviation: string } | null }).program?.abbreviation;
          return abbr === 'PM' || abbr === 'PMD';
        })
        .map(c => ({
          id: c.id as string,
          cohort_number: c.cohort_number as number,
          current_semester: (c.current_semester as number | null) ?? null,
        }));
      return NextResponse.json({ success: true, groups });
    }

    if (!UUID_RE.test(cohortId)) {
      return NextResponse.json({ success: false, error: 'Invalid group' }, { status: 400 });
    }

    const { data: cohort, error: cohortErr } = await supabase
      .from('cohorts')
      .select('id, cohort_number, current_semester')
      .eq('id', cohortId)
      .maybeSingle();
    if (cohortErr) return fail('the group');
    if (!cohort) return NextResponse.json({ success: false, error: 'Group not found' }, { status: 404 });

    const semParam = searchParams.get('semester');
    const semester = semParam ? parseInt(semParam, 10) : (cohort.current_semester as number | null) ?? 1;
    if (!Number.isInteger(semester) || semester < 1 || semester > 12) {
      return NextResponse.json({ success: false, error: 'Invalid semester' }, { status: 400 });
    }

    const { data: students, error: stuErr } = await supabase
      .from('students')
      .select('id, first_name, last_name')
      .eq('cohort_id', cohortId)
      .eq('status', 'active')
      .eq('is_test', false)
      .order('last_name', { ascending: true })
      .order('first_name', { ascending: true });
    if (stuErr) return fail('students');
    const ids = (students || []).map(s => s.id as string);

    if (ids.length === 0) {
      return NextResponse.json({
        success: true,
        cohort: { id: cohort.id, cohort_number: cohort.cohort_number, current_semester: cohort.current_semester },
        semester,
        rows: [],
      });
    }

    const [docsRes, mceRes, coRes] = await Promise.all([
      supabase
        .from('student_compliance_docs')
        .select('student_id, complio_complete, mce_complete, complio_notes, covid_complete, covid_exemption')
        .in('student_id', ids),
      supabase.from('student_mce_modules').select('*').in('student_id', ids),
      supabase
        .from('semester_checkouts')
        .select('*')
        .eq('cohort_id', cohortId)
        .eq('semester', semester)
        .in('student_id', ids),
    ]);
    if (docsRes.error) return fail('Complio / mCE status');
    if (mceRes.error) return fail('mCE modules');
    if (coRes.error) return fail('check-out ticks');

    const docs = new Map((docsRes.data || []).map(d => [d.student_id as string, d]));
    const mce = new Map((mceRes.data || []).map(m => [m.student_id as string, m as Record<string, unknown>]));
    const co = new Map((coRes.data || []).map(c => [c.student_id as string, c]));

    const rows = (students || []).map(s => {
      const d = docs.get(s.id as string);
      const m = mce.get(s.id as string) || null;
      const c = co.get(s.id as string);
      const open = openMceModules(m, d ? { covid_complete: d.covid_complete, covid_exemption: d.covid_exemption } : null);
      return {
        student_id: s.id as string,
        first_name: s.first_name as string,
        last_name: s.last_name as string,
        complio_complete: d?.complio_complete === true,
        mce_complete: d?.mce_complete === true,
        complio_notes: (d?.complio_notes as string | null) ?? '',
        mce_notes: ((m?.mce_notes as string | null) ?? '') as string,
        open_modules: open,
        has_mce_row: !!m,
        platinum_confirmed: c?.platinum_confirmed === true,
        platinum_at: (c?.platinum_at as string | null) ?? null,
        platinum_by_name: null as string | null,
        grades_passing: c?.grades_passing === true,
        grades_at: (c?.grades_at as string | null) ?? null,
        grades_by_name: null as string | null,
        released: c?.released === true,
        released_at: (c?.released_at as string | null) ?? null,
        released_by_name: null as string | null,
        notes: (c?.notes as string | null) ?? '',
        _by: { p: c?.platinum_by as string | null, g: c?.grades_by as string | null, r: c?.released_by as string | null },
      };
    });

    // Who ticked: look names up once. A failed lookup only loses the name, never the tick.
    const byIds = [...new Set(rows.flatMap(r => [r._by.p, r._by.g, r._by.r]).filter((x): x is string => !!x))];
    const names = new Map<string, string>();
    if (byIds.length > 0) {
      const { data: users } = await supabase.from('lab_users').select('id, name').in('id', byIds);
      for (const u of users || []) names.set(u.id as string, u.name as string);
    }
    const out = rows.map(r => {
      const { _by, ...rest } = r;
      return {
        ...rest,
        platinum_by_name: _by.p ? names.get(_by.p) ?? null : null,
        grades_by_name: _by.g ? names.get(_by.g) ?? null : null,
        released_by_name: _by.r ? names.get(_by.r) ?? null : null,
      };
    });

    return NextResponse.json({
      success: true,
      cohort: { id: cohort.id, cohort_number: cohort.cohort_number, current_semester: cohort.current_semester },
      semester,
      rows: out,
    });
  } catch (error) {
    console.error('Error loading semester check-out:', error);
    return NextResponse.json({ success: false, error: 'Could not load the check-out page', source: 'page' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth('lead_instructor');
    if (auth instanceof NextResponse) return auth;
    const { user } = auth;
    const supabase = getSupabaseAdmin();

    const body = await request.json().catch(() => null);
    const { cohortId, semester, studentId, field, value } = (body || {}) as {
      cohortId?: string;
      semester?: number;
      studentId?: string;
      field?: string;
      value?: unknown;
    };

    if (
      !cohortId || !UUID_RE.test(cohortId) ||
      !studentId || !UUID_RE.test(studentId) ||
      !Number.isInteger(semester) || (semester as number) < 1 || (semester as number) > 12 ||
      !field || !FIELDS.includes(field as CheckoutField)
    ) {
      return NextResponse.json({ success: false, error: 'Group, semester, student and field are required' }, { status: 400 });
    }
    const f = field as CheckoutField;

    // The student must be an active, non-test student of this group.
    const { data: student, error: stuErr } = await supabase
      .from('students')
      .select('id')
      .eq('id', studentId)
      .eq('cohort_id', cohortId)
      .eq('status', 'active')
      .eq('is_test', false)
      .maybeSingle();
    if (stuErr) return NextResponse.json({ success: false, error: 'Could not check the student' }, { status: 500 });
    if (!student) return NextResponse.json({ success: false, error: 'Student not found in this group' }, { status: 404 });

    // Live state at the moment of the write.
    const [docRes, coRes] = await Promise.all([
      supabase.from('student_compliance_docs').select('complio_complete, mce_complete').eq('student_id', studentId).maybeSingle(),
      supabase
        .from('semester_checkouts')
        .select('*')
        .eq('student_id', studentId)
        .eq('cohort_id', cohortId)
        .eq('semester', semester as number)
        .maybeSingle(),
    ]);
    if (docRes.error || coRes.error) {
      return NextResponse.json({ success: false, error: 'Could not read the current status, nothing was saved' }, { status: 500 });
    }
    const existing = coRes.data;
    const current = {
      complio: docRes.data?.complio_complete === true,
      mce: docRes.data?.mce_complete === true,
      platinum: existing?.platinum_confirmed === true,
      grades: existing?.grades_passing === true,
      released: existing?.released === true,
    };

    const check = checkWrite(f, value, current);
    if (!check.ok) return NextResponse.json({ success: false, error: check.reason }, { status: 409 });

    const nowIso = new Date().toISOString();
    const patch: Record<string, unknown> = { updated_at: nowIso };
    if (f === 'notes') {
      patch.notes = value as string | null;
    } else if (f === 'platinum_confirmed') {
      patch.platinum_confirmed = value;
      patch.platinum_by = value ? user.id : null;
      patch.platinum_at = value ? nowIso : null;
    } else if (f === 'grades_passing') {
      patch.grades_passing = value;
      patch.grades_by = value ? user.id : null;
      patch.grades_at = value ? nowIso : null;
    } else {
      patch.released = value;
      patch.released_by = value ? user.id : null;
      patch.released_at = value ? nowIso : null;
    }

    const { data: saved, error: saveErr } = await supabase
      .from('semester_checkouts')
      .upsert(
        { student_id: studentId, cohort_id: cohortId, semester, ...patch },
        { onConflict: 'student_id,cohort_id,semester' },
      )
      .select()
      .single();
    if (saveErr) {
      console.error('semester_checkouts upsert failed:', saveErr.code, saveErr.message);
      return NextResponse.json({ success: false, error: 'Could not save, please try again' }, { status: 500 });
    }

    logAuditEvent({
      user: { id: user.id, email: user.email, role: user.role },
      action: 'update',
      resourceType: 'student',
      resourceId: studentId,
      resourceDescription: `Semester check-out: ${f} set for a student (semester ${semester})`,
      metadata: { cohortId, semester, field: f, ...(f === 'notes' ? {} : { value }) },
    }).catch(console.error);

    return NextResponse.json({ success: true, checkout: saved });
  } catch (error) {
    console.error('Error saving semester check-out:', error);
    return NextResponse.json({ success: false, error: 'Could not save, please try again' }, { status: 500 });
  }
}
