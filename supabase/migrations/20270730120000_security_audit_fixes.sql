-- Security fixes from the Dec 2026 audit (given to run by hand as "SQL 112"; applied on live 3 Dec 2026).
--
-- WHAT IT CLOSES
--   A. platform_assign_user_to_org: the "is the caller a platform admin?" check was made on an
--      id the caller sends. Any logged-in user of any shop could pass a platform admin's id and
--      make themselves platform admin, or admin of any shop. Now only the server (the
--      Platform Admin -> Create user screen works through it) may run it, and a direct call
--      from a login must be that login's own id.
--   B. Four maintenance jobs any logged-in user could run for ALL shops: delete audit logs
--      older than 45 days, mark running backups as failed, scan stock alerts for every shop
--      (it also returned every shop's name), lock or unlock any login. Server / scheduler only.
--   C. Three audit views showed EVERY shop's purchase bills / sale returns to anyone who could
--      read them, even without a login. They now follow the normal shop rules: a login sees its
--      own shop only (Supplier Ledger and Customer Audit Report keep working), a visitor nothing.
--   D. whatsapp_message_stats_backup_20261022 (an old backup copy) had no row security: anyone
--      could read and change it. Now closed to everyone but the server. The copy is kept.
--   E. Backup files: any staff login of the shop could download, replace and delete the shop's
--      full database backups. Now only the shop's admin and manager can download (the Backup
--      screen is theirs already); only the server writes and deletes.
--
-- Nothing else changes: no data is edited or removed. Safe to run more than once.
-- UNDO: A: re-run supabase/migrations/20270429120000_platform_assign_user_case_insensitive_email.sql
--       B: GRANT EXECUTE ON FUNCTION public.<name>(...) TO authenticated;
--       C: ALTER VIEW public.<name> SET (security_invoker = false); GRANT SELECT ON public.<name> TO anon;
--       D: ALTER TABLE public.whatsapp_message_stats_backup_20261022 DISABLE ROW LEVEL SECURITY;
--       E: re-run the three policies in supabase/migrations/20260216112533_92b8d454-d2e5-41a5-9446-3733445a5b11.sql

