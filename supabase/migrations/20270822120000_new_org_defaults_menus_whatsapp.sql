-- SQL 169: what a NEW organization starts with (Dec 2026). Existing organizations are not changed.
--
-- 1. Settings → Purchase "Barcode for every piece" (purchase_settings.per_piece_barcode) starts OFF
--    (it started ON since 20270330120000). "Same barcode series" stays off (missing = off).
-- 2. Optional menus (organizations.settings.optional_menus) start with every group off except
--    Employee Master, which now has its own switch ("employees"). Two new groups start off:
--    "leads" (Sales → Leads) and "stock_alerts" (Inventory → Reorder, Expiry, Wastage / Damage).
--    Duplicate Purchase Bills / Customer Balance Reconciliation stay in "data_checks" (off).
--    In the app a missing key means shown, and a missing "employees" follows "masters", so shops
--    made before this keep exactly the menus they have.
-- 3. WhatsApp (first whatsapp_api_settings row of an org created on or after 14 Oct 2026): send
--    provider Ezzy ERP WhatsApp ('builtin', scan QR in Settings → WhatsApp), API switched on,
--    Auto-send Invoice on, Send Invoice PDF on. A provider the insert sets itself (other than the
--    column default 'existing') is kept, e.g. a shop group that shares WhatsApp.
--
-- Same rules as the functions it replaces; running this again changes nothing more.

-- 1. settings: first row of a new org
CREATE OR REPLACE FUNCTION public.apply_new_org_default_settings()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.organization_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.organizations o
    WHERE o.id = NEW.organization_id
      AND o.created_at >= timestamptz '2026-10-14 00:00:00+05:30'
  ) THEN
    RETURN NEW;
  END IF;

  IF EXISTS (SELECT 1 FROM public.settings s WHERE s.organization_id = NEW.organization_id) THEN
    RETURN NEW;
  END IF;

  NEW.sale_settings := jsonb_build_object(
    'show_invoice_preview', false,
    'ask_price_on_scan', false,
    'enable_size_grid_sales', false,
    'pos_margin_indicator_for_owner', true
  ) || COALESCE(NEW.sale_settings, '{}'::jsonb);

  NEW.purchase_settings := jsonb_build_object(
    'default_tax_rate', 0,
    'show_purchase_code_on_pos', true,
    'per_piece_barcode', false,
    'same_barcode_series', false
  ) || COALESCE(NEW.purchase_settings, '{}'::jsonb);

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_new_org_default_settings() FROM PUBLIC, anon, authenticated;

-- 2. organizations: optional menus of a new org
CREATE OR REPLACE FUNCTION public.new_org_optional_menus_off()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $function$
BEGIN
  IF COALESCE(NEW.settings, '{}'::jsonb) ? 'optional_menus' THEN
    RETURN NEW;
  END IF;
  NEW.settings := COALESCE(NEW.settings, '{}'::jsonb) || jsonb_build_object(
    'optional_menus', jsonb_build_object(
      'masters', false,
      'employees', true,
      'stock_tools', false,
      'stock_alerts', false,
      'data_checks', false,
      'leads', false,
      'customer_reports', false,
      'website', false
    )
  );
  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.new_org_optional_menus_off() IS
  'BEFORE INSERT on organizations: a new organization starts with every optional menu group off '
  'except Employee Master (organizations.settings.optional_menus); Settings → Users → Optional menus turns them on.';

DROP TRIGGER IF EXISTS trg_new_org_optional_menus_off ON public.organizations;
CREATE TRIGGER trg_new_org_optional_menus_off
  BEFORE INSERT ON public.organizations
  FOR EACH ROW
  EXECUTE FUNCTION public.new_org_optional_menus_off();

-- 3. whatsapp_api_settings: first row of a new org
CREATE OR REPLACE FUNCTION public.apply_new_org_default_whatsapp_settings()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.organization_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.organizations o
    WHERE o.id = NEW.organization_id
      AND o.created_at >= timestamptz '2026-10-14 00:00:00+05:30'
  ) THEN
    RETURN NEW;
  END IF;

  IF EXISTS (SELECT 1 FROM public.whatsapp_api_settings w WHERE w.organization_id = NEW.organization_id) THEN
    RETURN NEW;
  END IF;

  IF NEW.send_provider IS NULL OR NEW.send_provider = 'existing' THEN
    NEW.send_provider := 'builtin';
  END IF;
  NEW.wappconnect_single_message := true;
  NEW.is_active := true;
  NEW.auto_send_invoice := true;
  NEW.send_invoice_pdf := true;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_new_org_default_whatsapp_settings ON public.whatsapp_api_settings;
CREATE TRIGGER trg_new_org_default_whatsapp_settings
  BEFORE INSERT ON public.whatsapp_api_settings
  FOR EACH ROW EXECUTE FUNCTION public.apply_new_org_default_whatsapp_settings();

REVOKE ALL ON FUNCTION public.apply_new_org_default_whatsapp_settings() FROM PUBLIC, anon, authenticated;
