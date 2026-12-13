-- SQL 179: Manufacturing process logins (Production app for staff) (Dec 2026).
-- A staff login records only the processes ticked for it in Employee Master
-- (cutting, each stage, product ready, packing). Owner and manager keep everything.
-- Needs SQL 177 first. Safe to run more than once.

ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS mfg_app_access boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS mfg_processes jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.employees.mfg_processes IS
  'Production app: {"cutting":true,"finish":true,"packing":true,"stages":["<mfg_stages.id>"],"only":true}. only = this login opens just the Production app';

-- May the signed-in login record this process?  p_kind: owner | cutting | stage | finish | packing
CREATE OR REPLACE FUNCTION public.mfg_process_allowed(p_org uuid, p_kind text, p_stage uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_acc jsonb;
BEGIN
  IF v_uid IS NULL THEN
    -- SQL editor and server jobs pass; a call without sign-in does not.
    RETURN COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated');
  END IF;
  IF EXISTS (SELECT 1 FROM public.organization_members m
              WHERE m.organization_id = p_org AND m.user_id = v_uid AND m.role IN ('admin', 'manager'))
     OR public.has_role(v_uid, 'platform_admin'::public.app_role) THEN
    RETURN true;
  END IF;
  IF p_kind = 'owner' THEN
    RETURN false;
  END IF;
  SELECT e.mfg_processes INTO v_acc
    FROM public.employees e
   WHERE e.organization_id = p_org AND e.user_id = v_uid AND e.mfg_app_access
     AND e.deleted_at IS NULL AND COALESCE(e.status, 'active') = 'active'
   LIMIT 1;
  IF v_acc IS NULL THEN
    RETURN false;
  END IF;
  IF p_kind = 'stage' THEN
    RETURN COALESCE(COALESCE(v_acc->'stages', '[]'::jsonb) ? p_stage::text, false);
  END IF;
  RETURN COALESCE(v_acc->p_kind = 'true'::jsonb, false);
END;
$$;

GRANT EXECUTE ON FUNCTION public.mfg_process_allowed(uuid, text, uuid) TO authenticated;

-- One rule for every manufacturing table: the row's process must be allowed for this login.
CREATE OR REPLACE FUNCTION public._mfg_guard_process()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_kind text := TG_ARGV[0];
  v_stage uuid;
BEGIN
  IF v_kind = 'lot' THEN
    -- New lot, cancel and edits: owner. Save cutting and close as finished: that process.
    IF TG_OP = 'INSERT' THEN
      v_kind := 'owner';
    ELSIF OLD.status = 'open' AND NEW.status = 'cut' THEN
      v_kind := 'cutting';
    ELSIF OLD.status = 'cut' AND NEW.status = 'finished' THEN
      v_kind := 'finish';
    ELSE
      v_kind := 'owner';
    END IF;
  ELSIF TG_TABLE_NAME = 'mfg_job_receipts' THEN
    SELECT stage_id INTO v_stage FROM public.mfg_job_cards WHERE id = NEW.job_card_id;
  ELSIF v_kind = 'stage' THEN
    v_stage := NEW.stage_id;
  END IF;
  IF NOT public.mfg_process_allowed(NEW.organization_id, v_kind, v_stage) THEN
    RAISE EXCEPTION 'Your login has no access to this process';
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('mfg_lots', 'lot'), ('mfg_lot_rolls', 'cutting'), ('mfg_job_cards', 'stage'),
      ('mfg_job_receipts', 'stage'), ('mfg_lot_finishes', 'finish'),
      ('mfg_packings', 'packing'), ('mfg_packing_items', 'packing')) AS t(tbl, kind)
  LOOP
    IF to_regclass('public.' || r.tbl) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', r.tbl || '_process', r.tbl);
      EXECUTE format(
        'CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON public.%I
           FOR EACH ROW EXECUTE FUNCTION public._mfg_guard_process(%L)',
        r.tbl || '_process', r.tbl, r.kind);
    END IF;
  END LOOP;
END;
$$;

-- Cutting and "product ready" move stock, which a staff login cannot change by itself.
-- These four now run with the shop's rights; the rule above decides who may use them.
ALTER FUNCTION public.mfg_issue_fabric(uuid, uuid, numeric) SECURITY DEFINER;
ALTER FUNCTION public.mfg_cancel_fabric_issue(uuid) SECURITY DEFINER;
ALTER FUNCTION public.mfg_save_cutting(uuid, jsonb, jsonb, text, text, uuid, uuid, text, numeric) SECURITY DEFINER;
ALTER FUNCTION public.mfg_finish_lot(uuid, jsonb, numeric, boolean) SECURITY DEFINER;

REVOKE EXECUTE ON FUNCTION
  public.mfg_issue_fabric(uuid, uuid, numeric),
  public.mfg_cancel_fabric_issue(uuid),
  public.mfg_save_cutting(uuid, jsonb, jsonb, text, text, uuid, uuid, text, numeric),
  public.mfg_finish_lot(uuid, jsonb, numeric, boolean)
FROM PUBLIC, anon;

NOTIFY pgrst, 'reload schema';
