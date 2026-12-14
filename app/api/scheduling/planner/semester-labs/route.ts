import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { hasMinRole } from '@/lib/permissions';
import { buildStationRows, type TemplateStationInput } from '@/lib/lab-template-station-rows';
import {
  computeLabPlan,
  labPlacementBlocker,
  type LabBlockLine,
  type LabTemplateLine,
  type NoClassRange,
} from '@/lib/semester-setup-plan';

/**
 * Set up a semester, BUILD C: place a group's labs from the lab template.
 *
 * ADDITIVE ONLY. Never deletes, archives, clears or updates a lab day. A lab
 * day that already exists for the group + semester + week + day (or on the
 * same date) is skipped and reported. The one write to an existing row is
 * filling an EMPTY link on a lab block (linked_lab_day_id IS NULL) so the new
 * lab day shows on the schedule; a block that is already linked is left alone.
 *
 * Works in two situations with one rule (lib/semester-setup-plan computeLabPlan,
 * the same function the page preview uses):
 *   - same pass: call it right after POST /api/scheduling/planner/generate
 *   - labs only: the group's class days already exist; pass
 *     require_existing_block: true so a lab day is made only on a date that has
 *     a lab block in the group's schedule.
 *
 * Body: { cohort_id, program_type, semester_number, semester_id?, program_schedule_id?,
 *         day_mapping, week1_day_mapping?, no_class_ranges?, start_date,
 *         require_existing_block?, dry_run? }
 *
 * Nothing is sent to anyone by this route. (New lab days are picked up later by
 * the existing calendar planning cron; that is not called here.)
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth();
    if (auth instanceof NextResponse) return auth;
    if (!hasMinRole(auth.user.role, 'lead_instructor')) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }

    const body = await request.json();
    const {
      cohort_id,
      program_type,
      semester_number,
      program_schedule_id: bodyScheduleId,
      semester_id,
      day_mapping,
      week1_day_mapping,
      no_class_ranges,
      start_date,
      require_existing_block,
      dry_run,
    } = body ?? {};

    if (!cohort_id || !program_type || !semester_number || !day_mapping || !start_date) {
      return NextResponse.json(
        { error: 'cohort_id, program_type, semester_number, day_mapping and start_date are required' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();

    // Lab blocks of this semester's course template (on-ground only).
    const { data: blockRows, error: blockErr } = await supabase
      .from('pmi_course_templates')
      .select('course_name, duration_type, day_index, start_time, end_time, is_online')
      .eq('program_type', program_type)
      .eq('semester_number', semester_number)
      .eq('block_type', 'lab');
    if (blockErr) throw blockErr;
    const blockLines = (blockRows ?? []) as LabBlockLine[];

    // Lab templates, with stations. 'certification' ones belong to the AHA generator.
    const { data: tplRows, error: tplErr } = await supabase
      .from('lab_day_templates')
      .select(
        `id, name, description, week_number, day_number, category, lab_mode,
         stations:lab_template_stations(id, sort_order, station_type, station_name, scenario_id, notes, metadata, skill_sheet_id)`
      )
      .eq('program', program_type)
      .eq('semester', semester_number);
    if (tplErr) throw tplErr;
    const templates = (tplRows ?? []) as Array<{
      id: string; name: string | null; description: string | null; week_number: number | null;
      day_number: number | null; category: string | null; lab_mode: string | null;
      stations: TemplateStationInput[] | null;
    }>;
    const labTemplates: LabTemplateLine[] = templates.map(t => ({
      id: t.id, name: t.name, week_number: t.week_number, day_number: t.day_number,
      category: t.category, station_count: t.stations?.length ?? 0,
    }));

    const blocker = labPlacementBlocker(
      labTemplates.filter(t => (t.category ?? '').toLowerCase() !== 'certification').length,
      blockLines
    );
    if (blocker) {
      return NextResponse.json({ success: true, dry_run: !!dry_run, blocked: blocker, create: [], not_created: [] });
    }

    // Existing lab days for the group (never touched, only skipped).
    const { data: existingRows, error: exErr } = await supabase
      .from('lab_days')
      .select('id, date, semester, week_number, day_number')
      .eq('cohort_id', cohort_id);
    if (exErr) throw exErr;

    // Lab blocks already in the group's schedule: to link, and (labs only) to anchor dates.
    type BlockRow = { id: string; date: string; start_time: string | null; end_time: string | null; linked_lab_day_id: string | null; instructor_id?: string | null; additional_instructor_id?: string | null };
    let schedBlocks: BlockRow[] = [];
    // The group's schedule for this semester: given, or looked up read-only (a preview never creates one).
    let program_schedule_id: string | null = bodyScheduleId ?? null;
    if (!program_schedule_id && semester_id) {
      const { data: ps, error: psErr } = await supabase
        .from('pmi_program_schedules')
        .select('id')
        .eq('cohort_id', cohort_id)
        .eq('semester_id', semester_id)
        .maybeSingle();
      if (psErr) throw psErr;
      program_schedule_id = (ps?.id as string | undefined) ?? null;
    }
    if (program_schedule_id) {
      const { data: bRows, error: bErr } = await supabase
        .from('pmi_schedule_blocks')
        .select('id, date, start_time, end_time, linked_lab_day_id, instructor_id, additional_instructor_id')
        .eq('program_schedule_id', program_schedule_id)
        .eq('block_type', 'lab')
        .not('date', 'is', null);
      if (bErr) throw bErr;
      schedBlocks = (bRows ?? []) as BlockRow[];
    }
    const requireBlock = !!require_existing_block;
    const plan = computeLabPlan({
      labTemplates,
      blockLines,
      dayMapping: day_mapping,
      week1DayMapping: week1_day_mapping ?? null,
      startDate: start_date,
      noClassRanges: Array.isArray(no_class_ranges)
        ? (no_class_ranges as NoClassRange[]).filter(r => r && r.start_date && r.end_date)
        : [],
      existing: (existingRows ?? []) as Array<{ date: string; semester: number | null; week_number: number | null; day_number: number | null }>,
      semesterNumber: semester_number,
      datesWithLabBlock: requireBlock ? new Set(schedBlocks.map(b => b.date)) : null,
    });

    // Which block each lab day will link to (an existing, still-unlinked lab block on that date).
    const blockByDate = new Map<string, BlockRow>();
    for (const b of schedBlocks) if (!blockByDate.has(b.date) && !b.linked_lab_day_id) blockByDate.set(b.date, b);
    const createView = plan.create.map(c => ({
      ...c,
      // Times from the real block when one exists, else from the course template's lab block.
      startTime: blockByDate.get(c.date)?.start_time ?? c.startTime,
      endTime: blockByDate.get(c.date)?.end_time ?? c.endTime,
      linksExistingBlock: blockByDate.has(c.date),
    }));
    const notCreated = plan.notCreated;

    // Read-only: how many of the lab days will link to a block that already
    // carries an instructor (instructor_id, additional_instructor_id or
    // pmi_block_instructors, any block status, same as syncLabDayEvent). The
    // nightly lab-day-event job reads those, so the screen says so in the preview.
    const linkedBlocks = createView.map(c => blockByDate.get(c.date)).filter((b): b is BlockRow => !!b);
    const withInstructor = new Set<string>();
    for (const b of linkedBlocks) if (b.instructor_id || b.additional_instructor_id) withInstructor.add(b.id);
    if (linkedBlocks.length > 0) {
      const { data: bi, error: biErr } = await supabase
        .from('pmi_block_instructors')
        .select('schedule_block_id')
        .in('schedule_block_id', linkedBlocks.map(b => b.id));
      if (biErr) throw biErr;
      for (const r of bi ?? []) withInstructor.add(r.schedule_block_id as string);
    }
    const instructorDayCount = linkedBlocks.filter(b => withInstructor.has(b.id)).length;

    // Read-only: size of the cohort's program default lab roster. syncLabDayEvent adds
    // it (minus per-day opt-outs) as guests on every non-certification lab day, whether
    // or not any block carries an instructor. Same match: program abbreviation, upper-cased.
    let rosterCount = 0;
    let rosterProgram = '';
    if (dry_run) {
      const { data: coh, error: cohErr } = await supabase
        .from('cohorts')
        .select('program:programs!cohorts_program_id_fkey(abbreviation)')
        .eq('id', cohort_id)
        .maybeSingle();
      if (cohErr) throw cohErr;
      const cp = (coh as unknown as { program?: { abbreviation?: string } | Array<{ abbreviation?: string }> | null } | null)?.program;
      rosterProgram = ((Array.isArray(cp) ? cp[0] : cp)?.abbreviation ?? '').toUpperCase();
      if (rosterProgram) {
        const { data: rosterRows, error: rosterErr } = await supabase
          .from('program_default_instructors')
          .select('user_id, program:programs!inner(abbreviation)');
        if (rosterErr) throw rosterErr;
        for (const r of (rosterRows ?? []) as unknown as Array<{ program: { abbreviation?: string } | Array<{ abbreviation?: string }> | null }>) {
          const pr = Array.isArray(r.program) ? r.program[0] : r.program;
          if ((pr?.abbreviation ?? '').toUpperCase() === rosterProgram) rosterCount++;
        }
      }
    }

    if (dry_run) {
      return NextResponse.json({ success: true, dry_run: true, create: createView, not_created: notCreated, instructor_day_count: instructorDayCount, roster_count: rosterCount, roster_program: rosterProgram });
    }

    const tplById = new Map(templates.map(t => [t.id, t]));
    const created: Array<{ id: string; date: string; week: number; dayNumber: number }> = [];
    const errors: string[] = [];
    for (const c of createView) {
      const t = tplById.get(c.templateId);
      if (!t) continue;
      const { data: labDay, error: ldErr } = await supabase
        .from('lab_days')
        .insert({
          cohort_id,
          date: c.date,
          title: c.title,
          semester: semester_number, // never NULL
          week_number: c.week,
          day_number: c.dayNumber,
          notes: t.description || null,
          source_template_id: t.id,
          start_time: c.startTime,
          end_time: c.endTime,
          ...(t.lab_mode ? { lab_mode: t.lab_mode } : {}),
        })
        .select('id')
        .single();
      if (ldErr || !labDay) {
        errors.push(`W${c.week}D${c.dayNumber} ${c.date}: ${ldErr?.message ?? 'no row returned'}`);
        continue;
      }
      created.push({ id: labDay.id, date: c.date, week: c.week, dayNumber: c.dayNumber });

      const blk = blockByDate.get(c.date);
      if (blk) {
        // Only an EMPTY link is filled; a linked block is never changed.
        const { error: lnErr } = await supabase
          .from('pmi_schedule_blocks')
          .update({ linked_lab_day_id: labDay.id })
          .eq('id', blk.id)
          .is('linked_lab_day_id', null);
        if (lnErr) errors.push(`W${c.week}D${c.dayNumber} link: ${lnErr.message}`);
      }

      const stations = t.stations ?? [];
      if (stations.length > 0) {
        const rows = await buildStationRows(supabase, labDay.id, stations);
        const { error: stErr } = await supabase.from('lab_stations').insert(rows);
        if (stErr) errors.push(`W${c.week}D${c.dayNumber} stations: ${stErr.message}`);
      }
    }

    return NextResponse.json({
      success: errors.length === 0,
      dry_run: false,
      created_count: created.length,
      created,
      not_created: notCreated,
      errors: errors.length > 0 ? errors : undefined,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('Semester labs error:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
