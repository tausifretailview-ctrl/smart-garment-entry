-- SQL 81 — Calendar - Planner phase 3 (Nov 2026): repeating entries.
--
-- Needs SQL 80 (planner_entries). Safe to run more than once.
--
-- An entry can repeat every N days / weeks / months / years, optionally until a date. Only one
-- occurrence of a repeat is a real row at a time: when it is marked done (or skipped, i.e.
-- cancelled) the database adds the next one. The calendar shows the later dates faded.
-- * repeat_unit: day | week | month | year (NULL = does not repeat)
-- * repeat_every: every 1, 2, 3 … units
-- * repeat_until: last date it may repeat on (NULL = no end)
-- * repeat_anchor: the date the repeat counts from (a "31st of every month" stays on the month's
--   last day in short months and goes back to the 31st after). Set from the entry's date when the
--   repeat or the date is changed by hand.
-- * series_id: the same for every occurrence of one repeat
-- * repeat_from: the occurrence this one was made from (undo of "done" removes it again if it
--   was not touched)
-- Next date: the first date of the repeat after the current one. A missed payment (collection,
-- cheque, supplier payment) still comes one by one; a missed task or note starts again from today
-- (India date), so a daily task left for a week does not leave seven red copies.

ALTER TABLE public.planner_entries
  ADD COLUMN IF NOT EXISTS repeat_unit text,
  ADD COLUMN IF NOT EXISTS repeat_every integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS repeat_until date,
  ADD COLUMN IF NOT EXISTS repeat_anchor date,
  ADD COLUMN IF NOT EXISTS series_id uuid,
  ADD COLUMN IF NOT EXISTS repeat_from uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'planner_entries_repeat_unit_check') THEN
    ALTER TABLE public.planner_entries
      ADD CONSTRAINT planner_entries_repeat_unit_check
      CHECK (repeat_unit IS NULL OR repeat_unit IN ('day', 'week', 'month', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'planner_entries_repeat_every_check') THEN
    ALTER TABLE public.planner_entries
      ADD CONSTRAINT planner_entries_repeat_every_check
      CHECK (repeat_every BETWEEN 1 AND 99);
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS planner_entries_series_idx
  ON public.planner_entries (series_id, entry_date)
  WHERE series_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS planner_entries_repeat_from_idx
  ON public.planner_entries (repeat_from)
  WHERE repeat_from IS NOT NULL;

-- First date of the repeat after `after_date` and on or after `not_before`; NULL past `until_date`.
CREATE OR REPLACE FUNCTION public.planner_next_repeat_date(
  anchor date,
  after_date date,
  unit text,
  every integer,
  until_date date,
  not_before date
)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  target date := greatest(after_date + 1, coalesce(not_before, after_date + 1));
  step integer := greatest(1, coalesce(every, 1));
  k integer;
  candidate date;
BEGIN
  IF anchor IS NULL OR unit IS NULL THEN
    RETURN NULL;
  END IF;
  IF unit IN ('day', 'week') THEN
    IF unit = 'week' THEN
      step := step * 7;
    END IF;
    -- Smallest k >= 1 with anchor + k * step >= target.
    k := greatest(1, ceil((target - anchor)::numeric / step)::integer);
    candidate := anchor + k * step;
  ELSIF unit IN ('month', 'year') THEN
    IF unit = 'year' THEN
      step := step * 12;
    END IF;
    k := greatest(1, floor(((extract(year FROM target) - extract(year FROM anchor)) * 12
      + extract(month FROM target) - extract(month FROM anchor)) / step)::integer - 1);
    LOOP
      candidate := (anchor + make_interval(months => k * step))::date;
      EXIT WHEN candidate >= target;
      k := k + 1;
    END LOOP;
  ELSE
    RETURN NULL;
  END IF;
  IF until_date IS NOT NULL AND candidate > until_date THEN
    RETURN NULL;
  END IF;
  RETURN candidate;
END;
$$;

-- SQL 80's touch trigger, plus: a repeating entry gets its series id and the date it counts from.
CREATE OR REPLACE FUNCTION public.planner_entries_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.status = 'done' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'done') THEN
    NEW.done_at := coalesce(NEW.done_at, now());
    NEW.done_by := coalesce(NEW.done_by, auth.uid());
  ELSIF NEW.status <> 'done' THEN
    NEW.done_at := NULL;
    NEW.done_by := NULL;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    -- The shop and the author of an entry do not change.
    NEW.organization_id := OLD.organization_id;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
  END IF;
  IF NEW.repeat_unit IS NOT NULL THEN
    NEW.series_id := coalesce(NEW.series_id, NEW.id);
    IF TG_OP = 'INSERT' THEN
      NEW.repeat_anchor := coalesce(NEW.repeat_anchor, NEW.entry_date);
    ELSIF NEW.repeat_anchor IS NULL
      OR NEW.entry_date IS DISTINCT FROM OLD.entry_date
      OR NEW.repeat_unit IS DISTINCT FROM OLD.repeat_unit
      OR NEW.repeat_every IS DISTINCT FROM OLD.repeat_every THEN
      -- Changed by hand: the repeat now counts from this date.
      NEW.repeat_anchor := NEW.entry_date;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Done / skipped → add the next occurrence. Back to pending → take back the one it made, if untouched.
