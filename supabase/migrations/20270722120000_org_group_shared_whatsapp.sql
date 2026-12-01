-- SQL 106: Centralised settings: one WhatsApp login for every shop of a group (Dec 2026).
--
-- Patel R Choice: one owner, six shops. Every shop had to link "Ezzy ERP WhatsApp" by its own QR
-- (each with its own number), and when the links dropped on 1 Dec 2026 every shop had to be linked
-- again one by one. One login for the group means one QR to scan and one link to look after.
--
-- With "Common WhatsApp" switched on for a shop group, only the MAIN shop links WhatsApp. Every
-- other shop of the group sends its bills and messages through that one login, from the main
-- shop's number, and its own Settings → WhatsApp page says so instead of asking for a QR.
--
-- * org_groups.share_whatsapp: the switch (off by default; nothing changes for other groups).
-- * whatsapp_session_org(shop): the shop whose login this shop sends from (itself, or the group's
--   main shop). Used by the WhatsApp server functions only.
-- * whatsapp_session_member_orgs(shop): every shop that sends through this shop's login.
-- * get_org_group_whatsapp(shop): what the Settings pages show (who is the main shop, its number
--   and link status). For members of the shop.
-- * set_org_group_whatsapp(shop, on/off): the switch. Admin of the main shop only; the main shop
--   must be on Ezzy ERP WhatsApp.
-- * The other shops' WhatsApp rows follow the main shop's link status by themselves (trigger), so
--   every screen that reads "is WhatsApp linked?" for a shop keeps working unchanged. A shop that
--   joins the group later follows too; a shop that leaves, or the switch going off, is shown as
--   not linked and links its own number again.
-- Message templates, automatic-send switches, message history and credits stay each shop's own.
-- Customer replies come to the main shop's WhatsApp inbox (it is the number that sent).
-- Needs SQL 84 (shop groups). Safe to run more than once.

ALTER TABLE public.org_groups ADD COLUMN IF NOT EXISTS share_whatsapp boolean NOT NULL DEFAULT false;
ALTER TABLE public.whatsapp_api_settings ADD COLUMN IF NOT EXISTS builtin_status_at timestamptz;

