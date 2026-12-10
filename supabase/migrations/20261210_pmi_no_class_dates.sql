-- BUILD B (Set up a semester): school-wide no-class date ranges (winter break, spring break, closures).
-- Additive only, new empty table. NOT applied by Code: Claude AI reads this SQL and applies it.
-- Nothing is written to it by the build; the first rows come from an admin typing them on /admin/semester-setup.
-- "Remove" on the page archives (is_active = false); rows are never hard-deleted by the app.
CREATE TABLE IF NOT EXISTS public.pmi_no_class_dates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  start_date date NOT NULL,
  end_date date NOT NULL,
  label text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pmi_no_class_dates_range_ok CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_pmi_no_class_dates_active_dates
  ON public.pmi_no_class_dates (is_active, start_date, end_date);
ALTER TABLE public.pmi_no_class_dates ENABLE ROW LEVEL SECURITY; -- no policies: service-role API route only

-- ROLLBACK: DROP TABLE IF EXISTS public.pmi_no_class_dates; (new table, empty until an admin types the first range)
