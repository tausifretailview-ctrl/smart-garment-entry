-- A shop that was replaced by another one (organizations.settings.moved_to_slug): the link its old
-- login link should open instead.
--
-- The shop login page reads this before sign-in. It has its own small function because
-- get_org_public_info returns only a fixed list of settings keys (store theme, banners, …), so
-- "moved_to_slug" never reached the login page and the old link did not move (Patel R Choice).
-- Returns the present shop's link, or NULL when the shop has not moved, the link is unknown, or
-- the shop it points to is suspended or missing.

CREATE OR REPLACE FUNCTION public.get_org_moved_to_slug(p_slug text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT n.slug
    FROM public.organizations o
    JOIN public.organizations n
      ON lower(n.slug) = lower(btrim(o.settings ->> 'moved_to_slug'))
   WHERE p_slug IS NOT NULL
     AND lower(o.slug) = lower(btrim(p_slug))
     AND n.id <> o.id
     AND coalesce(n.is_suspended, false) = false
   LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_org_moved_to_slug(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_org_moved_to_slug(text) TO anon;
GRANT EXECUTE ON FUNCTION public.get_org_moved_to_slug(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_org_moved_to_slug(text) TO service_role;
