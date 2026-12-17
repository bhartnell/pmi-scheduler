-- CHANGE A SEMESTER (2026-12-17): additive. One all-or-nothing function that MOVES one group's not-started
-- draft semester onto new class days / new dates, in place. Nothing is inserted or deleted: matched class
-- blocks get a new date + weekday; a lab day FOLLOWS ITS LINKED BLOCK (pmi_schedule_blocks.linked_lab_day_id): it gets the
-- new date of the block that points at it; a block that lands on a no-class day is cancelled with a "not held" note
-- (precedent: lib/course-day-class-hold.ts; this function's note ends '(was draft; set by Change a semester)' so only
-- its own notes are ever restored), and the lab day its block points at is archived on that date (is_archived). Instructors, stations, lab links and recurring groups are untouched.
--
-- p_plan (jsonb) is built by the route from the same pure helpers the generator uses (lib/semester-change-plan.ts):
--   { "old_week1": {"<weekday>": <day_index>}, "old_later": {"<weekday>": <day_index>},
--     "cells": [{"week":1,"day_index":1,"date":"YYYY-MM-DD","dow":1,"hold":null | "<no-class label>"}],
--     "old_class_days": [2,3] (the days the page saw saved; a stale page is refused), "new_class_days": [1,2], "first_day": "YYYY-MM-DD", "last_day": "YYYY-MM-DD",
--     "own_dates": true|false, "record_only": true|false }
-- A block is matched to a cell by (week_number, day index); the day index comes from the OLD weekday through
-- old_week1 (week 1) or old_later (later weeks). No match => the row "stays" and is listed, never moved.
-- A lab day with no block pointing at it stays and is listed; two blocks that point at one lab day and disagree on
-- where it goes are refused. Lab dates move ONE AT A TIME in an order that is always free (the unique index on
-- date + cohort + section is checked row by row).
--
-- p_dry = true (the default) writes NOTHING and returns every row it would change (id, old date, new date,
-- action) plus every refusal. Safe to call from SQL. Refusals (any one stops the whole write): semester has
-- started; a block is not draft/cancelled; any calendar mapping on the blocks, their recurring groups or the lab
-- days; any lab day to change has attendance, sign-ups, roles, check-offs, a timer state or any row in any other
-- table with a lab_day_id column (stations excepted: they stay attached); a new lab date collides with another
-- lab day's date AFTER the move (a lab day that is itself moving does not block its old date); another change running for the same group + term.
-- Undo: before writing, a COPY of each row about to change (blocks, lab days, program schedule, own-dates row,
-- stage row, cohort) goes into deleted_records_archive (migration 20261104) under one batch_id, source
-- 'change_semester_dates'. Nothing is deleted; no lab_timer_state write (read only).

CREATE OR REPLACE FUNCTION change_semester_dates(
  p_cohort_id uuid, p_semester_id uuid, p_stage_number int, p_plan jsonb, p_by text, p_dry boolean DEFAULT true
) RETURNS jsonb LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
DECLARE
  v_batch uuid := gen_random_uuid();
  v_today date := (now() AT TIME ZONE 'America/Los_Angeles')::date;
  v_record_only boolean := coalesce((p_plan->>'record_only')::boolean, false);
  v_own boolean := coalesce((p_plan->>'own_dates')::boolean, false);
  v_first date; v_last date;
  v_sched_id uuid; v_old_start date; v_old_end date;
  v_ref text[] := '{}';
  v_cnt int; t record;
  v_block_ids text[]; v_group_ids text[]; v_lab_ids text[];
  v_changes jsonb; v_stays jsonb; v_missing int := 0; v_counts jsonb;
  v_ok boolean;
  v_lid uuid; v_nd date; v_act text;
