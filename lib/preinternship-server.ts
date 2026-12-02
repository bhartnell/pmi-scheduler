// Server glue for the Pre-Internship Self-Assessment API routes: resolves the
// signed-in actor, builds the Supabase-backed store, maps errors to responses.
import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { requireStudentContext } from '@/lib/view-as-student';
import { getSupabaseAdmin } from '@/lib/supabase';
import { formatCohortNumber } from '@/lib/format-cohort';
import { mapStudentsByEmail, type StudentLookupRow } from '@/lib/preinternship-students';
import {
  AccessError, createPreinternshipService,
  type Actor, type CohortWindow, type ResponseData, type ReviewData, type Store, type StoredResponse,
} from '@/lib/preinternship';

type Row = {
  user_id: string; cohort_id: string | null; locked: boolean; v: number;
  name: string | null; cohort: string | null; email: string | null;
  ratings: Record<string, number>; scenarios: Record<string, string>;
  reflections: Record<string, string>; prefs: Record<string, unknown>;
  ack: boolean; submitted_at: string | null;
};
const COLS = 'user_id, cohort_id, locked, v, name, cohort, email, ratings, scenarios, reflections, prefs, ack, submitted_at';

const toStored = (r: Row): StoredResponse => ({
  id: r.user_id, cohortId: r.cohort_id, locked: r.locked,
  data: {
    v: r.v, name: r.name ?? undefined, cohort: r.cohort ?? undefined, email: r.email ?? undefined,
    ratings: r.ratings, scenarios: r.scenarios, reflections: r.reflections, prefs: r.prefs,
    ack: r.ack, submittedAt: r.submitted_at ?? undefined, source: 'form',
  },
});

function fail(error: { message: string } | null, what: string): void {
  if (error) throw new Error(`${what}: ${error.message}`);
}

