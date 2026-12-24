-- SQL 216: a NEW organization starts with Default Tax Rate 5% (Dec 2026). Existing organizations are not changed.
--
-- Settings → Purchase "Default Tax Rate (%)" (settings.purchase_settings.default_tax_rate) is the GST
-- every new product starts with, for both Purchase GST and Sale GST (Product Entry, Add New Product,
-- Purchase Bill new item, Excel imports, Purchase Return manual lines). New organizations started at 0%.
--
-- create_organization / platform_create_organization make the org's settings row at once
-- (seed_organization_whatsapp_settings), and the BEFORE INSERT trigger below fills its defaults, so a
-- new shop shows 5% in Settings → Purchase from day one and can change it there.
--
-- Same function as SQL 169 (20270822120000) with only default_tax_rate 0 → 5. It still acts only on the
-- FIRST settings row of an org created on or after 14 Oct 2026 and only fills keys the insert did not
-- set, so orgs that already have a settings row keep their rate. Running this again changes nothing more.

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
    'default_tax_rate', 5,
    'show_purchase_code_on_pos', true,
    'per_piece_barcode', false,
    'same_barcode_series', false
  ) || COALESCE(NEW.purchase_settings, '{}'::jsonb);

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_new_org_default_settings() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_new_org_default_settings ON public.settings;
CREATE TRIGGER trg_new_org_default_settings
  BEFORE INSERT ON public.settings
  FOR EACH ROW EXECUTE FUNCTION public.apply_new_org_default_settings();

-- Check after running: should show default_tax_rate = 5.
-- SELECT pg_get_functiondef('public.apply_new_org_default_settings()'::regprocedure) ~ '''default_tax_rate'', 5' AS new_orgs_start_at_5;
