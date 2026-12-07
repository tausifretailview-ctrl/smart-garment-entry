-- SQL 161 — Review B24 (Dec 2026): GST portal logins are no longer readable by every user.
--
-- The e-invoice and e-way bill portal logins (client id, client secret, username, password) were
-- kept in settings.sale_settings.einvoice_settings. Every member of the shop can read the
-- settings row (it holds the bill print settings, POS options, ...), so any cashier could read
-- the shop's GST portal password from the browser.
--
-- This script:
--  1. adds org_portal_credentials: one row per shop, row-level security on and NO policies, so
--     only the server functions (service role) can read it;
--  2. adds save_portal_credentials(org, values): Settings → Save sends the logins here (admin or
--     manager of that shop, or the platform admin). A blank value keeps what is saved;
--  3. adds portal_credentials_status(org): which logins are saved (yes / no only), for the screen;
--  4. copies the logins the shops have today into the new table and marks them saved
--     (einvoice_settings.api_keys_saved / ewb_api_keys_saved). The old copies in settings stay
--     until SQL 162, so e-invoices keep working before the server functions are deployed.
--
-- Safe to run more than once. Run SQL 162 only after the server functions of this PR are deployed.
-- UNDO: DROP FUNCTION public.save_portal_credentials(uuid, jsonb);
--       DROP FUNCTION public.portal_credentials_status(uuid);
--       DROP TABLE public.org_portal_credentials;