BEGIN
  IF p_cohort_id IS NULL OR p_semester_id IS NULL OR p_stage_number IS NULL OR p_stage_number < 1 THEN
    RAISE EXCEPTION 'cohort, term and a semester number of 1 or more are required';
  END IF;
  IF p_plan IS NULL OR p_plan->>'first_day' IS NULL OR p_plan->>'last_day' IS NULL THEN
    RAISE EXCEPTION 'plan needs first_day and last_day';
  END IF;
  v_first := (p_plan->>'first_day')::date; v_last := (p_plan->>'last_day')::date;
  IF v_last < v_first THEN RAISE EXCEPTION 'last_day is before first_day'; END IF;
  IF NOT v_record_only AND (jsonb_typeof(p_plan->'cells') IS DISTINCT FROM 'array' OR jsonb_array_length(p_plan->'cells') = 0) THEN
    RAISE EXCEPTION 'plan has no cells';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM cohorts WHERE id = p_cohort_id) THEN RAISE EXCEPTION 'cohort not found'; END IF;

  IF NOT pg_try_advisory_xact_lock(hashtext('change_semester_dates:' || p_cohort_id::text || ':' || p_semester_id::text)) THEN
    RETURN jsonb_build_object('ok', false, 'dry_run', p_dry, 'refusals',
      jsonb_build_array('Another change is already running for this group and term. Nothing was written.'));
  END IF;

  CREATE TEMP TABLE IF NOT EXISTS _chg(
    tbl text, id uuid, old_date date, new_date date, old_dow int, new_dow int,
    action text, note text, label text, week int, was_status text, done boolean DEFAULT false, conflict boolean DEFAULT false
  ) ON COMMIT DROP;
  TRUNCATE _chg;

  SELECT id INTO v_sched_id FROM pmi_program_schedules
    WHERE cohort_id = p_cohort_id AND semester_id = p_semester_id AND is_active IS NOT FALSE
    ORDER BY created_at LIMIT 1;
  IF v_record_only AND v_sched_id IS NOT NULL AND EXISTS (SELECT 1 FROM pmi_schedule_blocks WHERE program_schedule_id = v_sched_id) THEN
    v_ref := v_ref || 'This term has class days, so it cannot be saved as a record-only semester. Nothing was written.'::text;
  END IF;
  IF NOT v_record_only AND v_sched_id IS NULL THEN
    v_ref := v_ref || 'This group has no class days saved for this term, so there is nothing to move. Nothing was written.'::text;
  END IF;

  IF NOT v_record_only AND v_sched_id IS NOT NULL THEN
    -- Class blocks: match by (week_number, day index of the OLD weekday).
    INSERT INTO _chg(tbl, id, old_date, new_date, old_dow, new_dow, action, note, label, week, was_status)
    SELECT 'pmi_schedule_blocks', b.id, b.date, c.date, b.day_of_week, c.dow,
      CASE WHEN c.date IS NULL THEN 'stays'
           WHEN c.hold IS NOT NULL AND b.status = 'cancelled' THEN 'move'
           WHEN c.hold IS NOT NULL THEN 'move_cancel'
           WHEN b.status = 'cancelled' AND b.content_notes ~ 'not held: [^\n]* \(was draft; set by Change a semester\)\s*$' THEN 'move_restore'
           ELSE 'move' END,
      c.hold, coalesce(b.course_name, b.title), b.week_number, coalesce(b.status, 'draft')
    FROM pmi_schedule_blocks b
    LEFT JOIN LATERAL (
      SELECT (x->>'date')::date AS date, (x->>'dow')::int AS dow, x->>'hold' AS hold
      FROM jsonb_array_elements(p_plan->'cells') x
      WHERE (x->>'week')::int = b.week_number
        AND (x->>'day_index')::int = ((CASE WHEN b.week_number = 1 THEN p_plan->'old_week1' ELSE p_plan->'old_later' END) ->> b.day_of_week::text)::int
      LIMIT 1
    ) c ON true
    WHERE b.program_schedule_id = v_sched_id;

    -- Lab days for this group + semester number FOLLOW THEIR LINKED BLOCK (linked_lab_day_id): the lab day gets the new
    -- date of the block that points at it. Block lands on a no-class day => the lab day is archived on that date. No
    -- block points at it, or its block stays => it stays and is listed. Two blocks that disagree => refused below.
    INSERT INTO _chg(tbl, id, old_date, new_date, old_dow, new_dow, action, note, label, week, was_status, conflict)
    SELECT 'lab_days', l.id, l.date, p.new_date, NULL, p.new_dow,
      CASE WHEN p.n IS NULL OR p.n = 0 OR p.kinds > 1 OR p.cat = 'stays' THEN 'stays'
           WHEN p.cat = 'archive' THEN 'archive' ELSE 'move' END,
      p.note, coalesce(l.title, 'Lab day'), l.week_number, NULL, coalesce(p.kinds, 0) > 1
    FROM lab_days l
    LEFT JOIN LATERAL (
      SELECT count(*) AS n,
             count(DISTINCT (CASE WHEN bc.action = 'stays' THEN 'stays' WHEN bc.note IS NOT NULL THEN 'archive' ELSE 'move' END
                             || ':' || coalesce(bc.new_date::text, ''))) AS kinds,
             min(CASE WHEN bc.action = 'stays' THEN 'stays' WHEN bc.note IS NOT NULL THEN 'archive' ELSE 'move' END) AS cat,
             min(bc.new_date) AS new_date, min(bc.new_dow) AS new_dow, min(bc.note) AS note
      FROM pmi_schedule_blocks pb
      JOIN _chg bc ON bc.tbl = 'pmi_schedule_blocks' AND bc.id = pb.id
      WHERE pb.linked_lab_day_id = l.id
    ) p ON true
    WHERE l.cohort_id = p_cohort_id AND l.semester = p_stage_number AND coalesce(l.is_archived, false) = false;

    -- Plan days that have no class block at all (informational; this function never inserts).
    SELECT count(*) INTO v_missing
    FROM jsonb_array_elements(p_plan->'cells') x
    WHERE x->>'hold' IS NULL AND NOT EXISTS (
      SELECT 1 FROM _chg WHERE tbl = 'pmi_schedule_blocks' AND new_date = (x->>'date')::date);
  END IF;

  -- ===== Refusals (any one stops everything) =====
  SELECT min(d) INTO v_old_start FROM (
    SELECT min(date) AS d FROM pmi_schedule_blocks WHERE program_schedule_id = v_sched_id AND coalesce(status, 'draft') <> 'cancelled'
    UNION ALL SELECT min(start_date) FROM cohort_semester_stages WHERE cohort_id = p_cohort_id AND semester_id = p_semester_id AND stage_number = p_stage_number
    UNION ALL SELECT min(start_date) FROM cohort_semester_overrides WHERE cohort_id = p_cohort_id AND semester_id = p_semester_id
  ) s;
  IF v_old_start IS NOT NULL AND v_old_start <= v_today THEN
    v_ref := v_ref || format('This semester has already started (first day %s, today is %s in Pacific time), so it cannot be changed here.', v_old_start, v_today);
  END IF;
  IF v_sched_id IS NOT NULL AND NOT v_record_only AND p_plan ? 'old_class_days' THEN
    -- Stale-page guard: the plan was worked out against the class days that were saved when the page looked.
    -- If they are different now (a second press, another person), nothing is matched against old weekdays.
    IF (SELECT array(SELECT DISTINCT d FROM unnest((SELECT class_days FROM pmi_program_schedules WHERE id = v_sched_id)) d ORDER BY d))
       IS DISTINCT FROM (SELECT array(SELECT DISTINCT (x)::int FROM jsonb_array_elements_text(p_plan->'old_class_days') x ORDER BY 1)) THEN
      v_ref := v_ref || 'The saved class days for this term are not what this page showed (it may already have been changed). Reload the page and look again. Nothing was written.'::text;
    END IF;
  END IF;
  IF v_sched_id IS NOT NULL THEN
    SELECT count(*) INTO v_cnt FROM pmi_schedule_blocks
      WHERE program_schedule_id = v_sched_id AND coalesce(status, 'draft') NOT IN ('draft', 'cancelled');
    IF v_cnt > 0 THEN
      v_ref := v_ref || format('%s class day(s) in this semester are published, so it cannot be changed here.', v_cnt);
    END IF;
  END IF;

  SELECT coalesce(array_agg(id::text), '{}') INTO v_block_ids FROM _chg WHERE tbl = 'pmi_schedule_blocks' AND action <> 'stays';
  SELECT coalesce(array_agg(DISTINCT b.recurring_group_id::text) FILTER (WHERE b.recurring_group_id IS NOT NULL), '{}') INTO v_group_ids
    FROM pmi_schedule_blocks b WHERE b.id::text = ANY(v_block_ids);
  SELECT coalesce(array_agg(id::text), '{}') INTO v_lab_ids FROM _chg WHERE tbl = 'lab_days' AND action <> 'stays';

  SELECT count(*) INTO v_cnt FROM google_calendar_events g
    WHERE (g.source_type = 'schedule_block' AND g.source_id = ANY(v_block_ids))
       OR (g.source_type = 'schedule_block_series' AND g.source_id = ANY(v_group_ids))
       OR g.source_id = ANY(v_lab_ids) OR g.lab_day_id::text = ANY(v_lab_ids);
  IF v_cnt > 0 THEN v_ref := v_ref || format('%s Google Calendar mapping(s) point at these class days or lab days, so nothing was changed.', v_cnt); END IF;
  SELECT count(*) INTO v_cnt FROM shared_calendar_events s
    WHERE s.block_id::text = ANY(v_block_ids) OR s.recurring_group_id::text = ANY(v_group_ids);
  IF v_cnt > 0 THEN v_ref := v_ref || format('%s shared calendar entr(ies) point at these class days, so nothing was changed.', v_cnt); END IF;

  FOR t IN
    SELECT c.table_name FROM information_schema.columns c
    JOIN information_schema.tables tb ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name AND tb.table_type = 'BASE TABLE'
    WHERE c.table_schema = 'public' AND c.column_name = 'lab_day_id'
      AND c.table_name NOT IN ('lab_stations', 'google_calendar_events', 'pmi_schedule_blocks', 'lab_days', 'deleted_records_archive')
      AND c.table_name NOT LIKE '\_backup\_%'
    ORDER BY c.table_name
  LOOP
    EXECUTE format('SELECT count(*) FROM %I WHERE lab_day_id::text = ANY($1)', t.table_name) INTO v_cnt USING v_lab_ids;
    IF v_cnt > 0 THEN
      v_ref := v_ref || format('%s row(s) in %s hang off the lab days to change (attendance, sign-ups, roles, check-offs or a timer), so nothing was changed.', v_cnt, t.table_name);
    END IF;
  END LOOP;

  SELECT count(*) INTO v_cnt FROM _chg WHERE tbl = 'lab_days' AND conflict;
  IF v_cnt > 0 THEN
    v_ref := v_ref || format('%s lab day(s) are pointed at by two class days that would land on different days, so nothing was changed.', v_cnt);
  END IF;

  -- A new lab date must not land on another lab day's date AFTER the move (same cohort + section; NULL sections compare
  -- equal). A lab day that is itself moving or being archived does not block its OLD date.
  SELECT count(*) INTO v_cnt FROM _chg c
    JOIN lab_days moving ON moving.id = c.id
    JOIN lab_days other ON other.cohort_id = moving.cohort_id AND other.section_number IS NOT DISTINCT FROM moving.section_number
      AND other.id <> moving.id
    LEFT JOIN _chg oc ON oc.tbl = 'lab_days' AND oc.id = other.id AND oc.action IN ('move', 'archive')
    WHERE c.tbl = 'lab_days' AND c.action IN ('move', 'archive') AND coalesce(oc.new_date, other.date) = c.new_date;
  IF v_cnt > 0 THEN v_ref := v_ref || format('%s new lab date(s) would land on a day that already has a lab, so nothing was changed.', v_cnt); END IF;

  v_ok := coalesce(array_length(v_ref, 1), 0) = 0;

  -- ===== Result lists (same for dry and real) =====
  SELECT coalesce(jsonb_agg(jsonb_build_object('table', tbl, 'id', id, 'label', label, 'week', week,
           'old_date', old_date, 'new_date', new_date, 'action', action, 'note', note) ORDER BY tbl, old_date, label), '[]'::jsonb)
    INTO v_changes FROM _chg WHERE action <> 'stays';
  SELECT coalesce(jsonb_agg(jsonb_build_object('table', tbl, 'id', id, 'label', label, 'week', week, 'date', old_date) ORDER BY tbl, old_date), '[]'::jsonb)
    INTO v_stays FROM _chg WHERE action = 'stays';
  SELECT coalesce(jsonb_object_agg(k, n), '{}'::jsonb) INTO v_counts FROM (
    SELECT tbl || ':' || action AS k, count(*)::int AS n FROM _chg GROUP BY tbl, action) q;

  SELECT start_date, end_date INTO v_old_start, v_old_end FROM cohort_semester_stages
    WHERE cohort_id = p_cohort_id AND semester_id = p_semester_id AND stage_number = p_stage_number;

  IF v_ok AND NOT p_dry THEN
    -- Copy first (never deletes): one batch, restorable.
    INSERT INTO deleted_records_archive(batch_id, table_name, row_data, reason, deleted_by, source)
      SELECT v_batch, 'pmi_schedule_blocks', to_jsonb(b), 'copy before change_semester_dates (row kept)', p_by, 'change_semester_dates'
      FROM pmi_schedule_blocks b WHERE b.id IN (SELECT id FROM _chg WHERE tbl = 'pmi_schedule_blocks' AND action <> 'stays');
    INSERT INTO deleted_records_archive(batch_id, table_name, row_data, reason, deleted_by, source)
      SELECT v_batch, 'lab_days', to_jsonb(l), 'copy before change_semester_dates (row kept)', p_by, 'change_semester_dates'
      FROM lab_days l WHERE l.id IN (SELECT id FROM _chg WHERE tbl = 'lab_days' AND action <> 'stays');
    INSERT INTO deleted_records_archive(batch_id, table_name, row_data, reason, deleted_by, source)
      SELECT v_batch, 'pmi_program_schedules', to_jsonb(s), 'copy before change_semester_dates (row kept)', p_by, 'change_semester_dates'
      FROM pmi_program_schedules s WHERE s.id = v_sched_id;
    INSERT INTO deleted_records_archive(batch_id, table_name, row_data, reason, deleted_by, source)
      SELECT v_batch, 'cohort_semester_overrides', to_jsonb(o), 'copy before change_semester_dates (row kept)', p_by, 'change_semester_dates'
      FROM cohort_semester_overrides o WHERE o.cohort_id = p_cohort_id AND o.semester_id = p_semester_id;
    INSERT INTO deleted_records_archive(batch_id, table_name, row_data, reason, deleted_by, source)
      SELECT v_batch, 'cohort_semester_stages', to_jsonb(g), 'copy before change_semester_dates (row kept)', p_by, 'change_semester_dates'
      FROM cohort_semester_stages g WHERE g.cohort_id = p_cohort_id AND g.semester_id = p_semester_id AND g.stage_number = p_stage_number;
    INSERT INTO deleted_records_archive(batch_id, table_name, row_data, reason, deleted_by, source)
      SELECT v_batch, 'cohorts', to_jsonb(h), 'copy before change_semester_dates (row kept)', p_by, 'change_semester_dates'
      FROM cohorts h WHERE h.id = p_cohort_id AND p_stage_number = 1;

    UPDATE pmi_schedule_blocks b SET
      date = c.new_date, day_of_week = c.new_dow,
      status = CASE c.action WHEN 'move_cancel' THEN 'cancelled' WHEN 'move_restore' THEN 'draft' ELSE b.status END,
      content_notes = CASE c.action
        WHEN 'move_cancel' THEN CASE WHEN b.content_notes IS NULL OR b.content_notes = '' THEN '' ELSE b.content_notes || E'\n' END
                                  || 'not held: ' || c.note || ' (was ' || c.was_status || '; set by Change a semester)'
        WHEN 'move_restore' THEN nullif(regexp_replace(b.content_notes, E'\n?not held: [^\n]* \\(was draft; set by Change a semester\\)\\s*$', ''), '')
        ELSE b.content_notes END,
      updated_at = now()
    FROM _chg c WHERE c.tbl = 'pmi_schedule_blocks' AND c.action <> 'stays' AND c.id = b.id;

    -- Lab dates move ONE AT A TIME, always one whose target date is free, because the unique index on
    -- (date, cohort_id, section_number) is checked row by row (a single UPDATE can hit a duplicate part-way). An archived
    -- lab day takes its new (no-class) date too, so it does not hold the date a neighbouring lab day moves onto.
    LOOP
      SELECT c.id, c.new_date, c.action INTO v_lid, v_nd, v_act FROM _chg c JOIN lab_days l ON l.id = c.id
        WHERE c.tbl = 'lab_days' AND c.action IN ('move', 'archive') AND NOT c.done
          AND NOT EXISTS (SELECT 1 FROM lab_days o WHERE o.cohort_id = l.cohort_id AND o.date = c.new_date
                            AND o.section_number IS NOT DISTINCT FROM l.section_number AND o.id <> l.id)
        ORDER BY c.old_date, c.label LIMIT 1;
      EXIT WHEN NOT FOUND;
      UPDATE lab_days SET date = v_nd, is_archived = (coalesce(is_archived, false) OR v_act = 'archive') WHERE id = v_lid;
      UPDATE _chg SET done = true WHERE tbl = 'lab_days' AND id = v_lid;
    END LOOP;
    IF EXISTS (SELECT 1 FROM _chg WHERE tbl = 'lab_days' AND action IN ('move', 'archive') AND NOT done) THEN
      RAISE EXCEPTION 'The lab days could not be moved in an order that keeps every date free. Nothing was changed.';
    END IF;
  END IF;

  IF v_ok AND NOT p_dry THEN
    IF v_sched_id IS NOT NULL AND NOT v_record_only THEN
      UPDATE pmi_program_schedules SET class_days = ARRAY(SELECT jsonb_array_elements_text(p_plan->'new_class_days')::int)
        WHERE id = v_sched_id;
    END IF;
    -- Own-dates row: update an existing one, or add one when the new dates differ from the standard term. Never deleted.
    IF EXISTS (SELECT 1 FROM cohort_semester_overrides WHERE cohort_id = p_cohort_id AND semester_id = p_semester_id) THEN
      UPDATE cohort_semester_overrides SET start_date = v_first, end_date = v_last, updated_at = now()
        WHERE cohort_id = p_cohort_id AND semester_id = p_semester_id;
    ELSIF v_own THEN
      INSERT INTO cohort_semester_overrides(cohort_id, semester_id, start_date, end_date, notes)
        VALUES (p_cohort_id, p_semester_id, v_first, v_last, 'change_semester_dates ' || v_batch::text);
    END IF;
    IF EXISTS (SELECT 1 FROM cohort_semester_stages WHERE cohort_id = p_cohort_id AND semester_id = p_semester_id AND stage_number = p_stage_number) THEN
      UPDATE cohort_semester_stages SET start_date = v_first, end_date = v_last, updated_at = now()
        WHERE cohort_id = p_cohort_id AND semester_id = p_semester_id AND stage_number = p_stage_number;
    ELSE
      INSERT INTO cohort_semester_stages(cohort_id, semester_id, stage_number, start_date, end_date, has_class_days, source, created_by)
        VALUES (p_cohort_id, p_semester_id, p_stage_number, v_first, v_last, NOT v_record_only, 'change_semester_dates', p_by);
    END IF;
    IF p_stage_number = 1 THEN
      UPDATE cohorts SET start_date = v_first WHERE id = p_cohort_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', v_ok, 'dry_run', p_dry, 'batch_id', CASE WHEN v_ok AND NOT p_dry THEN v_batch ELSE NULL END,
    'refusals', to_jsonb(v_ref), 'changes', v_changes, 'stays', v_stays, 'counts', v_counts,
    'days_without_a_block', v_missing, 'old_dates', jsonb_build_object('start', v_old_start, 'end', v_old_end),
    'new_dates', jsonb_build_object('start', v_first, 'end', v_last));
