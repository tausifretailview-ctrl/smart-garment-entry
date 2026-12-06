-- Review photos no longer reveal the bill, and a shop cannot lift its own suspension.
--
-- Two faults found in the December 2026 code review.
--
-- 1. Review photos. A customer's review photo was stored in a folder named after the bill's id,
--    and the photo's public address (shown with the review on the shop's website) carried that
--    id. The bill id is all that the invoice link needs, so anyone who saw a review photo could
--    open that customer's full invoice. The storage rule also let anyone list every folder.
--    Now:
--      - each bill gets its own random photo folder (review_photo_folders); the bill id is not
--        in the address of a new photo;
--      - an upload is accepted only into such a folder;
--      - nobody can list the review-photos folders (a photo still opens by its own address);
--      - a photo stored the old way is no longer sent to the public website. The shop still
--        sees it in its own Reviews screen, and the customer can add the photo again from the
--        review link.
-- 2. Suspension. The shop admin's right to edit the shop's own row (name, link, settings) also
--    let them set is_suspended back to false with a direct request; only the screen stopped
--    them. A trigger now refuses a change of is_suspended / suspension_reason unless it comes
--    from Ezzy ERP (platform admin, or SQL run on the server).
--
-- A database where the product reviews SQL (20270501120000) was never run has no review
-- photos and none of the review functions: the photo steps then only prepare the folder table,
-- and this file must be run again after that SQL if product reviews are switched on later
-- (that SQL writes the old upload rule and the old list policy).
--
-- Order: merge the app change first, then run this. An app copy from before the change uploads
-- into the bill-id folder, which this file refuses ("The photo could not be uploaded").
--
-- Undo (photos only): CREATE POLICY "Public can view review photos" ON storage.objects
--   FOR SELECT USING (bucket_id = 'review-photos');