CREATE OR REPLACE FUNCTION public.planner_entries_repeat()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  next_date date;
  skip_missed boolean;
BEGIN
  IF NEW.repeat_unit IS NULL OR NEW.deleted_at IS NOT NULL THEN
    RETURN NULL;
  END IF;

  IF OLD.status = 'pending' AND NEW.status IN ('done', 'cancelled') THEN
    skip_missed := NEW.entry_type IN ('task', 'other');
    next_date := public.planner_next_repeat_date(
      coalesce(NEW.repeat_anchor, NEW.entry_date),
      NEW.entry_date,
      NEW.repeat_unit,
      NEW.repeat_every,
      NEW.repeat_until,
      CASE WHEN skip_missed THEN (now() AT TIME ZONE 'Asia/Kolkata')::date ELSE NULL END
    );
    IF next_date IS NULL THEN
      RETURN NULL;
    END IF;
    -- Already there (marked done twice, or added by hand): nothing to add.
    IF EXISTS (
      SELECT 1 FROM public.planner_entries p
      WHERE p.series_id = NEW.series_id AND p.entry_date = next_date AND p.deleted_at IS NULL
    ) THEN
      RETURN NULL;
    END IF;
    INSERT INTO public.planner_entries (
      organization_id, entry_date, entry_time, entry_type, title, notes, customer_id, supplier_id,
      party_name, amount, cheque_number, bank_name, cheque_status, priority, status,
      assigned_employee_ids, created_by, repeat_unit, repeat_every, repeat_until, repeat_anchor,
      series_id, repeat_from
    ) VALUES (
      NEW.organization_id, next_date, NEW.entry_time, NEW.entry_type, NEW.title, NEW.notes,
      NEW.customer_id, NEW.supplier_id, NEW.party_name, NEW.amount,
      CASE WHEN NEW.entry_type = 'cheque' THEN NULL ELSE NEW.cheque_number END,
      NEW.bank_name,
      CASE WHEN NEW.entry_type = 'cheque' THEN 'received' ELSE NULL END,
      NEW.priority, 'pending', NEW.assigned_employee_ids, NEW.created_by, NEW.repeat_unit,
      NEW.repeat_every, NEW.repeat_until, NEW.repeat_anchor, NEW.series_id, NEW.id
    );
  ELSIF OLD.status IN ('done', 'cancelled') AND NEW.status = 'pending' THEN
    -- Undo: the next occurrence made from this one goes again, unless someone changed it.
    UPDATE public.planner_entries p
       SET deleted_at = now()
     WHERE p.repeat_from = NEW.id
       AND p.organization_id = NEW.organization_id
       AND p.status = 'pending'
       AND p.deleted_at IS NULL
       AND p.updated_at = p.created_at;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS planner_entries_repeat ON public.planner_entries;
CREATE TRIGGER planner_entries_repeat
  AFTER UPDATE OF status ON public.planner_entries
  FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.planner_entries_repeat();

-- Checks (read-only) after running:
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'planner_entries' AND column_name LIKE 'repeat%';
--   SELECT public.planner_next_repeat_date('2027-01-31', '2027-01-31', 'month', 1, NULL, NULL);  -- 2027-02-28
--   SELECT public.planner_next_repeat_date('2027-01-31', '2027-02-28', 'month', 1, NULL, NULL);  -- 2027-03-31
