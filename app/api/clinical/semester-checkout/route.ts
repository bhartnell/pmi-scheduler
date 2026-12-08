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
// Ben's sim-requirements (platinum_confirmed) / Release ticks and the per-student note live in
// semester_checkouts; one Pass tick per picked course lives in semester_checkout_courses; the picked
// course list per group + semester lives in semester_checkout_settings (all RLS on, no policies:
// service role only, i.e. this route). semester_checkouts.grades_* are no longer read or written.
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

const FIELDS: CheckoutField[] = ['paperwork_confirmed', 'platinum_confirmed', 'course', 'released', 'notes'];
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
        picked_courses: [] as string[],
        available_courses: [] as { course_code: string; course_name: string }[],
        rows: [],
      });
    }

    const [docsRes, mceRes, coRes, setRes, crsRes, tplRes] = await Promise.all([
      supabase
        .from('student_compliance_docs')
        .select('student_id, complio_complete, mce_complete, complio_notes')
        .in('student_id', ids),
      supabase.from('student_mce_modules').select('*').in('student_id', ids),
      supabase
        .from('semester_checkouts')
        .select('*')
        .eq('cohort_id', cohortId)
        .eq('semester', semester)
        .in('student_id', ids),
      supabase
        .from('semester_checkout_settings')
        .select('course_codes')
        .eq('cohort_id', cohortId)
        .eq('semester', semester)
        .maybeSingle(),
      supabase
        .from('semester_checkout_courses')
        .select('student_id, course_code, passed, marked_by, marked_at')
        .eq('cohort_id', cohortId)
        .eq('semester', semester)
        .in('student_id', ids),
      supabase
        .from('pmi_course_templates')
        .select('course_code, course_name, sort_order')
        .eq('program_type', 'paramedic')
        .eq('semester_number', semester)
        .neq('block_type', 'lab')
        .order('sort_order', { ascending: true })
        .order('course_code', { ascending: true }),
    ]);
    if (docsRes.error) return fail('Complio / mCE status');
    if (mceRes.error) return fail('mCE modules');
    if (coRes.error) return fail('check-out ticks');
    if (setRes.error) return fail('the picked courses');
    if (crsRes.error) return fail('course ticks');
    if (tplRes.error) return fail('the course list');

    const pickedCourses = ((setRes.data?.course_codes as string[] | null) ?? []).filter(c => typeof c === 'string');
    const availableCourses: { course_code: string; course_name: string }[] = [];
    for (const t of tplRes.data || []) {
      if (!availableCourses.some(a => a.course_code === t.course_code)) {
        availableCourses.push({ course_code: t.course_code as string, course_name: t.course_name as string });
      }
    }
    const courseRows = new Map<string, { passed: boolean; marked_by: string | null; marked_at: string | null }>();
    for (const r of crsRes.data || []) {
      courseRows.set(`${r.student_id}|${r.course_code}`, {
        passed: r.passed === true,
        marked_by: (r.marked_by as string | null) ?? null,
        marked_at: (r.marked_at as string | null) ?? null,
      });
    }

    const docs = new Map((docsRes.data || []).map(d => [d.student_id as string, d]));
    const mce = new Map((mceRes.data || []).map(m => [m.student_id as string, m as Record<string, unknown>]));
    const co = new Map((coRes.data || []).map(c => [c.student_id as string, c]));

    const rows = (students || []).map(s => {
      const d = docs.get(s.id as string);
      const m = mce.get(s.id as string) || null;
      const c = co.get(s.id as string);
      const open = openMceModules(m);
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
        paperwork_confirmed: c?.paperwork_confirmed === true,
        paperwork_at: (c?.paperwork_at as string | null) ?? null,
        paperwork_by_name: null as string | null,
        platinum_confirmed: c?.platinum_confirmed === true,
        platinum_at: (c?.platinum_at as string | null) ?? null,
        platinum_by_name: null as string | null,
        // Only picked courses are returned; rows for a removed course stay in the table and are ignored.
        courses_passed: pickedCourses.filter(code => courseRows.get(`${s.id}|${code}`)?.passed === true),
        released: c?.released === true,
        released_at: (c?.released_at as string | null) ?? null,
        released_by_name: null as string | null,
        notes: (c?.notes as string | null) ?? '',
        _by: { p: c?.platinum_by as string | null, r: c?.released_by as string | null, w: c?.paperwork_by as string | null },
      };
    });

    // Who ticked: look names up once. A failed lookup only loses the name, never the tick.
    const byIds = [...new Set(rows.flatMap(r => [r._by.p, r._by.r, r._by.w]).filter((x): x is string => !!x))];
    const names = new Map<string, string>();
    if (byIds.length > 0) {
      const { data: users } = await supabase.from('lab_users').select('id, name').in('id', byIds);
      for (const u of users || []) names.set(u.id as string, u.name as string);
    }
    const out = rows.map(r => {
      const { _by, ...rest } = r;
      return {
        ...rest,
        paperwork_by_name: _by.w ? names.get(_by.w) ?? null : null,
        platinum_by_name: _by.p ? names.get(_by.p) ?? null : null,
        released_by_name: _by.r ? names.get(_by.r) ?? null : null,
      };
    });

    return NextResponse.json({
      success: true,
      cohort: { id: cohort.id, cohort_number: cohort.cohort_number, current_semester: cohort.current_semester },
      semester,
      picked_courses: pickedCourses,
      available_courses: availableCourses,
      rows: out,
    });
  } catch (error) {
    console.error('Error loading semester check-out:', error);
    return NextResponse.json({ success: false, error: 'Could not load the check-out page', source: 'page' }, { status: 500 });
  }
}