-- 1. A random photo folder per bill ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.review_photo_folders (
  folder uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid NOT NULL UNIQUE REFERENCES public.sales(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Read and written only by the functions below.
ALTER TABLE public.review_photo_folders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.review_photo_folders FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_review_photo_folder(p_sale_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_folder uuid;
BEGIN
  IF p_sale_id IS NULL THEN
    RETURN NULL;
  END IF;
  -- The same bills the review form accepts.
  IF NOT EXISTS (
    SELECT 1
    FROM public.sales s
    WHERE s.id = p_sale_id
      AND s.deleted_at IS NULL
      AND coalesce(s.is_cancelled, false) = false
      AND lower(coalesce(s.payment_status, '')) <> 'hold'
  ) THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.review_photo_folders (sale_id)
  VALUES (p_sale_id)
  ON CONFLICT (sale_id) DO NOTHING;

  SELECT f.folder INTO v_folder
  FROM public.review_photo_folders f
  WHERE f.sale_id = p_sale_id;
  RETURN v_folder;
END;
$$;

REVOKE ALL ON FUNCTION public.get_review_photo_folder(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_review_photo_folder(uuid) TO anon, authenticated, service_role;

-- Upload path must be <the bill's photo folder>/<file>; a bill holds at most 30 photos.
CREATE OR REPLACE FUNCTION public.review_photo_upload_allowed(p_name text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_folder text := split_part(coalesce(p_name, ''), '/', 1);
  v_sale uuid;
  v_count int;
BEGIN
  IF v_folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN false;
  END IF;
  IF coalesce(p_name, '') !~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$' THEN
    RETURN false;
  END IF;
  SELECT s.id INTO v_sale
  FROM public.review_photo_folders f
  JOIN public.sales s ON s.id = f.sale_id
  WHERE f.folder = v_folder::uuid
    AND s.deleted_at IS NULL
    AND coalesce(s.is_cancelled, false) = false;
  IF v_sale IS NULL THEN
    RETURN false;
  END IF;
  SELECT count(*) INTO v_count
  FROM storage.objects o
  WHERE o.bucket_id = 'review-photos'
    AND o.name LIKE v_folder || '/%';
  RETURN v_count < 30;
END;
$$;

REVOKE ALL ON FUNCTION public.review_photo_upload_allowed(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.review_photo_upload_allowed(text) TO anon, authenticated, service_role;

-- Nobody lists the folders. The bucket is public, so a photo still opens by its own address.
DROP POLICY IF EXISTS "Public can view review photos" ON storage.objects;

-- The two live functions that read / check the photo address: only the named expression is
-- rewritten (pg_get_functiondef), so whatever else is live is kept.
DO $patch$
DECLARE
  v_fn record;
  v_live text;
  v_patched text;
BEGIN
  FOR v_fn IN
    SELECT p.oid, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.proname IN ('submit_public_product_review', 'get_public_product_reviews')
  LOOP
    v_live := pg_get_functiondef(v_fn.oid);
    v_patched := v_live;

    -- A review's photo must be in the bill's photo folder (was: the folder named by the bill id).
    IF v_fn.proname = 'submit_public_product_review' AND v_patched !~* 'review_photo_folders' THEN
      v_patched := regexp_replace(
        v_patched,
        '(review-photos/''\s*\|\|\s*)p_sale_id::text(\s*\|\|)',
        '\1coalesce((SELECT f.folder::text FROM public.review_photo_folders f WHERE f.sale_id = p_sale_id), ''-'')\2',
        'gi'
      );
    END IF;

    -- A photo whose address carries the bill id is not sent to the public website.
    IF v_fn.proname = 'get_public_product_reviews' AND v_patched !~* 'sh\.sale_id::text' THEN
      v_patched := regexp_replace(
        v_patched,
        '''photo_url''\s*,\s*sh\.photo_url\s*,',
        '''photo_url'', CASE WHEN sh.photo_url LIKE ''%/'' || sh.sale_id::text || ''/%'' THEN NULL ELSE sh.photo_url END,',
        'gi'
      );
    END IF;

    IF v_patched IS DISTINCT FROM v_live THEN
      EXECUTE v_patched;
      RAISE NOTICE 'review photos: % changed', v_fn.proname;
    END IF;
  END LOOP;
END
$patch$;

-- 2. Only Ezzy ERP suspends a shop or lifts a suspension ---------------------------------------

CREATE OR REPLACE FUNCTION public._organizations_keep_suspension()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (NEW.is_suspended IS DISTINCT FROM OLD.is_suspended
      OR NEW.suspension_reason IS DISTINCT FROM OLD.suspension_reason)
     -- A signed-in user who is not a platform admin. SQL run on the server and server
     -- functions (no signed-in user) pass.
     AND auth.uid() IS NOT NULL
     AND NOT public.has_role(auth.uid(), 'platform_admin'::public.app_role) THEN
    RAISE EXCEPTION 'Only Ezzy ERP can suspend a shop or lift a suspension' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public._organizations_keep_suspension() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_organizations_keep_suspension ON public.organizations;
CREATE TRIGGER trg_organizations_keep_suspension
  BEFORE UPDATE OF is_suspended, suspension_reason
  ON public.organizations
  FOR EACH ROW
  EXECUTE FUNCTION public._organizations_keep_suspension();

-- Result: every row should say "ok".
SELECT 'review photo folders table' AS item,
       CASE WHEN to_regclass('public.review_photo_folders') IS NOT NULL THEN 'ok' ELSE 'MISSING' END AS state
UNION ALL
SELECT 'folders cannot be listed',
       CASE WHEN EXISTS (
         SELECT 1 FROM pg_policies
         WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Public can view review photos'
       ) THEN 'STILL LISTABLE' ELSE 'ok' END
UNION ALL
SELECT 'review checks the photo folder',
       CASE WHEN NOT EXISTS (
         SELECT 1 FROM pg_proc p
         WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'submit_public_product_review'
       ) THEN 'ok (product reviews are not on this database)'
       WHEN EXISTS (
         SELECT 1 FROM pg_proc p
         WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'submit_public_product_review'
           AND pg_get_functiondef(p.oid) ~* 'review_photo_folders'
       ) THEN 'ok' ELSE 'NOT CHANGED' END
UNION ALL
SELECT 'old photo addresses kept off the website',
       CASE WHEN NOT EXISTS (
         SELECT 1 FROM pg_proc p
         WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'get_public_product_reviews'
       ) THEN 'ok (product reviews are not on this database)'
       WHEN EXISTS (
         SELECT 1 FROM pg_proc p
         WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'get_public_product_reviews'
           AND pg_get_functiondef(p.oid) ~* 'sh\.sale_id::text'
       ) THEN 'ok' ELSE 'NOT CHANGED' END
UNION ALL
SELECT 'suspension guard',
       CASE WHEN EXISTS (
         SELECT 1 FROM pg_trigger t
         WHERE t.tgrelid = 'public.organizations'::regclass AND t.tgname = 'trg_organizations_keep_suspension'
       ) THEN 'ok' ELSE 'MISSING' END;