-- ───────────────────────────── A. platform_assign_user_to_org ─────────────────────────────
CREATE OR REPLACE FUNCTION public.platform_assign_user_to_org(
  p_user_email TEXT,
  p_org_id UUID,
  p_role app_role DEFAULT 'user',
  p_caller_id UUID DEFAULT auth.uid()
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_from_server boolean :=
       COALESCE(auth.role(), '') = 'service_role'
    OR COALESCE(current_setting('role', true), '') = 'service_role';
BEGIN
  -- p_caller_id is trusted only from the server (create-user checks the login first and passes
  -- it on). A login calling this directly can only speak for itself.
  IF NOT v_from_server
     AND (auth.uid() IS NULL OR p_caller_id IS DISTINCT FROM auth.uid()) THEN
    RAISE EXCEPTION 'Unauthorized: Only platform admins can assign users' USING ERRCODE = '42501';
  END IF;

  IF p_caller_id IS NULL OR NOT has_role(p_caller_id, 'platform_admin'::app_role) THEN
    RAISE EXCEPTION 'Unauthorized: Only platform admins can assign users' USING ERRCODE = '42501';
  END IF;

  SELECT id INTO v_user_id
  FROM auth.users
  WHERE lower(email) = lower(trim(p_user_email))
  LIMIT 1;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'User not found with email: %', p_user_email;
  END IF;

  INSERT INTO public.organization_members (organization_id, user_id, role)
  VALUES (p_org_id, v_user_id, p_role)
  ON CONFLICT (organization_id, user_id)
  DO UPDATE SET role = p_role;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (v_user_id, p_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  RETURN json_build_object(
    'success', true,
    'user_id', v_user_id,
    'org_id', p_org_id,
    'role', p_role
  );
END;
$$;

REVOKE ALL ON FUNCTION public.platform_assign_user_to_org(text, uuid, app_role, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.platform_assign_user_to_org(text, uuid, app_role, uuid)
  TO service_role;

-- ───────────────────── B. maintenance jobs: server / scheduler only ───────────────────────
DO $fix_b$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname IN ('purge_old_audit_logs', 'scan_stock_alerts_all_orgs',
                         'mark_stale_backups', 'record_login_attempt',
                         'cleanup_old_login_attempts')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
  END LOOP;
END
$fix_b$;

-- ───────────────────── C. audit views follow the reader's shop rules ──────────────────────
DO $fix_c$
DECLARE
  v text;
BEGIN
  FOREACH v IN ARRAY ARRAY['supplier_bill_payment_voucher_drift',
                           'sr_invoice_integrity_check',
                           'supplier_cn_bill_integrity_check']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public' AND c.relname = v AND c.relkind = 'v') THEN
      EXECUTE format('ALTER VIEW public.%I SET (security_invoker = true)', v);
      EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon', v);
      EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM authenticated', v);
      EXECUTE format('GRANT SELECT ON public.%I TO authenticated, service_role', v);
    END IF;
  END LOOP;
END
$fix_c$;

-- ───────────────────────── D. old backup copy: server only ────────────────────────────────
DO $fix_d$
BEGIN
  IF to_regclass('public.whatsapp_message_stats_backup_20261022') IS NOT NULL THEN
    ALTER TABLE public.whatsapp_message_stats_backup_20261022 ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.whatsapp_message_stats_backup_20261022 FROM PUBLIC, anon, authenticated;
  END IF;
END
$fix_d$;

-- ─────────────── E. backup files: admin / manager download, server writes ─────────────────
DROP POLICY IF EXISTS "Users can view own org backups" ON storage.objects;
DROP POLICY IF EXISTS "Service role can insert org backups" ON storage.objects;
DROP POLICY IF EXISTS "Service role can delete org backups" ON storage.objects;
DROP POLICY IF EXISTS "Admins and managers can download own org backups" ON storage.objects;

CREATE POLICY "Admins and managers can download own org backups"
ON storage.objects FOR SELECT
TO authenticated
USING (
  bucket_id = 'organization-backups'
  AND (storage.foldername(name))[1] IN (
    SELECT om.organization_id::text
      FROM public.organization_members om
     WHERE om.user_id = (SELECT auth.uid())
       AND om.role IN ('admin'::public.app_role, 'manager'::public.app_role)
  )
);

-- ───────────────────────────── Result (should all read as shown) ──────────────────────────
SELECT
  NOT has_function_privilege('authenticated',
        'public.platform_assign_user_to_org(text, uuid, app_role, uuid)', 'EXECUTE')
                                                              AS a_assign_closed_to_logins,   -- true
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('purge_old_audit_logs', 'scan_stock_alerts_all_orgs', 'mark_stale_backups',
                        'record_login_attempt', 'cleanup_old_login_attempts')
      AND has_function_privilege('authenticated', p.oid, 'EXECUTE'))
                                                              AS b_jobs_still_open,           -- 0
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'v'
      AND c.relname IN ('supplier_bill_payment_voucher_drift', 'sr_invoice_integrity_check',
                        'supplier_cn_bill_integrity_check')
      AND (has_table_privilege('anon', c.oid, 'SELECT')
           OR NOT COALESCE((SELECT o.option_value::boolean FROM pg_options_to_table(c.reloptions) o
                             WHERE o.option_name = 'security_invoker'), false)))
                                                              AS c_views_still_open,          -- 0
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity)
                                                              AS d_tables_without_row_security, -- 0
  (SELECT count(*) FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname IN ('Users can view own org backups', 'Service role can insert org backups',
                         'Service role can delete org backups'))
                                                              AS e_old_backup_rules_left;     -- 0