export function createSupabaseStore(): Store {
  const sb = getSupabaseAdmin();
  return {
    async getResponse(userId) {
      const { data, error } = await sb.from('preinternship_responses').select(COLS)
        .eq('user_id', userId).is('deleted_at', null).maybeSingle();
      fail(error, 'get response');
      return data ? toStored(data as Row) : null;
    },
    async upsertResponse(userId, cohortId, d: ResponseData) {
      const { data: prior, error: e0 } = await sb.from('preinternship_responses')
        .select('id, deleted_at').eq('user_id', userId).maybeSingle();
      fail(e0, 'lookup response');
      const fields = {
        cohort_id: cohortId, v: d.v, name: d.name ?? null, cohort: d.cohort ?? null, email: d.email ?? null,
        ratings: d.ratings, scenarios: d.scenarios, reflections: d.reflections, prefs: d.prefs,
        ack: d.ack, submitted_at: d.submittedAt ?? new Date().toISOString(), updated_at: new Date().toISOString(),
      };
      if (prior) {
        // A soft-deleted row is revived unlocked; a live unlocked row keeps its flags.
        const revive = prior.deleted_at ? { deleted_at: null, locked: false } : {};
        const { error } = await sb.from('preinternship_responses').update({ ...fields, ...revive }).eq('id', prior.id);
        fail(error, 'update response');
      } else {
        const { error } = await sb.from('preinternship_responses').insert({ user_id: userId, ...fields });
        fail(error, 'insert response');
      }
    },
    async listResponses() {
      const { data, error } = await sb.from('preinternship_responses').select(COLS)
        .is('deleted_at', null).order('submitted_at', { ascending: false });
      fail(error, 'list responses');
      const rows = (data ?? []) as Row[];

      // Flag test-student submissions (students.is_test), matched by the
      // response's own saved email — no FK links preinternship_responses
      // back to students, so this mirrors the .ilike('email', ...) pattern
      // used everywhere else in this codebase.
      const emails = [...new Set(rows.map((r) => r.email).filter((e): e is string => !!e))];
      // students.id by email so the review page can show that student's OSCE
      // results. Exact email match only; no match or an ambiguous one stays null
      // (never guessed by name here).
      let testEmails = new Set<string>();
      let studentIdByEmail = new Map<string, string | null>();
      if (emails.length) {
        const found: StudentLookupRow[] = [];
        // Query A: exact email, as it ran before this feature.
        const { data: exact, error: tsErr } = await sb
          .from('students').select('id, email, is_test').in('email', emails);
        fail(tsErr, 'list students for responses');
        found.push(...((exact ?? []) as StudentLookupRow[]));
        // Query B: only when some emails are still unmatched after lowercasing
        // (case-different emails), via the responses' cohorts.
        const matchedKeys = new Set(found.map((s) => String(s.email).toLowerCase()));
        const unmatched = rows.filter((r) => r.email && !matchedKeys.has(r.email.toLowerCase()));
        const unmatchedCohorts = [...new Set(unmatched.map((r) => r.cohort_id).filter((c): c is string => !!c))];
        if (unmatchedCohorts.length) {
          const { data: byCohort, error: cErr2 } = await sb
            .from('students').select('id, email, is_test').in('cohort_id', unmatchedCohorts);
          fail(cErr2, 'list cohort students for responses');
          found.push(...((byCohort ?? []) as StudentLookupRow[]));
        }
        ({ studentIdByEmail, testEmails } = mapStudentsByEmail(found, emails));
      }

      // Cohort label comes from cohort_id (the legacy free-text `cohort` column is
      // no longer filled by the student form); the text value is only a fallback
      // for old rows with no cohort_id.
      const cohortIds = [...new Set(rows.map((r) => r.cohort_id).filter((c): c is string => !!c))];
      const labels = new Map<string, string>();
      if (cohortIds.length) {
        const { data: cohortRows, error: cErr } = await sb.from('cohorts')
          .select('id, cohort_number, display_name, program:programs(abbreviation)').in('id', cohortIds);
        fail(cErr, 'list response cohorts');
        for (const c of (cohortRows ?? []) as unknown as Array<{ id: string; cohort_number: number; display_name: string | null; program: { abbreviation: string | null } | { abbreviation: string | null }[] | null }>) {
          const program = Array.isArray(c.program) ? c.program[0] : c.program;
          labels.set(c.id, c.display_name || `${program?.abbreviation ?? ''} Group ${formatCohortNumber(c.cohort_number)}`.trim());
        }
      }

      return rows.map((r) => {
        const stored = toStored(r);
        const label = r.cohort_id ? labels.get(r.cohort_id) : undefined;
        if (label) stored.data.cohort = label;
        const key = r.email ? r.email.toLowerCase() : '';
        return { ...stored, isTest: !!key && testEmails.has(key), studentId: (key && studentIdByEmail.get(key)) || null };
      });
    },
    async softDeleteResponse(userId) {
      const { data, error } = await sb.from('preinternship_responses')
        .update({ deleted_at: new Date().toISOString() }).eq('user_id', userId).is('deleted_at', null).select('id');
      fail(error, 'delete response');
      return (data?.length ?? 0) > 0;
    },
    async setLocked(userId, locked) {
      const { data, error } = await sb.from('preinternship_responses')
        .update({ locked, updated_at: new Date().toISOString() }).eq('user_id', userId).is('deleted_at', null).select('id');
      fail(error, 'set lock');
      return (data?.length ?? 0) > 0;
    },
    async listReviews() {
      const { data, error } = await sb.from('preinternship_reviews')
        .select('record_key, instr, academic, summary, prepared_by, updated_at, response:preinternship_responses!inner(deleted_at)')
        .is('deleted_at', null).is('response.deleted_at', null);
      fail(error, 'list reviews');
      const out: Record<string, ReviewData> = {};
      for (const r of data ?? []) {
        out[r.record_key] = {
          instr: r.instr, academic: r.academic, summary: r.summary,
          preparedBy: r.prepared_by ?? undefined, updatedAt: r.updated_at, recordKey: r.record_key,
        };
      }
      return out;
    },
    async upsertReview(recordKey, userId, review) {
      const { data: resp, error: e0 } = await sb.from('preinternship_responses').select('id').eq('user_id', userId).single();
      fail(e0, 'lookup response for review');
      const { error } = await sb.from('preinternship_reviews').upsert({
        record_key: recordKey, response_id: resp!.id, instr: review.instr, academic: review.academic ?? {},
        summary: review.summary ?? {}, prepared_by: review.preparedBy ?? null,
        updated_at: new Date().toISOString(), deleted_at: null,
      }, { onConflict: 'record_key' });
      fail(error, 'save review');
    },
    async isWindowOpen(cohortId) {
      if (!cohortId) return false;
      const now = new Date().toISOString();
      const { data, error } = await sb.from('preinternship_windows').select('id')
        .eq('cohort_id', cohortId).lte('opens_at', now).or(`closes_at.is.null,closes_at.gt.${now}`).limit(1);
      fail(error, 'check window');
      return (data?.length ?? 0) > 0;
    },
    async getWindowCloseDate(cohortId) {
      if (!cohortId) return null;
      const { data, error } = await sb.from('preinternship_windows').select('closes_at')
        .eq('cohort_id', cohortId).maybeSingle();
      fail(error, 'get window close date');
      return data?.closes_at ?? null;
    },
    async softDeleteReview(recordKey) {
      const { data, error } = await sb.from('preinternship_reviews')
        .update({ deleted_at: new Date().toISOString() }).eq('record_key', recordKey).is('deleted_at', null).select('id');
      fail(error, 'delete review');
      return (data?.length ?? 0) > 0;
    },
    async listCohortWindows() {
      const { data: cohorts, error: cErr } = await sb.from('cohorts')
        .select('id, cohort_number, display_name, is_test, program:programs(abbreviation)')
        .eq('is_archived', false)
        .order('cohort_number', { ascending: false });
      fail(cErr, 'list cohorts');

      const { data: windows, error: wErr } = await sb.from('preinternship_windows')
        .select('cohort_id, opens_at, closes_at');
      fail(wErr, 'list windows');
      const byCohort = new Map((windows ?? []).map((w) => [w.cohort_id, w]));

      return (cohorts ?? []).map((c): CohortWindow => {
        const program = Array.isArray(c.program) ? c.program[0] : c.program;
        const label = c.display_name || `${program?.abbreviation ?? ''} Group ${formatCohortNumber(c.cohort_number)}`.trim();
        const w = byCohort.get(c.id);
        return {
          cohortId: c.id, cohortLabel: label, isTest: c.is_test === true,
          opensAt: w?.opens_at ?? null, closesAt: w?.closes_at ?? null,
        };
      });
    },
    async openWindow(cohortId, closesAt, createdBy) {
      const { error } = await sb.from('preinternship_windows').upsert(
        { cohort_id: cohortId, opens_at: new Date().toISOString(), closes_at: closesAt, created_by: createdBy },
        { onConflict: 'cohort_id' },
      );
      fail(error, 'open window');
    },
    async setWindowCloseDate(cohortId, closesAt) {
      const { data, error } = await sb.from('preinternship_windows')
        .update({ closes_at: closesAt }).eq('cohort_id', cohortId).select('id');
      fail(error, 'set window close date');
      return (data?.length ?? 0) > 0;
    },
  };
}

