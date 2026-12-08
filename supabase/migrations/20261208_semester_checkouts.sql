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

-- ROLLBACK: DROP TABLE IF EXISTS public.semester_checkouts;  (only safe while it holds no real ticks; take a --backup first otherwise)
