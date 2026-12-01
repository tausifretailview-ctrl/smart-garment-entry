-- Cancelling or deleting a bill: the database checks the login, not only the screen.
--
-- cancel_invoice and soft_delete_sale run with the database's own rights and did not check who
-- called them: the "Cancel invoice" and "Delete records" rights (User Rights) were enforced on
-- the screen only, and a login of another shop that knew a bill's id could cancel or delete it
-- (Patel R Choice review, Nov 2026).
--
-- A trigger on sales now checks every cancel, delete and restore, whichever way it is made:
--   - the login must be a member of the bill's shop (platform admins and the server pass);
--   - cancel needs the "Cancel invoice" right, delete needs "Delete records", by the same rule
--     as the screen: a login with no User Rights saved has them; a login with User Rights saved
--     has them only when ticked;
--   - a held (parked) bill may be discarded by any login of the shop, as before.
-- Sale returns, purchase bills and purchase returns get the shop-member check for delete and
-- restore. No data is changed when this is run. Safe to run more than once.

CREATE OR REPLACE FUNCTION public.enforce_sale_void_rights()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_cancelling boolean := NOT coalesce(OLD.is_cancelled, false) AND coalesce(NEW.is_cancelled, false);
  v_deleting boolean := OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL;
  v_restoring boolean := OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL;
  v_special jsonb;
  v_has_rights_row boolean := false;
  v_is_hold boolean := lower(coalesce(OLD.payment_status, '')) = 'hold' OR coalesce(OLD.sale_number, '') LIKE 'Hold/%';
BEGIN
  IF NOT (v_cancelling OR v_deleting OR v_restoring) THEN
    RETURN NEW;
  END IF;
  -- Server-side work (no signed-in login) and platform admins.
  IF v_uid IS NULL OR public.has_role(v_uid, 'platform_admin'::public.app_role) THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.organization_members m
    WHERE m.user_id = v_uid AND m.organization_id = NEW.organization_id
  ) THEN
    RAISE EXCEPTION 'This login is not a member of the shop this bill belongs to' USING ERRCODE = '42501';
  END IF;
  IF v_restoring OR v_is_hold THEN
    RETURN NEW;
  END IF;

  SELECT p.permissions -> 'special', true INTO v_special, v_has_rights_row
  FROM public.user_permissions p
  WHERE p.user_id = v_uid AND p.organization_id = NEW.organization_id
  LIMIT 1;
  IF NOT coalesce(v_has_rights_row, false) THEN
    RETURN NEW; -- no User Rights saved for this login: full rights, as on the screen
  END IF;
  IF v_cancelling AND coalesce(v_special ->> 'cancel_invoice', '') <> 'true' THEN
    RAISE EXCEPTION 'This login does not have the right to cancel invoices (User Rights > Cancel invoice)' USING ERRCODE = '42501';
  END IF;
  IF v_deleting AND coalesce(v_special ->> 'delete_records', '') <> 'true' THEN
    RAISE EXCEPTION 'This login does not have the right to delete records (User Rights > Delete records)' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_sale_void_rights() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sales_void_rights ON public.sales;
CREATE TRIGGER trg_sales_void_rights
BEFORE UPDATE OF is_cancelled, deleted_at ON public.sales
FOR EACH ROW
EXECUTE FUNCTION public.enforce_sale_void_rights();

-- Other documents: deleting or restoring needs a login of that shop.
CREATE OR REPLACE FUNCTION public.enforce_document_delete_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF (OLD.deleted_at IS NULL) = (NEW.deleted_at IS NULL) THEN
    RETURN NEW;
  END IF;
  IF v_uid IS NULL OR public.has_role(v_uid, 'platform_admin'::public.app_role) THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.organization_members m
    WHERE m.user_id = v_uid AND m.organization_id = NEW.organization_id
  ) THEN
    RAISE EXCEPTION 'This login is not a member of the shop this document belongs to' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_document_delete_membership() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sale_returns_delete_membership ON public.sale_returns;
CREATE TRIGGER trg_sale_returns_delete_membership
BEFORE UPDATE OF deleted_at ON public.sale_returns
FOR EACH ROW EXECUTE FUNCTION public.enforce_document_delete_membership();

DROP TRIGGER IF EXISTS trg_purchase_bills_delete_membership ON public.purchase_bills;
CREATE TRIGGER trg_purchase_bills_delete_membership
BEFORE UPDATE OF deleted_at ON public.purchase_bills
FOR EACH ROW EXECUTE FUNCTION public.enforce_document_delete_membership();

DROP TRIGGER IF EXISTS trg_purchase_returns_delete_membership ON public.purchase_returns;
CREATE TRIGGER trg_purchase_returns_delete_membership
BEFORE UPDATE OF deleted_at ON public.purchase_returns
FOR EACH ROW EXECUTE FUNCTION public.enforce_document_delete_membership();