/** Run a service call as the signed-in user; maps AccessError to its HTTP status. */
export async function withPreinternship<T>(
  fn: (svc: ReturnType<typeof createPreinternshipService>, actor: Actor) => Promise<T>,
): Promise<NextResponse> {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  try {
    const sb = getSupabaseAdmin();
    const actor: Actor = { id: auth.user.id, role: auth.user.role, name: auth.user.name, email: auth.user.email };
    if (actor.role === 'student') {
      const { data } = await sb.from('students').select('cohort_id').ilike('email', auth.user.email).maybeSingle();
      actor.cohortId = data?.cohort_id ?? null;
    }
    const result = await fn(createPreinternshipService(createSupabaseStore()), actor);
    return NextResponse.json({ success: true, data: result ?? null });
  } catch (e) {
    if (e instanceof AccessError) return NextResponse.json({ success: false, error: e.message }, { status: e.status });
    console.error('[preinternship]', e);
    return NextResponse.json({ success: false, error: 'Internal error' }, { status: 500 });
  }
}

/**
 * `preinternship_responses.user_id` is a NOT NULL, UNIQUE foreign key to
 * `lab_users(id)` — every real student already has a lab_users row (they
 * sign in with it), but a test student (`students.is_test`) deliberately
 * has none (its placeholder email on the .invalid domain can't sign in).
 * This creates, on first use, the lab_users row a test student's own
 * response is saved against — same shape a real student's account has,
 * just never reachable by Google sign-in. Idempotent: looks up by email
 * first, so repeat calls (and any pre-existing row) just reuse the id.
 */
async function resolveStudentLabUserId(email: string, isTest: boolean, name: string): Promise<string | null> {
  const sb = getSupabaseAdmin();
  const { data: existing } = await sb.from('lab_users').select('id').ilike('email', email).maybeSingle();
  if (existing) return existing.id;
  if (!isTest) return null;
  const { data: created, error } = await sb
    .from('lab_users')
    .insert({ email, name, role: 'student', is_active: true, status: 'active' })
    .select('id')
    .single();
  if (error) {
    console.error('[preinternship] could not create test-student lab_users row', error);
    return null;
  }
  return created.id;
}

/**
 * Run a "my-*" service call as the EFFECTIVE student — a real student
 * acting for themselves, or (STUDENT VIEW 4/4 item c) an admin+ viewing as
 * a student, resolved through the same view-as helper the /api/student
 * routes use. A real student under view-as stays read-only (403, enforced
 * by requireStudentContext); a test student's writes go through and save
 * against its own identity.
 */
export async function withPreinternshipAsStudent<T>(
  request: NextRequest,
  fn: (svc: ReturnType<typeof createPreinternshipService>, actor: Actor) => Promise<T>,
): Promise<NextResponse> {
  const ctx = await requireStudentContext(request);
  if (ctx instanceof NextResponse) return ctx;
  if (!ctx.found) {
    // No linked students row yet — same soft "nothing to do" shape the old
    // auth.user.email lookup produced when it found no cohort.
    return NextResponse.json({ success: true, data: null });
  }

  const labUserId = await resolveStudentLabUserId(ctx.email, ctx.isTest, `${ctx.firstName} ${ctx.lastName}`);
  if (!labUserId) {
    return NextResponse.json({ success: false, error: 'Could not resolve student account' }, { status: 500 });
  }

  try {
    const actor: Actor = { id: labUserId, role: 'student', email: ctx.email, cohortId: ctx.cohortId };
    const result = await fn(createPreinternshipService(createSupabaseStore()), actor);
    return NextResponse.json({ success: true, data: result ?? null });
  } catch (e) {
    if (e instanceof AccessError) return NextResponse.json({ success: false, error: e.message }, { status: e.status });
    console.error('[preinternship]', e);
    return NextResponse.json({ success: false, error: 'Internal error' }, { status: 500 });
  }
}
