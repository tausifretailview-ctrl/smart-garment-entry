CREATE POLICY "Managers can update settings" ON public.settings FOR UPDATE TO authenticated
USING (public.has_org_role((SELECT auth.uid()), organization_id, 'manager'::app_role))
WITH CHECK (public.has_org_role((SELECT auth.uid()), organization_id, 'manager'::app_role));