async function pickedFor(supabase: ReturnType<typeof getSupabaseAdmin>, cohortId: string, semester: number) {
  const { data, error } = await supabase
    .from('semester_checkout_settings')
    .select('course_codes')
    .eq('cohort_id', cohortId)
    .eq('semester', semester)
    .maybeSingle();
  if (error) return { error: true as const, codes: [] as string[] };
  return { error: false as const, codes: ((data?.course_codes as string[] | null) ?? []).filter(c => typeof c === 'string') };
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth('lead_instructor');
    if (auth instanceof NextResponse) return auth;
    const { user } = auth;
    const supabase = getSupabaseAdmin();

    const body = await request.json().catch(() => null);
    const { cohortId, semester, studentId, field, value, courseCode } = (body || {}) as {
      cohortId?: string;
      semester?: number;
      studentId?: string;
      field?: string;
      value?: unknown;
      courseCode?: string;
    };

    if (!cohortId || !UUID_RE.test(cohortId) || !Number.isInteger(semester) || (semester as number) < 1 || (semester as number) > 12) {
      return NextResponse.json({ success: false, error: 'Group and semester are required' }, { status: 400 });
    }
    const sem = semester as number;
    const nowIso = new Date().toISOString();

    // Pick the courses for this group + semester (one row per group + semester; upsert, no delete).
    if (field === 'courses') {
      if (!Array.isArray(value) || value.some(v => typeof v !== 'string') || value.length > 20) {
        return NextResponse.json({ success: false, error: 'Courses must be a list of course codes' }, { status: 400 });
      }
      const codes = [...new Set(value as string[])];
      const { data: tpl, error: tplErr } = await supabase
        .from('pmi_course_templates')
        .select('course_code')
        .eq('program_type', 'paramedic')
        .eq('semester_number', sem)
        .neq('block_type', 'lab');
      if (tplErr) return NextResponse.json({ success: false, error: 'Could not read the course list, nothing was saved' }, { status: 500 });
      const valid = new Set((tpl || []).map(t => t.course_code as string));
      const bad = codes.filter(c => !valid.has(c));
      if (bad.length > 0) {
        return NextResponse.json({ success: false, error: `Not a course for this semester: ${bad.join(', ')}` }, { status: 400 });
      }
      const { error: setErr } = await supabase
        .from('semester_checkout_settings')
        .upsert(
          { cohort_id: cohortId, semester: sem, course_codes: codes, updated_by: user.id, updated_at: nowIso },
          { onConflict: 'cohort_id,semester' },
        );
      if (setErr) {
        console.error('semester_checkout_settings upsert failed:', setErr.code, setErr.message);
        return NextResponse.json({ success: false, error: 'Could not save, please try again' }, { status: 500 });
      }
      logAuditEvent({
        user: { id: user.id, email: user.email, role: user.role },
        action: 'update',
        resourceType: 'cohort',
        resourceId: cohortId,
        resourceDescription: `Semester check-out: courses picked for semester ${sem}`,
        metadata: { cohortId, semester: sem, courses: codes },
      }).catch(console.error);
      return NextResponse.json({ success: true, picked_courses: codes });
    }

    if (
      !studentId || !UUID_RE.test(studentId) ||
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
    const [docRes, coRes, picked, crsRes] = await Promise.all([
      supabase.from('student_compliance_docs').select('complio_complete, mce_complete').eq('student_id', studentId).maybeSingle(),
      supabase
        .from('semester_checkouts')
        .select('paperwork_confirmed, platinum_confirmed, released')
        .eq('student_id', studentId)
        .eq('cohort_id', cohortId)
        .eq('semester', sem)
        .maybeSingle(),
      pickedFor(supabase, cohortId, sem),
      supabase
        .from('semester_checkout_courses')
        .select('course_code, passed')
        .eq('student_id', studentId)
        .eq('cohort_id', cohortId)
        .eq('semester', sem),
    ]);
    if (docRes.error || coRes.error || picked.error || crsRes.error) {
      return NextResponse.json({ success: false, error: 'Could not read the current status, nothing was saved' }, { status: 500 });
    }
    const existing = coRes.data;
    const current = {
      complio: docRes.data?.complio_complete === true,
      mce: docRes.data?.mce_complete === true,
      paperwork: existing?.paperwork_confirmed === true,
      platinum: existing?.platinum_confirmed === true,
      courses: picked.codes,
      passed: (crsRes.data || []).filter(r => r.passed === true).map(r => r.course_code as string),
      released: existing?.released === true,
    };

    const check = checkWrite(f, value, current, courseCode);
    if (!check.ok) return NextResponse.json({ success: false, error: check.reason }, { status: 409 });

    if (f === 'course') {
      const { error: cErr } = await supabase
        .from('semester_checkout_courses')
        .upsert(
          {
            student_id: studentId,
            cohort_id: cohortId,
            semester: sem,
            course_code: courseCode as string,
            passed: value as boolean,
            marked_by: value ? user.id : null,
            marked_at: value ? nowIso : null,
            updated_at: nowIso,
          },
          { onConflict: 'student_id,cohort_id,semester,course_code' },
        );
      if (cErr) {
        console.error('semester_checkout_courses upsert failed:', cErr.code, cErr.message);
        return NextResponse.json({ success: false, error: 'Could not save, please try again' }, { status: 500 });
      }
      logAuditEvent({
        user: { id: user.id, email: user.email, role: user.role },
        action: 'update',
        resourceType: 'student',
        resourceId: studentId,
        resourceDescription: `Semester check-out: ${courseCode} set for a student (semester ${sem})`,
        metadata: { cohortId, semester: sem, field: f, courseCode, value },
      }).catch(console.error);
      return NextResponse.json({ success: true });
    }

    const patch: Record<string, unknown> = { updated_at: nowIso };
    if (f === 'notes') {
      patch.notes = value as string | null;
    } else if (f === 'paperwork_confirmed') {
      patch.paperwork_confirmed = value;
      patch.paperwork_by = value ? user.id : null;
      patch.paperwork_at = value ? nowIso : null;
    } else if (f === 'platinum_confirmed') {
      patch.platinum_confirmed = value;
      patch.platinum_by = value ? user.id : null;
      patch.platinum_at = value ? nowIso : null;
    } else {
      patch.released = value;
      patch.released_by = value ? user.id : null;
      patch.released_at = value ? nowIso : null;
    }

    const { data: saved, error: saveErr } = await supabase
      .from('semester_checkouts')
      .upsert(
        { student_id: studentId, cohort_id: cohortId, semester: sem, ...patch },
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
      resourceDescription: `Semester check-out: ${f} set for a student (semester ${sem})`,
      metadata: { cohortId, semester: sem, field: f, ...(f === 'notes' ? {} : { value }) },
    }).catch(console.error);

    return NextResponse.json({ success: true, checkout: saved });
  } catch (error) {
    console.error('Error saving semester check-out:', error);
    return NextResponse.json({ success: false, error: 'Could not save, please try again' }, { status: 500 });
  }
}