CREATE TABLE IF NOT EXISTS public.org_portal_credentials (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  api_client_id text,
  api_client_secret text,
  api_username text,
  api_password text,
  ewb_api_client_id text,
  ewb_api_client_secret text,
  ewb_api_username text,
  ewb_api_password text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

ALTER TABLE public.org_portal_credentials ENABLE ROW LEVEL SECURITY;
-- No policies on purpose: browsers (anon / authenticated) can neither read nor write it.
REVOKE ALL ON public.org_portal_credentials FROM anon, authenticated;
GRANT ALL ON public.org_portal_credentials TO service_role;

COMMENT ON TABLE public.org_portal_credentials IS
  'GST e-invoice / e-way bill portal logins per shop. Read only by server functions (service role). Written by save_portal_credentials.';

-- Which logins a shop has saved (in the new table, or still in settings before SQL 162).
CREATE OR REPLACE FUNCTION public.portal_credentials_flags(p_organization_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH c AS (
    SELECT * FROM public.org_portal_credentials WHERE organization_id = p_organization_id
  ),
  s AS (
    SELECT COALESCE(sale_settings -> 'einvoice_settings', '{}'::jsonb) AS e
    FROM public.settings WHERE organization_id = p_organization_id
    LIMIT 1
  ),
  f AS (
    SELECT
      COALESCE(NULLIF(btrim((SELECT api_client_id FROM c)), ''), NULLIF(btrim((SELECT e ->> 'api_client_id' FROM s)), '')) IS NOT NULL AS api_client_id,
      COALESCE(NULLIF(btrim((SELECT api_client_secret FROM c)), ''), NULLIF(btrim((SELECT e ->> 'api_client_secret' FROM s)), '')) IS NOT NULL AS api_client_secret,
      COALESCE(NULLIF(btrim((SELECT api_username FROM c)), ''), NULLIF(btrim((SELECT e ->> 'api_username' FROM s)), '')) IS NOT NULL AS api_username,
      COALESCE(NULLIF(btrim((SELECT api_password FROM c)), ''), NULLIF(btrim((SELECT e ->> 'api_password' FROM s)), '')) IS NOT NULL AS api_password,
      COALESCE(NULLIF(btrim((SELECT ewb_api_client_id FROM c)), ''), NULLIF(btrim((SELECT e ->> 'ewb_api_client_id' FROM s)), '')) IS NOT NULL AS ewb_api_client_id,
      COALESCE(NULLIF(btrim((SELECT ewb_api_client_secret FROM c)), ''), NULLIF(btrim((SELECT e ->> 'ewb_api_client_secret' FROM s)), '')) IS NOT NULL AS ewb_api_client_secret,
      COALESCE(NULLIF(btrim((SELECT ewb_api_username FROM c)), ''), NULLIF(btrim((SELECT e ->> 'ewb_api_username' FROM s)), '')) IS NOT NULL AS ewb_api_username,
      COALESCE(NULLIF(btrim((SELECT ewb_api_password FROM c)), ''), NULLIF(btrim((SELECT e ->> 'ewb_api_password' FROM s)), '')) IS NOT NULL AS ewb_api_password
  )
  SELECT jsonb_build_object(
    'api_client_id', api_client_id,
    'api_client_secret', api_client_secret,
    'api_username', api_username,
    'api_password', api_password,
    'ewb_api_client_id', ewb_api_client_id,
    'ewb_api_client_secret', ewb_api_client_secret,
    'ewb_api_username', ewb_api_username,
    'ewb_api_password', ewb_api_password,
    'api_keys_saved', api_client_id AND api_client_secret AND api_username AND api_password,
    'ewb_api_keys_saved', ewb_api_client_id AND ewb_api_client_secret AND ewb_api_username AND ewb_api_password
  )
  FROM f;
$$;

REVOKE ALL ON FUNCTION public.portal_credentials_flags(uuid) FROM PUBLIC, anon, authenticated;

-- For the Settings screen: yes / no per login, never the values. Any member of the shop.
CREATE OR REPLACE FUNCTION public.portal_credentials_status(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;
  IF NOT (
    public.has_role(auth.uid(), 'platform_admin'::app_role)
    OR EXISTS (
      SELECT 1 FROM public.organization_members m
      WHERE m.organization_id = p_organization_id AND m.user_id = auth.uid()
    )
  ) THEN
    RAISE EXCEPTION 'Not a member of this organization' USING ERRCODE = '42501';
  END IF;
  RETURN public.portal_credentials_flags(p_organization_id);
END;
$$;

REVOKE ALL ON FUNCTION public.portal_credentials_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.portal_credentials_status(uuid) TO authenticated;

-- Settings → Save. p_values may hold any of the eight keys; a blank or missing key keeps the
-- saved value (the screen never gets the saved values back, so it cannot send them again).
-- Logins still in settings (before SQL 162) are moved here and taken out of settings.
CREATE OR REPLACE FUNCTION public.save_portal_credentials(p_organization_id uuid, p_values jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_keys constant text[] := ARRAY[
    'api_client_id', 'api_client_secret', 'api_username', 'api_password',
    'ewb_api_client_id', 'ewb_api_client_secret', 'ewb_api_username', 'ewb_api_password'
  ];
  v_legacy jsonb;
  v jsonb := '{}'::jsonb;
  k text;
  val text;
  v_flags jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;
  IF NOT (
    public.has_role(auth.uid(), 'platform_admin'::app_role)
    OR EXISTS (
      SELECT 1 FROM public.organization_members m
      WHERE m.organization_id = p_organization_id
        AND m.user_id = auth.uid()
        AND m.role IN ('admin'::app_role, 'manager'::app_role)
    )
  ) THEN
    RAISE EXCEPTION 'Only an admin or manager of this shop can change the GST portal logins' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(sale_settings -> 'einvoice_settings', '{}'::jsonb) INTO v_legacy
  FROM public.settings WHERE organization_id = p_organization_id LIMIT 1;
  v_legacy := COALESCE(v_legacy, '{}'::jsonb);

  -- Typed now, else still in settings; NULL keeps what the table has.
  FOREACH k IN ARRAY v_keys LOOP
    val := COALESCE(p_values ->> k, '');
    IF btrim(val) = '' THEN val := COALESCE(v_legacy ->> k, ''); END IF;
    IF btrim(val) <> '' THEN
      -- Passwords and secrets as typed; ids and usernames without spaces around them.
      v := v || jsonb_build_object(k, CASE WHEN k LIKE '%password' OR k LIKE '%secret' THEN val ELSE btrim(val) END);
    END IF;
  END LOOP;

  INSERT INTO public.org_portal_credentials AS t (
    organization_id, api_client_id, api_client_secret, api_username, api_password,
    ewb_api_client_id, ewb_api_client_secret, ewb_api_username, ewb_api_password, updated_at, updated_by
  ) VALUES (
    p_organization_id, v ->> 'api_client_id', v ->> 'api_client_secret', v ->> 'api_username', v ->> 'api_password',
    v ->> 'ewb_api_client_id', v ->> 'ewb_api_client_secret', v ->> 'ewb_api_username', v ->> 'ewb_api_password',
    now(), auth.uid()
  )
  ON CONFLICT (organization_id) DO UPDATE SET
    api_client_id = COALESCE(EXCLUDED.api_client_id, t.api_client_id),
    api_client_secret = COALESCE(EXCLUDED.api_client_secret, t.api_client_secret),
    api_username = COALESCE(EXCLUDED.api_username, t.api_username),
    api_password = COALESCE(EXCLUDED.api_password, t.api_password),
    ewb_api_client_id = COALESCE(EXCLUDED.ewb_api_client_id, t.ewb_api_client_id),
    ewb_api_client_secret = COALESCE(EXCLUDED.ewb_api_client_secret, t.ewb_api_client_secret),
    ewb_api_username = COALESCE(EXCLUDED.ewb_api_username, t.ewb_api_username),
    ewb_api_password = COALESCE(EXCLUDED.ewb_api_password, t.ewb_api_password),
    updated_at = now(),
    updated_by = auth.uid();

  -- The logins are in the table now: take them out of settings, keep the yes / no marks there.
  UPDATE public.settings
  SET sale_settings = jsonb_set(
    COALESCE(sale_settings, '{}'::jsonb),
    '{einvoice_settings}',
    COALESCE(sale_settings -> 'einvoice_settings', '{}'::jsonb) - v_keys
  )
  WHERE organization_id = p_organization_id
    AND COALESCE(sale_settings -> 'einvoice_settings', '{}'::jsonb) ?| v_keys;

  v_flags := public.portal_credentials_flags(p_organization_id);

  UPDATE public.settings
  SET sale_settings = jsonb_set(
    COALESCE(sale_settings, '{}'::jsonb),
    '{einvoice_settings}',
    COALESCE(sale_settings -> 'einvoice_settings', '{}'::jsonb)
      || jsonb_build_object('api_keys_saved', v_flags -> 'api_keys_saved', 'ewb_api_keys_saved', v_flags -> 'ewb_api_keys_saved')
  )
  WHERE organization_id = p_organization_id;

  RETURN v_flags;
END;
$$;

REVOKE ALL ON FUNCTION public.save_portal_credentials(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_portal_credentials(uuid, jsonb) TO authenticated;

-- Copy today's logins into the new table (settings keeps its copy until SQL 162).
INSERT INTO public.org_portal_credentials (
  organization_id, api_client_id, api_client_secret, api_username, api_password,
  ewb_api_client_id, ewb_api_client_secret, ewb_api_username, ewb_api_password
)
SELECT
  s.organization_id,
  NULLIF(btrim(e ->> 'api_client_id'), ''),
  NULLIF(e ->> 'api_client_secret', ''),
  NULLIF(btrim(e ->> 'api_username'), ''),
  NULLIF(e ->> 'api_password', ''),
  NULLIF(btrim(e ->> 'ewb_api_client_id'), ''),
  NULLIF(e ->> 'ewb_api_client_secret', ''),
  NULLIF(btrim(e ->> 'ewb_api_username'), ''),
  NULLIF(e ->> 'ewb_api_password', '')
FROM (
  SELECT DISTINCT ON (organization_id) organization_id, COALESCE(sale_settings -> 'einvoice_settings', '{}'::jsonb) AS e
  FROM public.settings
  WHERE organization_id IS NOT NULL
  ORDER BY organization_id, updated_at DESC NULLS LAST
) s
JOIN public.organizations o ON o.id = s.organization_id
WHERE e ?| ARRAY['api_client_id', 'api_client_secret', 'api_username', 'api_password',
                 'ewb_api_client_id', 'ewb_api_client_secret', 'ewb_api_username', 'ewb_api_password']
ON CONFLICT (organization_id) DO NOTHING;

-- Yes / no marks for the screens (the e-way bill buttons check ewb_api_keys_saved).
UPDATE public.settings st
SET sale_settings = jsonb_set(
  COALESCE(st.sale_settings, '{}'::jsonb),
  '{einvoice_settings}',
  COALESCE(st.sale_settings -> 'einvoice_settings', '{}'::jsonb)
    || jsonb_build_object(
      'api_keys_saved', (public.portal_credentials_flags(st.organization_id) -> 'api_keys_saved'),
      'ewb_api_keys_saved', (public.portal_credentials_flags(st.organization_id) -> 'ewb_api_keys_saved')
    )
)
WHERE st.organization_id IN (SELECT organization_id FROM public.org_portal_credentials);
