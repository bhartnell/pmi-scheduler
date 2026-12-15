import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { hasMinRole } from '@/lib/permissions';
import { randomUUID } from 'crypto';
import { courseKey, parseCourseInstructorChoices, resolveCourseInstructors } from '@/lib/template-instructors';
import {
  assignSemesterId,
  cohortIdForProgramSchedule,
} from '@/lib/planner-semester';
import {
  classWeekOffsets,
  noClassRangeFor,
  type NoClassRange,
} from '@/lib/semester-setup-plan';

// Helper: add days to a date
function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

// Helper: format date as YYYY-MM-DD
function formatDate(date: Date): string {
  return date.toISOString().split('T')[0];
}

// Helper: get JS day of week (0=Sun) from Date
function getDow(date: Date): number {
  return date.getDay();
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth();
    if (auth instanceof NextResponse) return auth;
    const { user } = auth;

    if (!hasMinRole(user.role, 'lead_instructor')) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }

    const body = await request.json();
    const {
      program_type,
      semester_number,
      semester_id,
      program_schedule_id,
      day_mapping,       // { 1: 4, 2: 5 } → day_index 1 maps to Thursday (4), etc.
      instructor_id,     // legacy single instructor support
      instructor_ids,    // array of instructor IDs (new multi-instructor support)
      refuse_if_existing, // if true (and not dry_run), write nothing when this program_schedule already holds class days
      clear_existing,    // if true, delete existing blocks for this program_schedule before generating
      start_date,        // YYYY-MM-DD — the first day of the semester
      load_lab_template, // if true, also apply lab template during generation
      lab_template_id,   // specific lab template to use (optional — uses most recent if not provided)
      cohort_id,         // needed for lab template application
      lab_day_index,     // which day_number(s) get lab days: 'day1', 'day2', 'both', 'none' (default: 'day2')
      // Two-step generation flow per the auto-detect-semester spec:
      //   dry_run: true  → resolve semesters per block + return
      //                    breakdown WITHOUT writing. UI uses this
      //                    to confirm the mapping before commit.
      //   dry_run: false → actual write. When set with
      //                    unmapped_fallback_semester_id, blocks
      //                    whose dates fall outside any semester
      //                    window pin to that fallback (the
      //                    dropdown the user picks in the prompt).
      dry_run,
      unmapped_fallback_semester_id,
      // Optional (Set up a semester, Build B). Omitting both gives exactly the
      // original behaviour: 15 straight calendar weeks, one day_mapping.
      //   week1_day_mapping → day_index → weekday for class week 1 only
      //   no_class_ranges   → [{start_date, end_date, label}] school-wide no-class
      //                       dates; a week whose class days are all inside one
      //                       is skipped (the 15 class weeks carry on after it),
      //                       a single class day inside one is not created.
      week1_day_mapping,
      no_class_ranges,
      // Optional (Set up a semester, per-course instructor drop-downs): one entry
      // per course the person changed, { course_code, course_name, instructor_ids }.
      // [] means nobody. Courses not listed use what their template says.
      course_instructors,
    } = body;

    // Normalize instructor IDs: support both legacy single and new multi-instructor
    const globalInstructorIds: string[] = Array.isArray(instructor_ids)
      ? instructor_ids
      : (instructor_id ? [instructor_id] : []);

    const courseChoices = parseCourseInstructorChoices(course_instructors);
    if (typeof courseChoices === 'string') {
      return NextResponse.json({ error: courseChoices }, { status: 400 });
    }

    if (!program_type || !semester_id || !day_mapping || !start_date) {
      return NextResponse.json({
        error: 'program_type, semester_id, day_mapping, and start_date are required'
      }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();

    // Server-side duplicate guard (opt-in so the planner's own flows are unchanged).
    // The Set up a semester screen sends this so a stale page or a second press of
    // Create can never write a second copy of a group's class days.
    if (refuse_if_existing && !dry_run && (clear_existing || !program_schedule_id)) {
      return NextResponse.json({
        error: 'The duplicate check needs the group\'s schedule for this term and cannot be combined with clearing, so nothing was written.',
        code: 'program_schedule_required',
      }, { status: 400 });
    }
    if (refuse_if_existing && !dry_run) {
      const { count: heldCount, error: heldErr } = await supabase
        .from('pmi_schedule_blocks')
        .select('id', { count: 'exact', head: true })
        .eq('program_schedule_id', program_schedule_id);
      if (heldErr) throw heldErr;
      if ((heldCount ?? 0) > 0) {
        return NextResponse.json({
          error: `This group already has ${heldCount} class days for this term, so nothing was written.`,
          code: 'class_days_exist',
          existing_count: heldCount,
        }, { status: 409 });
      }
    }

    // Every chosen instructor must be a real person; nothing is written for an unknown id.
    const chosenIds = Array.from(new Set(courseChoices.flatMap(c => c.instructor_ids)));
    if (chosenIds.length > 0) {
      const { data: known, error: knownErr } = await supabase.from('lab_users').select('id').in('id', chosenIds);
      if (knownErr) throw knownErr;
      const knownSet = new Set((known ?? []).map(k => k.id as string));
      if (chosenIds.some(i => !knownSet.has(i))) {
        return NextResponse.json({ error: 'course_instructors names someone who is not on file' }, { status: 400 });
      }
    }

    // 1. Fetch matching templates
    let templateQuery = supabase
      .from('pmi_course_templates')
      .select('*')
      .eq('program_type', program_type)
      .order('sort_order')
      .order('day_index')
      .order('start_time');

    if (semester_number) {
      templateQuery = templateQuery.eq('semester_number', semester_number);
    } else {
      templateQuery = templateQuery.is('semester_number', null);
    }

    const { data: templates, error: tplError } = await templateQuery;
    if (tplError) throw tplError;

    if (!templates || templates.length === 0) {
      return NextResponse.json({
        error: `No templates found for ${program_type}${semester_number ? ` S${semester_number}` : ''}`
      }, { status: 404 });
    }

    // 2. Optionally clear existing blocks
    if (clear_existing && program_schedule_id) {
      const { error: delError } = await supabase
        .from('pmi_schedule_blocks')
        .delete()
        .eq('program_schedule_id', program_schedule_id)
        .eq('semester_id', semester_id);
      if (delError) throw delError;
    }

    // 3. Calculate all 15 weeks of actual dates
    const semesterStart = new Date(start_date + 'T00:00:00');

    // Build a map from day_index → actual weekday number (0-6, Sun-Sat)
    // day_mapping: { "1": 4, "2": 5 } means Day 1 → Thursday (4), Day 2 → Friday (5)
    const dayIndexToWeekday: Record<number, number> = {};
    for (const [indexStr, weekday] of Object.entries(day_mapping)) {
      dayIndexToWeekday[parseInt(indexStr)] = weekday as number;
    }

    const week1MapRaw: Record<string, number> | null =
      week1_day_mapping && typeof week1_day_mapping === 'object' ? week1_day_mapping : null;
    const week1IndexToWeekday: Record<number, number> = {};
    if (week1MapRaw) {
      for (const [indexStr, weekday] of Object.entries(week1MapRaw)) {
        week1IndexToWeekday[parseInt(indexStr)] = weekday as number;
      }
    }
    const noClassRanges: NoClassRange[] = Array.isArray(no_class_ranges)
      ? no_class_ranges.filter(
          (r: NoClassRange) => r && typeof r.start_date === 'string' && typeof r.end_date === 'string'
        )
      : [];
    // Where each class week lands (same helper the page preview uses).
    const { offsets: weekOffsets, skippedWeeks } = classWeekOffsets(
      start_date,
      Object.values(week1MapRaw ? week1IndexToWeekday : dayIndexToWeekday),
      Object.values(dayIndexToWeekday),
      noClassRanges
    );
    const notCreated: Array<{ date: string; label: string; course_code: string }> = [];

    // Find the first occurrence of each mapped weekday from start_date
    function findFirstOccurrence(startDate: Date, targetDow: number): Date {
      const d = new Date(startDate);
      const currentDow = getDow(d);
      let daysUntil = targetDow - currentDow;
      if (daysUntil < 0) daysUntil += 7;
      return addDays(d, daysUntil);
    }

    // 4. Generate blocks from templates
    const onGroundTemplates = templates.filter(t => !t.is_online);
    const onlineTemplates = templates.filter(t => t.is_online);

    const blocksToInsert: Record<string, unknown>[] = [];

    // Build course-level recurring group IDs (same course across all days shares one ID)
    const courseGroupIds = new Map<string, string>();
    for (const t of onGroundTemplates) {
      const courseKey = `${t.course_code}|${t.course_name}|${t.duration_type}`;
      if (!courseGroupIds.has(courseKey)) {
        courseGroupIds.set(courseKey, randomUUID());
      }
    }

    for (const t of onGroundTemplates) {
      // Week 1 may use its own day mapping; every later week uses day_mapping.
      const laterWeekday = dayIndexToWeekday[t.day_index];
      const week1Weekday = week1MapRaw ? week1IndexToWeekday[t.day_index] : laterWeekday;
      if (laterWeekday === undefined && week1Weekday === undefined) continue;

      // Use course-level recurring_group_id so same course on different days shares one ID
      const courseKey = `${t.course_code}|${t.course_name}|${t.duration_type}`;
      const recurringGroupId = courseGroupIds.get(courseKey)!;

      // Determine which weeks this course runs
      let startWeek = 1;
      let endWeek = 15;

      if (t.duration_type === 'first_half') {
        // First half = 15 class days total
        // Day 1: weeks 1-8 (8 class days on Day 1)
        // Day 2: weeks 1-7 (7 class days on Day 2)
        // Total: 8 + 7 = 15 class days
        startWeek = 1;
        endWeek = t.day_index === 1 ? 8 : 7;
      } else if (t.duration_type === 'second_half') {
        // Second half = 15 class days total
        // Day 2: weeks 8-15 (8 class days on Day 2, starting W8D2)
        // Day 1: weeks 9-15 (7 class days on Day 1)
        // Total: 8 + 7 = 15 class days
        if (t.day_index === 1) {
          startWeek = 9;
        } else {
          startWeek = 8;
        }
        endWeek = 15;
      }

      // Build title — use course_name as-is if it looks like a standalone label (e.g. "S1 Lab")
      const nameAlreadyHasCode = t.course_name.includes(t.course_code);
      let title = nameAlreadyHasCode ? t.course_name : `${t.course_code} ${t.course_name}`;
      if (t.duration_type === 'first_half') {
        title += ` (Wks 1-${endWeek})`;
      } else if (t.duration_type === 'second_half') {
        title += ` (Wks ${startWeek}-15)`;
      }

      // Generate one block per week. semester_id resolution happens
      // in a second pass below so we only do the lookup once per
      // unique date (not once per week × course).
      for (let week = startWeek; week <= endWeek; week++) {
        const weekday = week === 1 ? week1Weekday : laterWeekday;
        if (weekday === undefined || weekOffsets[week] === undefined) continue;
        const blockDate = addDays(findFirstOccurrence(semesterStart, weekday), weekOffsets[week] * 7);
        const skippedBy = noClassRangeFor(formatDate(blockDate), noClassRanges);
        if (skippedBy) {
          notCreated.push({ date: formatDate(blockDate), label: skippedBy.label || 'no class', course_code: t.course_code });
          continue;
        }

        blocksToInsert.push({
          semester_id, // placeholder — overwritten by per-date resolver below
          program_schedule_id: program_schedule_id || null,
          day_of_week: weekday,
          date: formatDate(blockDate),
          week_number: week,
          recurring_group_id: recurringGroupId,
          start_time: t.start_time,
          end_time: t.end_time,
          block_type: t.block_type || 'lecture',
          title,
          course_name: nameAlreadyHasCode ? t.course_name : `${t.course_code} ${t.course_name}`,
          content_notes: t.notes || null,
          color: t.color || null,
          is_recurring: true,
          sort_order: t.sort_order || 0,
        });
      }
    }

    // ── Auto-detect semester per block via the date → pmi_semesters
    //    lookup. Same path the recurring-block POST and the planner
    //    block PUT use (lib/planner-semester.ts). Cohort override
    //    tier resolved once from the program_schedule so a single
    //    cohort-wide override (Group 12 Dec start, LVFR AEMT July
    //    start, etc.) applies cleanly to every block.
    //
    //    When a block's date falls outside ANY known semester
    //    window, we record it as "unmapped" and either:
    //      • use unmapped_fallback_semester_id when the caller
    //        passed one (the user picked it from the prompt)
    //      • use the body's semester_id as final fallback
    //        (back-compat with the pre-auto-detect behaviour)
    //
    //    The dry_run mode short-circuits before insert and returns
    //    the resolved breakdown so the wizard can show a confirm
    //    panel + the "which semester?" dropdown when needed.
    const cohortIdForResolve = await cohortIdForProgramSchedule(
      supabase,
      program_schedule_id ?? null
    );
    const dateCache = new Map<string, string | null>();
    const semesterCounts = new Map<string, number>();
    const unmappedDates = new Set<string>();
    for (const block of blocksToInsert) {
      const dateStr = block.date as string;
      let resolved = dateCache.get(dateStr);
      if (resolved === undefined) {
        resolved = await assignSemesterId(supabase, {
          date: dateStr,
          clientSemesterId: null, // skip body's semester_id at this step
          cohortId: cohortIdForResolve,
          forceOverride: false,
        });
        dateCache.set(dateStr, resolved);
      }
      if (resolved) {
        block.semester_id = resolved;
        semesterCounts.set(resolved, (semesterCounts.get(resolved) ?? 0) + 1);
      } else {
        // No semester contains this date. Pick the user's picked
        // fallback (from the prompt) if provided; otherwise the
        // body's semester_id; otherwise leave null.
        const fallback = unmapped_fallback_semester_id || semester_id || null;
        block.semester_id = fallback;
        unmappedDates.add(dateStr);
        if (fallback) {
          semesterCounts.set(fallback, (semesterCounts.get(fallback) ?? 0) + 1);
        }
      }
    }

    if (blocksToInsert.length === 0) {
      return NextResponse.json({
        error: 'No blocks to generate — check day_mapping matches template day_index values'
      }, { status: 400 });
    }

    // Build the breakdown payload the wizard renders in the confirm
    // panel. Includes per-semester counts (resolved + name) and the
    // sorted list of unmapped dates so the prompt can show "These
    // 6 dates fall outside any defined semester: …".
    const semesterIdsInUse = Array.from(semesterCounts.keys());
    const { data: semesterNamesRows } =
      semesterIdsInUse.length > 0
        ? await supabase
            .from('pmi_semesters')
            .select('id, name, start_date, end_date')
            .in('id', semesterIdsInUse)
        : { data: [] as Array<{ id: string; name: string; start_date: string; end_date: string }> };
    const semesterById = new Map(
      (semesterNamesRows ?? []).map(s => [s.id, s])
    );
    const breakdown = Array.from(semesterCounts.entries()).map(([id, count]) => ({
      semester_id: id,
      semester_name: semesterById.get(id)?.name ?? '(unnamed semester)',
      block_count: count,
    }));
    const unmappedDateList = Array.from(unmappedDates).sort();

    // Dry run short-circuit — wizard calls this first to render the
    // confirm panel. If unmapped_count > 0 AND no fallback was
    // provided, the UI surfaces the "which semester?" dropdown.
    if (dry_run) {
      // Need a list of available semesters for the dropdown.
      const { data: allSemesters } = await supabase
        .from('pmi_semesters')
        .select('id, name, start_date, end_date, is_active')
        .order('start_date', { ascending: false });
      return NextResponse.json({
        success: true,
        dry_run: true,
        block_count: blocksToInsert.length,
        breakdown,
        unmapped_count: unmappedDates.size,
        unmapped_dates: unmappedDateList,
        available_semesters: allSemesters ?? [],
        not_created: notCreated,
        skipped_weeks: skippedWeeks,
        // Who each course's class days will be attached to (same helper Create uses).
        course_instructors: Array.from(resolveCourseInstructors(onGroundTemplates, courseChoices).entries())
          .map(([key, ids]) => ({ course_key: key, instructor_ids: ids })),
        // Echo back what the user passed so the UI confirm panel
        // can show "Cohort program type: paramedic, semester: 1".
        program_type,
        semester_number: semester_number ?? null,
        cohort_id: cohort_id ?? null,
      });
    }

    // Insert in batches of 100 to avoid payload limits
    const allCreated: Record<string, unknown>[] = [];
    for (let i = 0; i < blocksToInsert.length; i += 100) {
      const batch = blocksToInsert.slice(i, i + 100);
      const { data: createdBlocks, error: insertError } = await supabase
        .from('pmi_schedule_blocks')
        .insert(batch)
        .select('*');

      if (insertError) throw insertError;
      if (createdBlocks) allCreated.push(...createdBlocks);
    }

    // 5. Assign instructors to all created blocks
    // Build a map of recurring_group_id -> instructors for that course. One shared
    // helper (lib/template-instructors.ts) so the Templates page, the set-up preview
    // and this generator agree; a per-course choice from the set-up screen wins.
    const courseInstructors = resolveCourseInstructors(onGroundTemplates, courseChoices);
    const templateInstructorMap = new Map<string, string[]>();
    for (const t of onGroundTemplates) {
      const courseKey2 = `${t.course_code}|${t.course_name}|${t.duration_type}`;
      const groupId = courseGroupIds.get(courseKey2);
      if (groupId) {
        templateInstructorMap.set(groupId, courseInstructors.get(courseKey(t.course_code, t.course_name)) ?? []);
      }
    }
    // A course the person explicitly set to "nobody" must not fall back to the wizard-wide list.
    const explicitNobody = new Set(
      courseChoices.filter(c => c.instructor_ids.length === 0).map(c => courseKey(c.course_code, c.course_name))
    );
    const nobodyGroupIds = new Set<string>();
    for (const t of onGroundTemplates) {
      const groupId = courseGroupIds.get(`${t.course_code}|${t.course_name}|${t.duration_type}`);
      if (groupId && explicitNobody.has(courseKey(t.course_code, t.course_name))) nobodyGroupIds.add(groupId);
    }

    if (allCreated.length > 0) {
      const instructorAssignments: { schedule_block_id: string; instructor_id: string; role: string }[] = [];

      for (const block of allCreated) {
        const blockId = (block as { id: string }).id;
        const blockGroupId = (block as { recurring_group_id?: string }).recurring_group_id;

        // Use per-template instructors if available, otherwise fall back to global wizard selection
        const tplInstructors = blockGroupId ? (templateInstructorMap.get(blockGroupId) || []) : [];
        const effectiveInstructors = tplInstructors.length > 0
          ? tplInstructors
          : (blockGroupId && nobodyGroupIds.has(blockGroupId) ? [] : globalInstructorIds);

        for (const instId of effectiveInstructors) {
          instructorAssignments.push({
            schedule_block_id: blockId,
            instructor_id: instId,
            role: 'primary',
          });
        }
      }

      // Insert in batches
      for (let i = 0; i < instructorAssignments.length; i += 100) {
        const batch = instructorAssignments.slice(i, i + 100);
        await supabase
          .from('pmi_block_instructors')
          .insert(batch);
      }
    }

    // 6. Optionally apply lab template
    let labResult: { created_count: number; errors?: string[]; warnings?: string[] } | null = null;

    if (load_lab_template && cohort_id) {
      try {
        // Determine which lab template to use
        const semNum = semester_number || 1;

        let labTemplateQuery = supabase
          .from('lab_day_templates')
          .select(`
            id, name, description, week_number, day_number, category,
            instructor_count, is_anchor, anchor_type, requires_review, review_notes,
            stations:lab_template_stations(
              id, sort_order, station_type, station_name, skills, scenario_id,
              scenario_title, difficulty, notes, metadata
            )
          `)
          .eq('program', program_type)
          .eq('semester', semNum)
          .order('week_number', { ascending: true });

        // If a specific template ID is provided, filter to that template's program/semester set
        if (lab_template_id) {
          // First get the template to find its program/semester
          const { data: specificTpl } = await supabase
            .from('lab_day_templates')
            .select('program, semester')
            .eq('id', lab_template_id)
            .single();

          if (specificTpl) {
            labTemplateQuery = supabase
              .from('lab_day_templates')
              .select(`
                id, name, description, week_number, day_number, category,
                instructor_count, is_anchor, anchor_type, requires_review, review_notes,
                stations:lab_template_stations(
                  id, sort_order, station_type, station_name, skills, scenario_id,
                  scenario_title, difficulty, notes, metadata
                )
              `)
              .eq('program', specificTpl.program)
              .eq('semester', specificTpl.semester)
              .order('week_number', { ascending: true });
          }
        }

        const { data: labTemplates, error: labTplError } = await labTemplateQuery;

        if (labTplError) {
          console.error('Error fetching lab templates:', labTplError);
        } else if (labTemplates && labTemplates.length > 0) {
          // Sort by week_number, day_number
          const sortedLab = [...labTemplates].sort((a, b) => {
            const weekDiff = (a.week_number || 1) - (b.week_number || 1);
            return weekDiff !== 0 ? weekDiff : (a.day_number || 1) - (b.day_number || 1);
          });

          const labErrors: string[] = [];
          const labWarnings: string[] = [];
          let labCreated = 0;

          // Determine which day_numbers should get lab days based on lab_day_index setting
          const effectiveLabDayIndex = lab_day_index || 'day2';
          const allowedDayNumbers = new Set<number>();
          if (effectiveLabDayIndex === 'day1') allowedDayNumbers.add(1);
          else if (effectiveLabDayIndex === 'day2') allowedDayNumbers.add(2);
          else if (effectiveLabDayIndex === 'both') { allowedDayNumbers.add(1); allowedDayNumbers.add(2); }
          // 'none' leaves allowedDayNumbers empty — skip all lab day creation

          // Build set of weekdays that ALREADY carry a 'lab' block_type in
          // the schedule we just generated, so we can warn when a
          // requested allowedDayNumber maps to a non-lab weekday (e.g.
          // EMT G5 schedule has lab on Wed only, but the operator
          // requested lab_day_index='both' so day_mapping Day1=Mon
          // would also produce Monday lab_days — that's wrong, Monday
          // is lecture-only).
          // This is a SOFT warning, not a block — operators sometimes
          // intentionally create off-schedule lab_days (e.g. orientation,
          // field trips). The warning surfaces in the API response so
          // the wizard UI can prompt for confirmation.
          const labWeekdays = new Set<number>();
          for (const b of allCreated as Array<{ day_of_week?: number; block_type?: string }>) {
            if (b.block_type === 'lab' && typeof b.day_of_week === 'number') {
              labWeekdays.add(b.day_of_week);
            }
          }
          for (const dn of allowedDayNumbers) {
            const wd = dayIndexToWeekday[dn];
            if (wd !== undefined && labWeekdays.size > 0 && !labWeekdays.has(wd)) {
              const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
              labWarnings.push(
                `Day ${dn} maps to ${DOW[wd]}, but this cohort's schedule has 'lab' blocks only on ${[...labWeekdays].sort().map(d => DOW[d]).join(', ')}. ${DOW[wd]} lab_days will be created anyway because lab_day_index='${effectiveLabDayIndex}' was selected — verify this is intentional (e.g. cross-program rotation, field trip).`
              );
            }
          }

          for (const tpl of sortedLab) {
            const weekNum = tpl.week_number || 1;
            const dayNum = tpl.day_number || 1;

            // Skip lab days for day_numbers not matching the lab_day_index setting
            if (!allowedDayNumbers.has(dayNum)) continue;

            // Calculate date: find the day_index from day_number
            // Day 1 → mapped to first class day, Day 2 → second class day
            const mappedWeekday = weekNum === 1 && week1MapRaw ? week1IndexToWeekday[dayNum] : dayIndexToWeekday[dayNum];
            if (mappedWeekday === undefined) continue;

            const firstDate = findFirstOccurrence(semesterStart, mappedWeekday);
            // Same calendar-week rule as the class days (equals weekNum - 1 when no ranges are passed).
            const labOffset = weekOffsets[weekNum] ?? weekNum - 1;
            const labDate = addDays(firstDate, labOffset * 7);
            const labDateStr = formatDate(labDate);
            if (noClassRangeFor(labDateStr, noClassRanges)) continue; // no-class date: no lab day

            const displayTitle = tpl.name || `Week ${weekNum} Day ${dayNum}`;

            // Create the lab day
            const { data: labDay, error: labDayError } = await supabase
              .from('lab_days')
              .insert({
                cohort_id,
                date: labDateStr,
                title: displayTitle,
                semester: semNum,
                week_number: weekNum,
                day_number: dayNum,
                notes: tpl.description || null,
                source_template_id: tpl.id,
              })
              .select('id')
              .single();

            if (labDayError) {
              labErrors.push(`W${weekNum}D${dayNum}: ${labDayError.message}`);
              continue;
            }

            labCreated++;

            // Link matching lab schedule blocks to this lab day
            // Find blocks with block_type='lab' on the same date
            if (labDay) {
              const matchingBlocks = allCreated.filter(b => {
                const blk = b as { date?: string; block_type?: string };
                return blk.date === labDateStr && blk.block_type === 'lab';
              });
              for (const mb of matchingBlocks) {
                const blockId = (mb as { id: string }).id;
                await supabase
                  .from('pmi_schedule_blocks')
                  .update({ linked_lab_day_id: labDay.id })
                  .eq('id', blockId);
              }
            }

            // Create stations
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const tplStations = (tpl as Record<string, unknown>).stations as Array<any> | undefined;
            if (tplStations && tplStations.length > 0 && labDay) {
              const stationsToInsert = tplStations.map((s: {
                sort_order?: number; station_type?: string; station_name?: string;
                scenario_id?: string; notes?: string; metadata?: Record<string, unknown>;
              }) => ({
                lab_day_id: labDay.id,
                station_number: s.sort_order || 1,
                station_type: s.station_type || 'scenario',
                scenario_id: s.scenario_id || null,
                custom_title: s.station_name || null,
                documentation_required: false,
                platinum_required: false,
                station_notes: s.notes || null,
                metadata: s.metadata && Object.keys(s.metadata).length > 0 ? s.metadata : {},
              }));

              const { error: stationsError } = await supabase
                .from('lab_stations')
                .insert(stationsToInsert);

              if (stationsError) {
                labErrors.push(`W${weekNum}D${dayNum} stations: ${stationsError.message}`);
              }
            }
          }

          labResult = {
            created_count: labCreated,
            errors: labErrors.length > 0 ? labErrors : undefined,
            warnings: labWarnings.length > 0 ? labWarnings : undefined,
          };
        }
      } catch (labErr) {
        console.error('Lab template application error:', labErr);
        labResult = { created_count: 0, errors: ['Failed to apply lab template'] };
      }
    }

    return NextResponse.json({
      blocks: allCreated,
      online_courses: onlineTemplates.map(t => ({
        course_code: t.course_code,
        course_name: t.course_name,
        duration_type: t.duration_type,
        notes: t.notes,
      })),
      generated_count: allCreated.length,
      online_count: onlineTemplates.length,
      lab_template: labResult,
      // Auto-detect summary — same shape as dry_run so the wizard
      // can show a confirmation toast like "Generated 75 blocks
      // (50 in Spring 2026, 25 in Summer 2026)".
      breakdown,
      unmapped_count: unmappedDates.size,
      unmapped_dates: unmappedDateList,
      not_created: notCreated,
      skipped_weeks: skippedWeeks,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    const detail = (err as { details?: string })?.details || '';
    console.error('Generate semester error:', { message, detail, err });
    return NextResponse.json({
      error: message,
      detail: detail || undefined,
    }, { status: 500 });
  }
}
