-- User Rights: a manager sets rights for staff logins only.
--
-- Since 20261023170000 a shop manager could write ANY row of user_permissions in the shop:
-- their own, another manager's, and the shop admin's / owner's. A manager could give themselves
-- every right, or cut the owner's (Patel R Choice review, Nov 2026).
--
-- Now: shop admins and platform admins manage every login's rights. A manager manages only
-- logins whose role in that shop is "user" (cashier / staff), never their own row. Managers can
-- still read the rights of the shop's logins, and everyone reads their own row.

CREATE OR REPLACE FUNCTION public.can_manage_user_rights(p_organization_id uuid, p_target_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.has_org_role(auth.uid(), p_organization_id, 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'platform_admin'::public.app_role)
    OR (
      public.has_org_role(auth.uid(), p_organization_id, 'manager'::public.app_role)
      AND p_target_user_id IS DISTINCT FROM auth.uid()
      AND NOT public.has_org_role(p_target_user_id, p_organization_id, 'admin'::public.app_role)
      AND NOT public.has_org_role(p_target_user_id, p_organization_id, 'manager'::public.app_role)
    );
$$;

REVOKE ALL ON FUNCTION public.can_manage_user_rights(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_manage_user_rights(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_user_rights(uuid, uuid) TO service_role;

DROP POLICY IF EXISTS "Admins can manage user permissions" ON public.user_permissions;
DROP POLICY IF EXISTS "Org admins and managers can manage user permissions" ON public.user_permissions;
DROP POLICY IF EXISTS "Org admins and managers can read user permissions" ON public.user_permissions;
DROP POLICY IF EXISTS "Rights are set by admins; managers set staff rights" ON public.user_permissions;

CREATE POLICY "Org admins and managers can read user permissions"
ON public.user_permissions
FOR SELECT
USING (
  public.has_org_role(auth.uid(), organization_id, 'admin'::public.app_role)
  OR public.has_org_role(auth.uid(), organization_id, 'manager'::public.app_role)
  OR public.has_role(auth.uid(), 'platform_admin'::public.app_role)
);

CREATE POLICY "Rights are set by admins; managers set staff rights"
ON public.user_permissions
FOR ALL
USING (public.can_manage_user_rights(organization_id, user_id))
WITH CHECK (public.can_manage_user_rights(organization_id, user_id));

-- Keep own-row SELECT (idempotent if already present)
DROP POLICY IF EXISTS "Users can view their own permissions" ON public.user_permissions;
CREATE POLICY "Users can view their own permissions"
ON public.user_permissions
FOR SELECT
USING (user_id = auth.uid());
