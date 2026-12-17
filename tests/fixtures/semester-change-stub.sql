-- Minimal stand-ins for the live tables change_semester_dates touches (columns the function reads/writes only).
-- Used by tests/semester-change-sql.test.ts against a scratch Postgres (PGTEST_URL). Never run on a real database.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
-- The Supabase roles the migration's REVOKE names (a plain scratch Postgres does not have them).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END $$;
CREATE TABLE cohorts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), start_date date);
CREATE TABLE pmi_program_schedules (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), semester_id uuid NOT NULL, cohort_id uuid NOT NULL,
  class_days int4[] NOT NULL, is_active boolean DEFAULT true, created_at timestamptz DEFAULT now());
CREATE TABLE lab_days (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), date date NOT NULL, cohort_id uuid NOT NULL, semester int, week_number int,
  day_number int, title text, section_number int NOT NULL DEFAULT 1, is_archived boolean NOT NULL DEFAULT false, UNIQUE (date, cohort_id, section_number));
CREATE TABLE pmi_schedule_blocks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), program_schedule_id uuid, day_of_week int, date date, week_number int,
  recurring_group_id uuid, linked_lab_day_id uuid, status text DEFAULT 'draft', course_name text, title text, content_notes text,
  semester_id uuid NOT NULL, updated_at timestamptz DEFAULT now());
CREATE TABLE lab_stations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lab_day_id uuid REFERENCES lab_days(id));
CREATE TABLE lab_timer_state (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lab_day_id uuid REFERENCES lab_days(id));
CREATE TABLE student_lab_signups (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lab_day_id uuid REFERENCES lab_days(id));
CREATE TABLE cohort_semester_overrides (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), cohort_id uuid NOT NULL, semester_id uuid NOT NULL,
  start_date date NOT NULL, end_date date NOT NULL, notes text, updated_at timestamptz DEFAULT now());
CREATE TABLE cohort_semester_stages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), cohort_id uuid NOT NULL, semester_id uuid NOT NULL,
  stage_number int NOT NULL, start_date date NOT NULL, end_date date NOT NULL, has_class_days boolean NOT NULL DEFAULT true, source text,
  created_by text, updated_at timestamptz DEFAULT now());
CREATE TABLE google_calendar_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_type text NOT NULL, source_id text NOT NULL, lab_day_id uuid);
CREATE TABLE shared_calendar_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), block_id uuid REFERENCES pmi_schedule_blocks(id) ON DELETE CASCADE, recurring_group_id uuid);
CREATE TABLE deleted_records_archive (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), batch_id uuid NOT NULL, table_name text NOT NULL, row_data jsonb NOT NULL,
  reason text, deleted_by text, source text NOT NULL, deleted_at timestamptz NOT NULL DEFAULT now());
