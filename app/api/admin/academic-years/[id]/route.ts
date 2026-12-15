import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { cascadeFromS1Start } from '@/lib/semester-cascade';
import { countClassBlocksBySemester, readBreakDays } from '@/lib/academic-year-db';
import { buildRecalcPlan, duplicateNames, findNameClashes, recalcBlockedMessage } from '@/lib/academic-year-plan';

/**
 * PUT /api/admin/academic-years/[id]
 *
 * Update an existing academic year. Two modes:
 *
 *   1. recalculate=true → re-derives the year's three semesters
 *      (Spring, Summer, Fall) from the s1_start_date. Check-first:
 *      without confirm=true it only returns the plan (what each semester
 *      would become, and how many class days sit in it) and writes
 *      NOTHING. With confirm=true it writes by explicit insert-or-update
 *      (no ON CONFLICT: the only unique index on year + number is partial).
 *      Never deletes.
 *
 *   2. semester_updates[] → update individual linked semester rows
 *      (per-row name / start_date / end_date overrides). Useful for
 *      one-off adjustments without re-running the whole cascade.
 *
 * Body:
 *   { year?: number,
 *     s1_start_date?: string,
 *     notes?: string,
 *     recalculate?: boolean,
 *     confirm?: boolean,          // recalculate only: actually write
 *     semester_updates?: Array<{
 *       id?: string,            // existing pmi_semesters row id
 *       semester_number?: 1|2|3,
 *       name?: string,
 *       start_date?: string,
 *       end_date?: string,
 *     }>,
 *   }
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth('admin');
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  let body: {
    year?: number;
    s1_start_date?: string;
    notes?: string;
    recalculate?: boolean;
    confirm?: boolean;
    semester_updates?: Array<{
      id?: string;
      semester_number?: 1 | 2 | 3;
      name?: string;
      start_date?: string;
      end_date?: string;
    }>;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'invalid body' }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();

  // Year-level fields that would change.
  const yearPatch: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (body.year !== undefined) yearPatch.year = body.year;
  if (body.s1_start_date !== undefined) yearPatch.s1_start_date = body.s1_start_date;
  if (body.notes !== undefined) yearPatch.notes = body.notes;

  // Mode 1: recalculate. Check everything first; write only on confirm.
  if (body.recalculate) {
    const { data: currentYear, error: cyErr } = await supabase
      .from('pmi_academic_years')
      .select('id, year, s1_start_date')
      .eq('id', id)
      .maybeSingle();
    if (cyErr) {
      return NextResponse.json(
        { error: 'Could not read the year, so nothing was changed. Please try again.' },
        { status: 500 }
      );
    }
    if (!currentYear) {
      return NextResponse.json({ error: 'That academic year was not found.' }, { status: 404 });
    }
    const s1 = (body.s1_start_date ?? currentYear.s1_start_date) as string;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s1)) {
      return NextResponse.json({ error: 'The start date must look like 2027-01-18.' }, { status: 400 });
    }
    const yearNumber = (body.year ?? currentYear.year) as number;

    const cascade = cascadeFromS1Start(s1, yearNumber, await readBreakDays(supabase));
    const planned = cascade.semesters;
    if (duplicateNames(planned).length > 0) {
      return NextResponse.json(
        { error: 'Two of the three semesters would get the same name, so nothing was changed.' },
        { status: 409 }
      );
    }

    const { data: ownRows, error: oErr } = await supabase
      .from('pmi_semesters')
      .select('id, semester_number, name, start_date, end_date')
      .eq('academic_year_id', id);
    if (oErr) {
      return NextResponse.json(
        { error: 'Could not read this year\'s semesters, so nothing was changed. Please try again.' },
        { status: 500 }
      );
    }
    const counts = await countClassBlocksBySemester(
      supabase,
      (ownRows ?? []).map(r => r.id as string)
    );
    if (counts === null) {
      return NextResponse.json(
        { error: 'Could not count the class days in these semesters, so nothing was changed. Please try again.' },
        { status: 500 }
      );
    }
    const own = (ownRows ?? []).map(r => ({
      id: r.id as string,
      semester_number: r.semester_number as number | null,
      name: r.name as string,
      start_date: r.start_date as string,
      end_date: r.end_date as string,
      class_day_count: counts.get(r.id as string) ?? 0,
    }));

    const { data: namedRows, error: nErr } = await supabase
      .from('pmi_semesters')
      .select('id, name, academic_year_id, semester_number')
      .in('name', planned.map(p => p.name));
    if (nErr) {
      return NextResponse.json(
        { error: 'Could not check the existing semesters, so nothing was changed. Please try again.' },
        { status: 500 }
      );
    }
    const clashNames = findNameClashes(
      planned,
      id,
      (namedRows ?? []) as Array<{ id: string; name: string; academic_year_id: string | null; semester_number: number | null }>
    );
    if (clashNames.length > 0) {
      return NextResponse.json(
        {
          error:
            `Nothing was changed. These semesters already exist and belong to something else: ${clashNames.join(', ')}. ` +
            'To set dates on a semester that already exists, use Set up a semester.',
          existing: clashNames,
        },
        { status: 409 }
      );
    }

    const plan = buildRecalcPlan(planned, own);
    const blockedMessage = recalcBlockedMessage(plan);
    if (blockedMessage) {
      return NextResponse.json({ error: blockedMessage, blocked: true }, { status: 409 });
    }
    if (!body.confirm) {
      return NextResponse.json({
        success: true,
        needs_confirm: true,
        plan,
        breaks: cascade.breaks,
        mode: 'recalculate',
      });
    }

    // Confirmed: year anchor first, then explicit insert-or-update per slot.
    const { data: yearRow, error: yErr } = await supabase
      .from('pmi_academic_years')
      .update(yearPatch)
      .eq('id', id)
      .select('*')
      .single();
    if (yErr || !yearRow) {
      return NextResponse.json(
        { error: 'The year could not be saved, so nothing was changed. Please try again.' },
        { status: 500 }
      );
    }
    const written: Array<Record<string, unknown>> = [];
    for (const line of plan) {
      const fields = {
        academic_year_id: yearRow.id,
        semester_number: line.number,
        name: line.name,
        start_date: line.start_date,
        end_date: line.end_date,
        is_active: true,
      };
      const { data: row, error: wErr } = line.existing
        ? await supabase.from('pmi_semesters').update(fields).eq('id', line.existing.id).select('*').single()
        : await supabase.from('pmi_semesters').insert(fields).select('*').single();
      if (wErr || !row) {
        return NextResponse.json(
          {
            error: `Semester ${line.number} could not be saved. ${written.length} of ${plan.length} were saved before it stopped. Nothing was deleted. Please tell an administrator before trying again.`,
            partial: true,
          },
          { status: 500 }
        );
      }
      written.push(row);
    }
    return NextResponse.json({
      success: true,
      year: yearRow,
      semesters: written.sort((a, b) => Number(a.semester_number ?? 0) - Number(b.semester_number ?? 0)),
      breaks: cascade.breaks,
      mode: 'recalculate',
    });
  }

  const { data: yearRow, error: yErr } = await supabase
    .from('pmi_academic_years')
    .update(yearPatch)
    .eq('id', id)
    .select('*')
    .single();
  if (yErr || !yearRow) {
    return NextResponse.json(
      { error: yErr?.code === 'PGRST116' ? 'That academic year was not found.' : 'The year could not be saved. Please try again.' },
      { status: yErr?.code === 'PGRST116' ? 404 : 500 }
    );
  }

  // Mode 2: per-row updates. Operator hand-edited a single semester
  // window — apply just those changes.
  if (body.semester_updates && body.semester_updates.length > 0) {
    const errors: string[] = [];
    for (const u of body.semester_updates) {
      const patch: Record<string, unknown> = {};
      if (u.name !== undefined) patch.name = u.name;
      if (u.start_date !== undefined) patch.start_date = u.start_date;
      if (u.end_date !== undefined) patch.end_date = u.end_date;
      if (Object.keys(patch).length === 0) continue;

      // Always tied to the year in the URL: this route can only change a
      // semester that belongs to this year.
      const target = u.id
        ? supabase
            .from('pmi_semesters')
            .update(patch)
            .eq('id', u.id)
            .eq('academic_year_id', yearRow.id)
            .select('id')
        : supabase
            .from('pmi_semesters')
            .update(patch)
            .eq('academic_year_id', yearRow.id)
            .eq('semester_number', u.semester_number ?? 0)
            .select('id');

      const { data: changed, error: uErr } = await target;
      if (uErr) {
        errors.push('One semester could not be saved. Please try again.');
      } else if (!changed || changed.length === 0) {
        errors.push('That semester does not belong to this year, so it was not changed.');
      }
    }

    const { data: semRows } = await supabase
      .from('pmi_semesters')
      .select('*')
      .eq('academic_year_id', yearRow.id)
      .order('semester_number', { ascending: true });

    return NextResponse.json({
      success: errors.length === 0,
      year: yearRow,
      semesters: semRows ?? [],
      errors: errors.length > 0 ? errors : undefined,
      mode: 'updates',
    });
  }

  // No semester-level changes — just return the updated year row.
  return NextResponse.json({ success: true, year: yearRow });
}

/**
 * DELETE /api/admin/academic-years/[id]
 *
 * Soft delete: nulls academic_year_id on linked semesters then
 * removes the year anchor row. Linked semester rows themselves are
 * NOT deleted because they may still be referenced by
 * pmi_program_schedules / pmi_schedule_blocks.
 */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth('admin');
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  const supabase = getSupabaseAdmin();

  // ON DELETE SET NULL on the FK already handles unlinking, but be
  // explicit so the operator sees the count. Supabase wants the
  // count option on the .update() call, not .select().
  const { count: unlinked } = await supabase
    .from('pmi_semesters')
    .update({ academic_year_id: null }, { count: 'exact' })
    .eq('academic_year_id', id);

  const { error: dErr } = await supabase
    .from('pmi_academic_years')
    .delete()
    .eq('id', id);
  if (dErr) {
    return NextResponse.json({ error: dErr.message }, { status: 500 });
  }

  return NextResponse.json({ success: true, semesters_unlinked: unlinked ?? 0 });
}
