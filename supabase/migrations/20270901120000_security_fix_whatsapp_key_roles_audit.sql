-- SQL 172 · Security fix 1 (security review, 9 Dec 2026).
--
-- 1. Ezzy's own WhatsApp key (platform_settings.default_whatsapp_api.access_token) was copied
--    into every new shop's whatsapp_api_settings row, which the shop's admins can read (Settings
--    -> WhatsApp shows it). The copy is removed and can no longer be saved: a trigger blanks any
--    shop row whose key is the platform key and marks the shop as using the shared WhatsApp,
--    which sends with the platform key read on the server (send-whatsapp, whatsapp-webhook,
--    sync / submit templates, and portal-auth / portal-order from this PR on).
--    The shop's copy of the platform webhook password is blanked the same way (nothing reads it).
-- 2. create_organization (a shop a logged-in user makes) also gave the user the all-shops
--    "admin" role in user_roles. That role is not needed for the new shop (the user is its admin
--    in organization_members) and the app treated it as admin in every other shop the user works
--    in. The line is removed from the live function; nothing else in it changes.
-- 3. log_audit could be called by any logged-in user to write a made-up line into any shop's
--    Activity Log. It is taken away from browser users. The database's own triggers and
--    functions, and the server functions, keep writing the log. If any function that runs as
--    the user still calls log_audit, this step is skipped and a NOTICE names it.
--
-- Deploy the portal-auth and portal-order server functions first (they read the platform key
-- on the server from this PR on), then run this. Safe to re-run.

-- 1 ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.whatsapp_key_for_compare(p_key text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT regexp_replace(regexp_replace(COALESCE(p_key, ''), '\s+', '', 'g'), '^bearer', '', 'i');
$$;

REVOKE ALL ON FUNCTION public.whatsapp_key_for_compare(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.whatsapp_settings_drop_platform_key()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_platform jsonb;
  v_key text;
  v_verify text;
BEGIN
  IF NEW.access_token IS NULL AND NEW.webhook_verify_token IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT setting_value INTO v_platform
  FROM public.platform_settings
  WHERE setting_key = 'default_whatsapp_api';
  IF v_platform IS NULL THEN
    RETURN NEW;
  END IF;

  v_key := public.whatsapp_key_for_compare(v_platform->>'access_token');
  IF v_key <> '' AND public.whatsapp_key_for_compare(NEW.access_token) = v_key THEN
    NEW.access_token := NULL;
    NEW.use_default_api := true;
  END IF;

  v_verify := NULLIF(btrim(COALESCE(v_platform->>'webhook_verify_token', '')), '');
  IF v_verify IS NOT NULL
     AND v_verify <> 'lovable_whatsapp_webhook'
     AND btrim(COALESCE(NEW.webhook_verify_token, '')) = v_verify THEN
    NEW.webhook_verify_token := NULL;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.whatsapp_settings_drop_platform_key() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_whatsapp_settings_drop_platform_key ON public.whatsapp_api_settings;
CREATE TRIGGER trg_whatsapp_settings_drop_platform_key
  BEFORE INSERT OR UPDATE ON public.whatsapp_api_settings
  FOR EACH ROW EXECUTE FUNCTION public.whatsapp_settings_drop_platform_key();

-- Existing copies.
DO $wa$
DECLARE
  v_platform jsonb;
  v_key text;
  v_verify text;
  v_keys int := 0;
  v_verifies int := 0;
BEGIN
  SELECT setting_value INTO v_platform
  FROM public.platform_settings
  WHERE setting_key = 'default_whatsapp_api';

  v_key := public.whatsapp_key_for_compare(v_platform->>'access_token');
  IF v_key <> '' THEN
    SELECT count(*) INTO v_keys FROM public.whatsapp_api_settings
    WHERE public.whatsapp_key_for_compare(access_token) = v_key;
  END IF;

  v_verify := NULLIF(btrim(COALESCE(v_platform->>'webhook_verify_token', '')), '');
  IF v_verify IS NOT NULL AND v_verify <> 'lovable_whatsapp_webhook' THEN
    SELECT count(*) INTO v_verifies FROM public.whatsapp_api_settings
    WHERE btrim(COALESCE(webhook_verify_token, '')) = v_verify;
    UPDATE public.whatsapp_api_settings
    SET webhook_verify_token = NULL
    WHERE btrim(COALESCE(webhook_verify_token, '')) = v_verify;
  END IF;

  IF v_key <> '' THEN
    UPDATE public.whatsapp_api_settings
    SET access_token = NULL, use_default_api = true
    WHERE public.whatsapp_key_for_compare(access_token) = v_key;
  END IF;

  RAISE NOTICE 'SQL 172: platform WhatsApp key removed from % shop(s), webhook password from % shop(s)',
    v_keys, v_verifies;
END
$wa$;

-- 2 ---------------------------------------------------------------------------------------------
DO $org$
DECLARE
  r record;
  v_def text;
  v_new text;
  v_pat text := 'INSERT\s+INTO\s+(public\.)?user_roles\s*\(\s*user_id\s*,\s*role\s*\)\s*VALUES\s*\(\s*p_user_id\s*,\s*''admin''(::(public\.)?app_role)?\s*\)\s*ON\s+CONFLICT\s*\(\s*user_id\s*,\s*role\s*\)\s*DO\s+NOTHING\s*;';
BEGIN
  FOR r IN
    SELECT p.oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'create_organization'
  LOOP
    v_def := pg_get_functiondef(r.oid);
    v_new := regexp_replace(v_def, v_pat,
      '-- SQL 172: no all-shops admin role (user_roles) for a shop a user makes', 'gi');
    IF v_new = v_def THEN
      RAISE NOTICE 'SQL 172: % has no all-shops admin line, nothing changed', r.oid::regprocedure;
    ELSE
      EXECUTE v_new;
      RAISE NOTICE 'SQL 172: % no longer gives the all-shops admin role', r.oid::regprocedure;
    END IF;
  END LOOP;
END
$org$;

-- 3 ---------------------------------------------------------------------------------------------
DO $audit$
DECLARE
  r record;
  v_callers text;
BEGIN
  -- A function that runs as the user (not SECURITY DEFINER) and calls log_audit would fail
  -- once the user may not call it; leave log_audit as it is then.
  SELECT string_agg(p.oid::regprocedure::text, ', ')
  INTO v_callers
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND NOT p.prosecdef
    AND p.proname <> 'log_audit'
    AND p.prosrc ~* 'log_audit\s*\(';

  IF v_callers IS NOT NULL THEN
    RAISE NOTICE 'SQL 172: log_audit left as it is; these functions run as the user and call it: %',
      v_callers;
    RETURN;
  END IF;

  FOR r IN
    SELECT p.oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'log_audit'
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.oid::regprocedure);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.oid::regprocedure);
    RAISE NOTICE 'SQL 172: % is no longer callable from the browser', r.oid::regprocedure;
  END LOOP;
END
$audit$;
