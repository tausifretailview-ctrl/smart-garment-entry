-- SQL 162 — Review B24 (Dec 2026), step 2: take the GST portal logins out of settings.
--
-- RUN ONLY AFTER SQL 161 AND AFTER the server functions generate-einvoice, cancel-einvoice,
-- einvoice-note, eway-bill and test-einvoice-connection of this PR are deployed. The old
-- functions read the logins from settings; once this has run they would find none.
--
-- 1. Copies the logins still in settings into org_portal_credentials again (one changed in
--    Settings on an old screen after SQL 161 wins over the copy made then).
-- 2. Removes the eight login keys from settings.sale_settings.einvoice_settings for every shop,
--    so no user can read them any more, and refreshes the yes / no marks.
--
-- Safe to run more than once.
-- UNDO: the logins stay in org_portal_credentials; nothing to restore.

INSERT INTO public.org_portal_credentials AS t (
  organization_id, api_client_id, api_client_secret, api_username, api_password,
  ewb_api_client_id, ewb_api_client_secret, ewb_api_username, ewb_api_password, updated_at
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
  NULLIF(e ->> 'ewb_api_password', ''),
  now()
FROM (
  SELECT DISTINCT ON (organization_id) organization_id, COALESCE(sale_settings -> 'einvoice_settings', '{}'::jsonb) AS e
  FROM public.settings
  WHERE organization_id IS NOT NULL
  ORDER BY organization_id, updated_at DESC NULLS LAST
) s
JOIN public.organizations o ON o.id = s.organization_id
WHERE e ?| ARRAY['api_client_id', 'api_client_secret', 'api_username', 'api_password',
                 'ewb_api_client_id', 'ewb_api_client_secret', 'ewb_api_username', 'ewb_api_password']
ON CONFLICT (organization_id) DO UPDATE SET
  api_client_id = COALESCE(EXCLUDED.api_client_id, t.api_client_id),
  api_client_secret = COALESCE(EXCLUDED.api_client_secret, t.api_client_secret),
  api_username = COALESCE(EXCLUDED.api_username, t.api_username),
  api_password = COALESCE(EXCLUDED.api_password, t.api_password),
  ewb_api_client_id = COALESCE(EXCLUDED.ewb_api_client_id, t.ewb_api_client_id),
  ewb_api_client_secret = COALESCE(EXCLUDED.ewb_api_client_secret, t.ewb_api_client_secret),
  ewb_api_username = COALESCE(EXCLUDED.ewb_api_username, t.ewb_api_username),
  ewb_api_password = COALESCE(EXCLUDED.ewb_api_password, t.ewb_api_password),
  updated_at = now();

UPDATE public.settings
SET sale_settings = jsonb_set(
  COALESCE(sale_settings, '{}'::jsonb),
  '{einvoice_settings}',
  COALESCE(sale_settings -> 'einvoice_settings', '{}'::jsonb)
    - ARRAY['api_client_id', 'api_client_secret', 'api_username', 'api_password',
            'ewb_api_client_id', 'ewb_api_client_secret', 'ewb_api_username', 'ewb_api_password']
)
WHERE COALESCE(sale_settings -> 'einvoice_settings', '{}'::jsonb)
  ?| ARRAY['api_client_id', 'api_client_secret', 'api_username', 'api_password',
           'ewb_api_client_id', 'ewb_api_client_secret', 'ewb_api_username', 'ewb_api_password'];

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
