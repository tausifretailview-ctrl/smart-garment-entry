-- Website → Enquiries: let shop admins/managers delete unneeded or test enquiries.
-- Same people who can change an enquiry's status (admin or manager of that shop).
GRANT DELETE ON TABLE public.website_enquiries TO authenticated;

DROP POLICY IF EXISTS "Admins and managers can delete website enquiries" ON public.website_enquiries;
CREATE POLICY "Admins and managers can delete website enquiries"
  ON public.website_enquiries FOR DELETE TO authenticated
  USING (
    organization_id IN (SELECT public.get_user_organization_ids(auth.uid()))
    AND (
      public.has_org_role(auth.uid(), organization_id, 'admin'::public.app_role)
      OR public.has_org_role(auth.uid(), organization_id, 'manager'::public.app_role)
    )
  );