END $fn$;

REVOKE ALL ON FUNCTION change_semester_dates(uuid, uuid, int, jsonb, text, boolean) FROM PUBLIC, anon, authenticated;

-- ROLLBACK: DROP FUNCTION IF EXISTS change_semester_dates(uuid, uuid, int, jsonb, text, boolean);
-- UNDO A RUN (restore the copied rows; batch id is in the function's answer and in deleted_records_archive.batch_id):
--   UPDATE pmi_schedule_blocks b SET date = r.date, day_of_week = r.day_of_week, status = r.status, content_notes = r.content_notes
--     FROM (SELECT (jsonb_populate_record(NULL::pmi_schedule_blocks, row_data)).* FROM deleted_records_archive
--           WHERE batch_id = '<id>' AND table_name = 'pmi_schedule_blocks') r WHERE r.id = b.id;
--   UPDATE lab_days l SET date = r.date, is_archived = r.is_archived
--     FROM (SELECT (jsonb_populate_record(NULL::lab_days, row_data)).* FROM deleted_records_archive
--           WHERE batch_id = '<id>' AND table_name = 'lab_days') r WHERE r.id = l.id;
--   then the same for pmi_program_schedules (class_days), cohort_semester_overrides + cohort_semester_stages (start_date, end_date),
--   cohorts (start_date); an own-dates row the run ADDED is marked notes = 'change_semester_dates <batch>' (set it back by hand).
