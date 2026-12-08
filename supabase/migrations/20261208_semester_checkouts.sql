-- End-of-semester check-out ticks (page /clinical/semester-checkout). Additive only.
-- ALREADY APPLIED to production by Claude AI on 2026-12-08 11:35 AM Pacific as migration
-- "semester_checkouts_table" (0 rows, RLS on, no policies: reached only through the API route
-- with the service role). This file records the same SQL in the repo; IF NOT EXISTS makes a re-run a no-op.
-- Rae's Complio / mCE ticks are NOT stored here: they are read live from student_compliance_docs.
CREATE TABLE IF NOT EXISTS public.semester_checkouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students(id),
  cohort_id uuid NOT NULL REFERENCES public.cohorts(id),
  semester integer NOT NULL,
  platinum_confirmed boolean NOT NULL DEFAULT false,
  platinum_by uuid REFERENCES public.lab_users(id),
  platinum_at timestamptz,
  paperwork_confirmed boolean NOT NULL DEFAULT false,
  paperwork_by uuid REFERENCES public.lab_users(id),
  paperwork_at timestamptz,
  grades_passing boolean NOT NULL DEFAULT false,
  grades_by uuid REFERENCES public.lab_users(id),
  grades_at timestamptz,
  released boolean NOT NULL DEFAULT false,
  released_by uuid REFERENCES public.lab_users(id),
  released_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, cohort_id, semester)
);
ALTER TABLE public.semester_checkouts ENABLE ROW LEVEL SECURITY;

-- Change 1 (2026-12-08): picked courses per group + semester, and one Pass tick per course.
-- NOT applied by Code: Claude AI applies these two tables before the merge.
CREATE TABLE IF NOT EXISTS public.semester_checkout_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cohort_id uuid NOT NULL REFERENCES public.cohorts(id),
  semester integer NOT NULL,
  course_codes text[] NOT NULL DEFAULT '{}',
  updated_by uuid REFERENCES public.lab_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT semester_checkout_settings_cohort_semester_key UNIQUE (cohort_id, semester)
);
ALTER TABLE public.semester_checkout_settings ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.semester_checkout_courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students(id),
  cohort_id uuid NOT NULL REFERENCES public.cohorts(id),
  semester integer NOT NULL,
  course_code text NOT NULL,
  passed boolean NOT NULL DEFAULT false,
  marked_by uuid REFERENCES public.lab_users(id) ON DELETE SET NULL,
  marked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT semester_checkout_courses_key UNIQUE (student_id, cohort_id, semester, course_code)
);
CREATE INDEX IF NOT EXISTS idx_semester_checkout_courses_cohort_semester
  ON public.semester_checkout_courses (cohort_id, semester);
ALTER TABLE public.semester_checkout_courses ENABLE ROW LEVEL SECURITY;

-- ROLLBACK: DROP TABLE IF EXISTS public.semester_checkouts;  (only safe while it holds no real ticks; take a --backup first otherwise)
-- ROLLBACK (change 1): DROP TABLE IF EXISTS public.semester_checkout_courses; DROP TABLE IF EXISTS public.semester_checkout_settings;  (take a --backup first if they hold real ticks)

-- Added 2026-12-08 by Claude AI (already applied in the database; idempotent record):
ALTER TABLE public.semester_checkouts ADD COLUMN IF NOT EXISTS paperwork_confirmed boolean NOT NULL DEFAULT false;
ALTER TABLE public.semester_checkouts ADD COLUMN IF NOT EXISTS paperwork_by uuid REFERENCES public.lab_users(id) ON DELETE SET NULL;
ALTER TABLE public.semester_checkouts ADD COLUMN IF NOT EXISTS paperwork_at timestamptz;
-- ROLLBACK: ALTER TABLE public.semester_checkouts DROP COLUMN IF EXISTS paperwork_confirmed, DROP COLUMN IF EXISTS paperwork_by, DROP COLUMN IF EXISTS paperwork_at;
