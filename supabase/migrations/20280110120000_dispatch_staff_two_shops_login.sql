-- SQL 226: Dispatch app staff of two shops use one login (Jindal Trading + DEEJAY & SONS, 26 Dec 2026).
--
-- Employee Master now offers "Use same login" for a Dispatch App employee too (it was only for
-- Field Sales salesmen), so one login is a member of both shops and the Dispatch app shows the
-- shop switch. On the second shop's Dispatch login page, the typed mobile number first becomes
-- that shop's own mobile login, which does not exist; the page then asks this function for the
-- number's login linked from the other shop. Before, the function listed only Field Sales
-- salesmen; now it also lists Dispatch App staff.
--
-- Needs SQL 187 (field_sales_mobile_logins) and SQL 201 (employees.dispatch_app_access).
-- Safe to run more than once. Undo: run field_sales_mobile_logins of
-- 20271224120000_field_sales_two_shops_login.sql (SQL 187) again.

CREATE OR REPLACE FUNCTION public.field_sales_mobile_logins(p_organization_id uuid, p_mobile text)
RETURNS SETOF text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_digits text := regexp_replace(coalesce(p_mobile, ''), '\D', '', 'g');
BEGIN
  IF length(v_digits) = 12 AND left(v_digits, 2) = '91' THEN
    v_digits := substr(v_digits, 3);
  ELSIF length(v_digits) = 11 AND left(v_digits, 1) = '0' THEN
    v_digits := substr(v_digits, 2);
  END IF;
  IF p_organization_id IS NULL OR length(v_digits) < 8 OR length(v_digits) > 15 THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT DISTINCT lower(u.email)::text
  FROM public.employees e
  JOIN public.organization_members m
    ON m.organization_id = e.organization_id AND m.user_id = e.user_id
  JOIN auth.users u ON u.id = e.user_id
  WHERE e.organization_id = p_organization_id
    AND (e.field_sales_access = true OR e.dispatch_app_access = true)
    AND e.deleted_at IS NULL
    AND lower(u.email) LIKE v_digits || '.%@fieldsales.ezzy.shop'
  LIMIT 5;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.field_sales_mobile_logins(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.field_sales_mobile_logins(uuid, text) TO anon, authenticated, service_role;
