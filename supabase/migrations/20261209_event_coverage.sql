-- COVERAGE 1/4: store "needs coverage" requests for a class or lab an instructor teaches. Additive only.
-- NOT applied by Code: Claude AI applies this table (additive schema) before/with the merge.
-- No UI, no instructor swap, no calendar sync in this migration (children 2/4 - 4/4).
CREATE TABLE IF NOT EXISTS public.event_coverage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type text NOT NULL CHECK (source_type IN ('planner_block', 'lab_day')),
  source_id uuid NOT NULL,
  event_date date NOT NULL,
  requested_by uuid NOT NULL REFERENCES public.lab_users(id),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'covered', 'cancelled')),
  covered_by uuid REFERENCES public.lab_users(id) ON DELETE SET NULL,
  covered_at timestamptz,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- One open request per event occurrence (a recurring class has one block id, so date is part of the key).
CREATE UNIQUE INDEX IF NOT EXISTS event_coverage_one_open_per_event
  ON public.event_coverage (source_type, source_id, event_date) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_event_coverage_status_date ON public.event_coverage (status, event_date);
CREATE INDEX IF NOT EXISTS idx_event_coverage_requested_by ON public.event_coverage (requested_by);
ALTER TABLE public.event_coverage ENABLE ROW LEVEL SECURITY; -- no policies: service-role API only

-- ROLLBACK: DROP TABLE IF EXISTS public.event_coverage; (new table, empty until 2/4 ships UI)
