-- BUILD D (Set up a semester): yearly school holidays stored as RULES, plus one-year adjustments.
-- Additive only, two new empty tables. NOT applied by Code: Claude AI reads this SQL, applies it,
-- and seeds Ben's eight holidays (New Year's Day, MLK Jr Day, Memorial Day, Independence Day,
-- Labor Day, Thanksgiving, Day After Thanksgiving, Christmas Day) from his printed sheet.
-- Suggested seed rules (Thanksgiving + the day after can be one rule with include_next_day = true):
--   fixed 1/1, 3rd Monday of January, last Monday of May, fixed 7/4, 1st Monday of September,
--   4th Thursday of November (+ next day), fixed 12/25.
-- The app archives (is_active = false); it never hard-deletes a rule or an adjustment.

CREATE TABLE IF NOT EXISTS public.pmi_holiday_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL,
  rule_type text NOT NULL CHECK (rule_type IN ('fixed', 'nth_weekday', 'last_weekday')),
  month smallint NOT NULL CHECK (month BETWEEN 1 AND 12),
  day smallint CHECK (day BETWEEN 1 AND 31),               -- fixed
  weekday smallint CHECK (weekday BETWEEN 0 AND 6),        -- nth_weekday / last_weekday, 0 = Sunday
  nth smallint CHECK (nth BETWEEN 1 AND 5),                -- nth_weekday
  include_next_day boolean NOT NULL DEFAULT false,         -- "and the next day"
  is_active boolean NOT NULL DEFAULT true,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pmi_holiday_rules_shape_ok CHECK (
    (rule_type = 'fixed' AND day IS NOT NULL) OR
    (rule_type = 'nth_weekday' AND weekday IS NOT NULL AND nth IS NOT NULL) OR
    (rule_type = 'last_weekday' AND weekday IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_pmi_holiday_rules_active ON public.pmi_holiday_rules (is_active, month);
ALTER TABLE public.pmi_holiday_rules ENABLE ROW LEVEL SECURITY; -- no policies: service-role API route only

CREATE TABLE IF NOT EXISTS public.pmi_holiday_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id uuid NOT NULL REFERENCES public.pmi_holiday_rules(id),
  year integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  part text NOT NULL DEFAULT 'day' CHECK (part IN ('day', 'next_day')),
  action text NOT NULL CHECK (action IN ('off', 'move')),
  moved_to date,
  note text,
  is_active boolean NOT NULL DEFAULT true,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pmi_holiday_adjustments_move_ok CHECK (action <> 'move' OR moved_to IS NOT NULL)
);
-- One live adjustment per holiday part per year.
CREATE UNIQUE INDEX IF NOT EXISTS uq_pmi_holiday_adjustments_live
  ON public.pmi_holiday_adjustments (rule_id, year, part) WHERE is_active;
ALTER TABLE public.pmi_holiday_adjustments ENABLE ROW LEVEL SECURITY; -- no policies: service-role API route only

-- ROLLBACK: DROP TABLE IF EXISTS public.pmi_holiday_adjustments; DROP TABLE IF EXISTS public.pmi_holiday_rules; (new tables, empty until Claude AI seeds the rules)