-- 1. Which login a shop sends from -----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.whatsapp_session_org(p_organization_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce((
    SELECT g.main_organization_id
    FROM public.org_group_members m
    JOIN public.org_groups g ON g.id = m.group_id
    WHERE m.organization_id = p_organization_id
      AND g.share_whatsapp
      AND g.main_organization_id <> p_organization_id
      AND EXISTS (
        SELECT 1 FROM public.whatsapp_api_settings s
        WHERE s.organization_id = g.main_organization_id AND s.send_provider = 'builtin'
      )
  ), p_organization_id);
$$;

REVOKE ALL ON FUNCTION public.whatsapp_session_org(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_session_org(uuid) TO service_role;

-- Every shop that sends through p_organization_id's login: itself, plus the other shops of its group
-- when it is the main shop of a group with Common WhatsApp on.
CREATE OR REPLACE FUNCTION public.whatsapp_session_member_orgs(p_organization_id uuid)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_organization_id
  UNION
  SELECT m.organization_id
  FROM public.org_groups g
  JOIN public.org_group_members m ON m.group_id = g.id
  WHERE g.main_organization_id = p_organization_id
    AND g.share_whatsapp
    AND public.whatsapp_session_org(m.organization_id) = p_organization_id;
$$;

REVOKE ALL ON FUNCTION public.whatsapp_session_member_orgs(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_session_member_orgs(uuid) TO service_role;

-- 2. The other shops' rows follow the main shop's link ---------------------------------------------

-- Give every other shop of the group the main shop's link status. A shop's own on / off switch,
-- templates and automatic-send choices are left alone. A shop with no WhatsApp row yet gets one
-- with the main shop's on / off and automatic-send choices (no keys or tokens are copied).
CREATE OR REPLACE FUNCTION public.org_group_whatsapp_follow(p_group_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group public.org_groups;
  v_main public.whatsapp_api_settings;
  v_n integer := 0;
  v_more integer := 0;
BEGIN
  SELECT * INTO v_group FROM public.org_groups WHERE id = p_group_id;
  IF v_group.id IS NULL OR NOT v_group.share_whatsapp THEN
    RETURN 0;
  END IF;
  SELECT * INTO v_main FROM public.whatsapp_api_settings WHERE organization_id = v_group.main_organization_id;
  IF v_main.id IS NULL OR v_main.send_provider IS DISTINCT FROM 'builtin' THEN
    RETURN 0;
  END IF;

  UPDATE public.whatsapp_api_settings s SET
    send_provider = 'builtin',
    builtin_status = v_main.builtin_status,
    builtin_connected_number = v_main.builtin_connected_number,
    builtin_status_at = v_main.builtin_status_at,
    updated_at = now()
  FROM public.org_group_members m
  WHERE m.group_id = v_group.id
    AND m.organization_id <> v_group.main_organization_id
    AND s.organization_id = m.organization_id
    AND (s.send_provider IS DISTINCT FROM 'builtin'
         OR s.builtin_status IS DISTINCT FROM v_main.builtin_status
         OR s.builtin_connected_number IS DISTINCT FROM v_main.builtin_connected_number
         OR s.builtin_status_at IS DISTINCT FROM v_main.builtin_status_at);
  GET DIAGNOSTICS v_n = ROW_COUNT;

  -- The bill-customer group belongs to the linked number, so it follows the main shop too.
  -- (Skipped on a database that does not have those columns yet.)
  BEGIN
    UPDATE public.whatsapp_api_settings s SET
      builtin_group_id = v_main.builtin_group_id,
      builtin_group_name = v_main.builtin_group_name
    FROM public.org_group_members m
    WHERE m.group_id = v_group.id
      AND m.organization_id <> v_group.main_organization_id
      AND s.organization_id = m.organization_id
      AND (s.builtin_group_id IS DISTINCT FROM v_main.builtin_group_id
           OR s.builtin_group_name IS DISTINCT FROM v_main.builtin_group_name);
  EXCEPTION WHEN undefined_column THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.whatsapp_api_settings (
      organization_id, send_provider, is_active, api_provider,
      builtin_status, builtin_connected_number, builtin_status_at,
      auto_send_invoice, auto_send_invoice_link, auto_send_payment_receipt, auto_send_payment_reminder,
      auto_send_quotation, auto_send_sale_order, send_invoice_pdf, invoice_pdf_template, pdf_min_amount,
      invoice_link_message
    )
    SELECT m.organization_id, 'builtin', coalesce(v_main.is_active, true), v_main.api_provider,
           v_main.builtin_status, v_main.builtin_connected_number, v_main.builtin_status_at,
           v_main.auto_send_invoice, v_main.auto_send_invoice_link, v_main.auto_send_payment_receipt,
           v_main.auto_send_payment_reminder, v_main.auto_send_quotation, v_main.auto_send_sale_order,
           v_main.send_invoice_pdf, v_main.invoice_pdf_template, v_main.pdf_min_amount,
           v_main.invoice_link_message
    FROM public.org_group_members m
    WHERE m.group_id = v_group.id
      AND m.organization_id <> v_group.main_organization_id
      AND NOT EXISTS (SELECT 1 FROM public.whatsapp_api_settings s WHERE s.organization_id = m.organization_id);
    GET DIAGNOSTICS v_more = ROW_COUNT;
  EXCEPTION WHEN undefined_column THEN
    -- An older database without one of the automatic-send columns: the link fields only.
    INSERT INTO public.whatsapp_api_settings (
      organization_id, send_provider, is_active, api_provider,
      builtin_status, builtin_connected_number, builtin_status_at
    )
    SELECT m.organization_id, 'builtin', coalesce(v_main.is_active, true), v_main.api_provider,
           v_main.builtin_status, v_main.builtin_connected_number, v_main.builtin_status_at
    FROM public.org_group_members m
    WHERE m.group_id = v_group.id
      AND m.organization_id <> v_group.main_organization_id
      AND NOT EXISTS (SELECT 1 FROM public.whatsapp_api_settings s WHERE s.organization_id = m.organization_id);
    GET DIAGNOSTICS v_more = ROW_COUNT;
  END;
  RETURN v_n + v_more;
END;
$$;

REVOKE ALL ON FUNCTION public.org_group_whatsapp_follow(uuid) FROM PUBLIC, anon, authenticated;

-- A shop that no longer uses the common login: shown as not linked until it links its own number.
-- Not SECURITY DEFINER: it is only called from the functions and triggers of this file (which
-- are), and is not callable by users.
CREATE OR REPLACE FUNCTION public.org_group_whatsapp_release(p_organization_ids uuid[])
RETURNS void
LANGUAGE sql
SET search_path = public, pg_temp
AS $$
  UPDATE public.whatsapp_api_settings SET
    builtin_status = 'logged_out',
    builtin_connected_number = NULL,
    builtin_status_at = now(),
    updated_at = now()
  WHERE organization_id = ANY (p_organization_ids)
    AND send_provider = 'builtin'
    AND (builtin_status IS DISTINCT FROM 'logged_out' OR builtin_connected_number IS NOT NULL);
$$;

REVOKE ALL ON FUNCTION public.org_group_whatsapp_release(uuid[]) FROM PUBLIC, anon, authenticated;

-- The main shop's link changed (linked, dropped, another number): the other shops follow.
CREATE OR REPLACE FUNCTION public.trg_whatsapp_settings_group_follow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group_id uuid;
BEGIN
  SELECT g.id INTO v_group_id
  FROM public.org_groups g
  WHERE g.main_organization_id = NEW.organization_id AND g.share_whatsapp;
  IF v_group_id IS NOT NULL THEN
    PERFORM public.org_group_whatsapp_follow(v_group_id);
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- Never block the main shop's own link update because another shop's row could not follow.
  RAISE WARNING 'whatsapp_settings_group_follow: %', SQLERRM;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS whatsapp_settings_group_follow ON public.whatsapp_api_settings;
CREATE TRIGGER whatsapp_settings_group_follow
AFTER INSERT OR UPDATE OF builtin_status, builtin_connected_number, builtin_status_at, send_provider
ON public.whatsapp_api_settings
FOR EACH ROW EXECUTE FUNCTION public.trg_whatsapp_settings_group_follow();

-- A shop joins a group that has Common WhatsApp on, or leaves it.
CREATE OR REPLACE FUNCTION public.trg_org_group_member_whatsapp()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.org_group_whatsapp_follow(NEW.group_id);
    RETURN NULL;
  END IF;
  -- The group itself being deleted is handled on org_groups (its row is already gone here).
  IF EXISTS (
    SELECT 1 FROM public.org_groups g
    WHERE g.id = OLD.group_id AND g.share_whatsapp AND g.main_organization_id <> OLD.organization_id
  ) THEN
    PERFORM public.org_group_whatsapp_release(ARRAY[OLD.organization_id]);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS org_group_member_whatsapp ON public.org_group_members;
CREATE TRIGGER org_group_member_whatsapp
AFTER INSERT OR DELETE ON public.org_group_members
FOR EACH ROW EXECUTE FUNCTION public.trg_org_group_member_whatsapp();

-- The group is deleted while Common WhatsApp is on: its other shops are not linked any more.
CREATE OR REPLACE FUNCTION public.trg_org_group_delete_whatsapp()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.share_whatsapp THEN
    PERFORM public.org_group_whatsapp_release(ARRAY(
      SELECT m.organization_id FROM public.org_group_members m
      WHERE m.group_id = OLD.id AND m.organization_id <> OLD.main_organization_id
    ));
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS org_group_delete_whatsapp ON public.org_groups;
CREATE TRIGGER org_group_delete_whatsapp
BEFORE DELETE ON public.org_groups
FOR EACH ROW EXECUTE FUNCTION public.trg_org_group_delete_whatsapp();

-- 3. Read and switch -------------------------------------------------------------------------------

-- What Settings shows: NULL when the shop is in no group.
CREATE OR REPLACE FUNCTION public.get_org_group_whatsapp(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group public.org_groups;
  v_main public.whatsapp_api_settings;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE user_id = auth.uid() AND organization_id = p_organization_id
  ) THEN
    RAISE EXCEPTION 'Not a member of this shop' USING ERRCODE = '42501';
  END IF;
  SELECT g.* INTO v_group
  FROM public.org_group_members m JOIN public.org_groups g ON g.id = m.group_id
  WHERE m.organization_id = p_organization_id;
  IF v_group.id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_main FROM public.whatsapp_api_settings WHERE organization_id = v_group.main_organization_id;
  RETURN jsonb_build_object(
    'share_whatsapp', v_group.share_whatsapp,
    'is_main', v_group.main_organization_id = p_organization_id,
    -- This shop sends through the main shop's login right now.
    'uses_main', public.whatsapp_session_org(p_organization_id) <> p_organization_id,
    'main_organization_id', v_group.main_organization_id,
    'main_name', (SELECT o.name FROM public.organizations o WHERE o.id = v_group.main_organization_id),
    'main_on_builtin', coalesce(v_main.send_provider = 'builtin', false),
    'main_status', v_main.builtin_status,
    'main_number', v_main.builtin_connected_number,
    'main_status_at', v_main.builtin_status_at,
    'can_switch', public.is_org_admin(auth.uid(), v_group.main_organization_id),
    'shops', (SELECT count(*) FROM public.org_group_members m WHERE m.group_id = v_group.id)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_org_group_whatsapp(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_org_group_whatsapp(uuid) TO authenticated;

-- Switch Common WhatsApp on or off for the group of p_organization_id. Admin of the main shop.
CREATE OR REPLACE FUNCTION public.set_org_group_whatsapp(p_organization_id uuid, p_share boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group public.org_groups;
  v_on boolean := coalesce(p_share, false);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;
  SELECT g.* INTO v_group
  FROM public.org_group_members m JOIN public.org_groups g ON g.id = m.group_id
  WHERE m.organization_id = p_organization_id
  FOR UPDATE OF g;
  IF v_group.id IS NULL THEN
    RAISE EXCEPTION 'This shop is not in a shop group' USING ERRCODE = '22023';
  END IF;
  IF NOT public.is_org_admin(auth.uid(), v_group.main_organization_id) THEN
    RAISE EXCEPTION 'Only an admin of the main shop can change Common WhatsApp' USING ERRCODE = '42501';
  END IF;
  IF v_on AND NOT EXISTS (
    SELECT 1 FROM public.whatsapp_api_settings s
    WHERE s.organization_id = v_group.main_organization_id AND s.send_provider = 'builtin'
  ) THEN
    RAISE EXCEPTION 'Link Ezzy ERP WhatsApp in the main shop first (Settings → WhatsApp)' USING ERRCODE = '22023';
  END IF;

  IF v_on IS DISTINCT FROM v_group.share_whatsapp THEN
    UPDATE public.org_groups SET share_whatsapp = v_on, updated_at = now() WHERE id = v_group.id;
    IF v_on THEN
      PERFORM public.org_group_whatsapp_follow(v_group.id);
    ELSE
      PERFORM public.org_group_whatsapp_release(ARRAY(
        SELECT m.organization_id FROM public.org_group_members m
        WHERE m.group_id = v_group.id AND m.organization_id <> v_group.main_organization_id
      ));
    END IF;
  ELSIF v_on THEN
    -- Already on: bring every shop in line again (harmless to repeat).
    PERFORM public.org_group_whatsapp_follow(v_group.id);
  END IF;
  RETURN public.get_org_group_whatsapp(p_organization_id);
END;
$$;

REVOKE ALL ON FUNCTION public.set_org_group_whatsapp(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_org_group_whatsapp(uuid, boolean) TO authenticated;

-- Checks (read-only) after running:
--   SELECT g.name, g.share_whatsapp, o.name AS shop, s.send_provider, s.builtin_status, s.builtin_connected_number
--   FROM public.org_groups g
--   JOIN public.org_group_members m ON m.group_id = g.id
--   JOIN public.organizations o ON o.id = m.organization_id
--   LEFT JOIN public.whatsapp_api_settings s ON s.organization_id = o.id
--   ORDER BY g.name, (o.id = g.main_organization_id) DESC, o.name;
