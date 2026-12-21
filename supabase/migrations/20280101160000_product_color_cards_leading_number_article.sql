-- SQL 206: Product Master → Photos: a number at the start of the name is the article (Dec 2026).
--
-- The Photos page takes size words out of the product name to find the article ("1490 (3095) 10"
-- → "1490 (3095)"). It also took out the FIRST word when it looked like a size, so GO RIDE
-- "4 STAR" and "7 STAR" both became "STAR" and were put on one card with one photo (and 4 and 7
-- were listed as sizes).
--
-- * get_product_color_cards: same parameters and columns as SQL 167. The first word of the name
--   is never taken out as a size. Size words later in the name are still taken out as before.
--   Nothing else changes (search, filters, photos, paging). Read-only. Safe to run more than once.
-- Photos already saved are not changed: a photo saved on the old combined card is on both
-- articles, so after running, look at the 7 STAR cards and use Change / remove where the 4 STAR
-- photo is showing.

CREATE OR REPLACE FUNCTION public.get_product_color_cards(
  p_org_id uuid,
  p_search text DEFAULT NULL,
  p_only_missing boolean DEFAULT false,
  p_limit integer DEFAULT 60,
  p_offset integer DEFAULT 0,
  p_brand text DEFAULT NULL,
  p_category text DEFAULT NULL,
  p_color text DEFAULT NULL,
  p_photo text DEFAULT 'all'
)
RETURNS TABLE (
  product_id uuid,
  product_name text,
  brand text,
  category text,
  style text,
  color text,
  image_url text,
  product_image_url text,
  sizes text,
  stock_qty numeric,
  total_count bigint,
  all_count bigint,
  with_photo_count bigint,
  product_ids uuid[],
  product_count integer,
  photo_count integer,
  brand_count integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
  -- Each word of the search is matched on its own, in any field ("PURE 814 BLACK 8").
  v_words text[] := CASE WHEN nullif(btrim(coalesce(p_search, '')), '') IS NULL THEN NULL
                         ELSE regexp_split_to_array(lower(btrim(p_search)), '\s+') END;
  v_brand text := lower(nullif(btrim(coalesce(p_brand, '')), ''));
  v_category text := lower(nullif(btrim(coalesce(p_category, '')), ''));
  v_color text := lower(nullif(btrim(coalesce(p_color, '')), ''));
  v_photo text := CASE WHEN coalesce(p_only_missing, false) THEN 'missing' ELSE lower(coalesce(p_photo, 'all')) END;
BEGIN
  IF p_org_id IS NULL THEN
    RAISE EXCEPTION 'p_org_id is required';
  END IF;
  IF auth.role() = 'anon'
     OR (auth.role() = 'authenticated'
         AND NOT (p_org_id IN (SELECT public.get_user_organization_ids(auth.uid())))) THEN
    RAISE EXCEPTION 'Not authorized for this organization' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH prod AS (
    -- Every product of the shop: a card holds all products of its name, also under a filter.
    -- fhit = this product matches the brand / category filters. The search is matched per card
    -- (below), so a colour or size word picks that card, not every colour of the product.
    SELECT p.id, p.product_name, p.brand, p.category, p.style, p.color, p.image_url, p.created_at,
           ((v_brand IS NULL OR lower(btrim(coalesce(p.brand, ''))) = v_brand)
            AND (v_category IS NULL OR lower(btrim(coalesce(p.category, ''))) = v_category)) AS fhit,
           -- Words the search looks in: name, brand, style (article no.), category, HSN.
           CASE WHEN v_words IS NOT NULL THEN
             lower(concat_ws(' ', p.product_name, p.brand, p.style, p.category, p.hsn_code))
           END AS ptext,
           CASE WHEN v_words IS NOT NULL THEN
             ARRAY(SELECT lower(btrim(v.barcode)) FROM product_variants v
                   WHERE v.product_id = p.id AND v.deleted_at IS NULL AND nullif(btrim(v.barcode), '') IS NOT NULL)
           END AS bcodes
    FROM products p
    WHERE p.organization_id = p_org_id
      AND p.deleted_at IS NULL
      AND p.product_type IS DISTINCT FROM 'service'
  ),
  -- Colour of each size: the size's own colour, else the product's.
  vcol AS (
    SELECT prod.id AS pid, btrim(coalesce(nullif(btrim(v.color), ''), prod.color, '')) AS col,
           nullif(nullif(btrim(coalesce(v.size, '')), ''), 'None') AS size, coalesce(v.stock_qty, 0) AS stock
    FROM prod
    JOIN product_variants v ON v.product_id = prod.id AND v.deleted_at IS NULL AND v.active IS DISTINCT FROM false
  ),
  -- The shop's size words, so a size typed in a product name can be taken out of it.
  size_words AS (
    SELECT DISTINCT lower(vcol.size) AS w FROM vcol WHERE vcol.size IS NOT NULL
  ),
  pcards AS (
    -- One card per product colour whatever its case ("BK" / "bk"); shown as typed, capitals preferred.
    SELECT vcol.pid, (array_agg(vcol.col ORDER BY (vcol.col = upper(vcol.col)) DESC, vcol.col))[1] AS col,
           array_remove(array_agg(DISTINCT vcol.size), NULL) AS size_arr,
           sum(vcol.stock) AS stock
    FROM vcol
    GROUP BY vcol.pid, lower(vcol.col)
    UNION ALL
    -- A product with no sizes yet still gets one card.
    SELECT prod.id, btrim(coalesce(prod.color, '')), ARRAY[]::text[], 0
    FROM prod
    WHERE NOT EXISTS (SELECT 1 FROM vcol WHERE vcol.pid = prod.id)
  ),
  -- The product name without the card's colour ("1490 (3095) 10 BLACK" → "1490 (3095) 10").
  named AS (
    SELECT pc.pid, pc.col, pc.size_arr, pc.stock, prod.product_name, prod.brand, prod.category, prod.style,
           prod.image_url AS p_img, prod.created_at, prod.fhit, prod.ptext, prod.bcodes,
           CASE WHEN pc.col = '' THEN prod.product_name
                ELSE regexp_replace(prod.product_name,
                       '\m' || regexp_replace(pc.col, '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g') || '\M', ' ', 'gi')
           END AS name_nc
    FROM pcards pc
    JOIN prod ON prod.id = pc.pid
  ),
  words AS (
    SELECT n.pid, lower(n.col) AS lc, t.w, t.ord,
           -- The first word is always part of the article: "4 STAR" and "7 STAR" are two
           -- articles, not "STAR" in size 4 and 7 (SQL 206).
           (t.ord > 1
            AND (lower(t.w) IN (SELECT size_words.w FROM size_words)
                 OR t.w ~ '^[0-9]{1,2}([.][05])?$'
                 OR upper(t.w) IN ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '2XL', '3XL', '4XL', '5XL'))) AS is_size
    FROM named n
    CROSS JOIN LATERAL regexp_split_to_table(btrim(n.name_nc), '\s+') WITH ORDINALITY AS t(w, ord)
    WHERE t.w <> ''
  ),
  article AS (
    SELECT words.pid, words.lc,
           string_agg(words.w, ' ' ORDER BY words.ord) FILTER (WHERE NOT words.is_size) AS art,
           array_remove(array_agg(words.w) FILTER (WHERE words.is_size), NULL) AS name_sizes
    FROM words
    GROUP BY words.pid, words.lc
  ),
  keyed AS (
    SELECT n.*, ci.image_url AS c_img, ci.updated_at AS c_at,
           coalesce(nullif(btrim(a.art), ''), nullif(btrim(n.name_nc), ''), n.product_name) AS art,
           n.size_arr || coalesce(a.name_sizes, ARRAY[]::text[]) AS all_sizes,
           nullif(btrim(coalesce(n.brand, '')), '') AS brand_set,
           -- Name + colour. The brand is not in the key: the same product under another brand,
           -- MRP or sale price is the same card.
           lower(coalesce(nullif(btrim(a.art), ''), nullif(btrim(n.name_nc), ''), n.product_name)) || '|' ||
             lower(n.col) AS gkey,
           -- hit = the filters match and every search word is found in the product's name, brand,
           -- style, category or HSN, in this card's colour, as one of its sizes, or as a barcode.
           (n.fhit AND (
             v_words IS NULL
             OR NOT EXISTS (
               SELECT 1 FROM unnest(v_words) AS q(w)
               WHERE NOT (
                 strpos(n.ptext, q.w) > 0
                 OR strpos(lower(n.col), q.w) > 0
                 OR q.w = ANY (SELECT lower(s) FROM unnest(n.size_arr || coalesce(a.name_sizes, ARRAY[]::text[])) AS s)
                 OR q.w = ANY (n.bcodes)
               )
             )
             -- A barcode typed whole, as before.
             OR lower(v_q) = ANY (n.bcodes)
           )) AS hit
    FROM named n
    LEFT JOIN article a ON a.pid = n.pid AND a.lc = lower(n.col)
    LEFT JOIN product_color_images ci
      ON ci.product_id = n.pid AND lower(btrim(ci.color)) = lower(n.col)
    WHERE v_color IS NULL OR lower(n.col) = v_color
  ),
  gsizes AS (
    SELECT d.gkey,
           string_agg(d.s, ', ' ORDER BY (d.s ~ '^[0-9]+([.][0-9]+)?$') DESC,
                      CASE WHEN d.s ~ '^[0-9]+([.][0-9]+)?$' THEN d.s::numeric END, d.s) AS sizes
    FROM (SELECT DISTINCT keyed.gkey, upper(s) AS s FROM keyed CROSS JOIN LATERAL unnest(keyed.all_sizes) AS s) d
    GROUP BY d.gkey
  ),
  grp AS (
    SELECT k.gkey,
           (array_agg(k.pid ORDER BY k.c_img IS NULL, k.created_at DESC, k.product_name))[1] AS pid,
           array_agg(k.pid ORDER BY k.created_at DESC, k.product_name) AS pids,
           (array_agg(k.art ORDER BY k.created_at DESC, k.product_name))[1] AS art,
           (count(DISTINCT lower(k.brand_set)))::integer AS n_brand,
           (array_agg(k.brand_set ORDER BY k.created_at DESC) FILTER (WHERE k.brand_set IS NOT NULL))[1] AS brand,
           (array_agg(k.category ORDER BY k.created_at DESC))[1] AS category,
           (array_agg(k.style ORDER BY k.created_at DESC))[1] AS style,
           (array_agg(k.col ORDER BY (k.col = upper(k.col)) DESC, k.col))[1] AS col,
           (array_agg(k.c_img ORDER BY k.c_at DESC NULLS LAST) FILTER (WHERE k.c_img IS NOT NULL))[1] AS c_img,
           (array_agg(k.p_img ORDER BY k.created_at DESC) FILTER (WHERE nullif(btrim(k.p_img), '') IS NOT NULL))[1] AS p_img,
           sum(k.stock) AS stock,
           max(k.created_at) AS created_at,
           count(*)::integer AS n,
           (count(*) FILTER (WHERE k.c_img IS NOT NULL))::integer AS n_photo
    FROM keyed k
    GROUP BY k.gkey
    -- Shown when at least one product of the card matches the filters and the search.
    HAVING bool_or(k.hit)
  ),
  filtered AS (
    SELECT * FROM grp
    WHERE v_photo = 'all'
       OR (v_photo = 'missing' AND grp.c_img IS NULL)
       OR (v_photo = 'with' AND grp.c_img IS NOT NULL)
  )
  SELECT f.pid, f.art, CASE WHEN f.n_brand = 1 THEN f.brand END, f.category, f.style, f.col, f.c_img, f.p_img, gs.sizes, f.stock,
         count(*) OVER (),
         (SELECT count(*) FROM grp),
         (SELECT count(*) FROM grp WHERE grp.c_img IS NOT NULL),
         f.pids, f.n, f.n_photo, f.n_brand
  FROM filtered f
  LEFT JOIN gsizes gs ON gs.gkey = f.gkey
  ORDER BY f.created_at DESC, f.art, f.col
  LIMIT GREATEST(1, LEAST(coalesce(p_limit, 60), 200))
  OFFSET GREATEST(0, coalesce(p_offset, 0));
END;
$$;

REVOKE ALL ON FUNCTION public.get_product_color_cards(uuid, text, boolean, integer, integer, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_product_color_cards(uuid, text, boolean, integer, integer, text, text, text, text) TO authenticated, service_role;

-- Check (read-only) after running: GO RIDE 4 STAR and 7 STAR are separate cards.
--   SELECT product_name, color, sizes, image_url IS NOT NULL AS has_photo
--   FROM public.get_product_color_cards('<your organization id>', 'STAR', p_brand => 'GO RIDE');
