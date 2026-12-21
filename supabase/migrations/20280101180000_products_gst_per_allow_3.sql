-- Allow the 3% GST slab on products (gold / silver jewellery, necklaces, etc.).
--
-- products_gst_per_check only allowed 0, 5, 12, 18, 28, 40, so a Purchase Excel import row
-- (or a product form) with GST 3% was refused: "GST % 3 is not allowed".
-- This replaces the check with the same list plus 3. Safe to run more than once.
-- UNDO: ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_gst_per_check;
--       ALTER TABLE public.products ADD CONSTRAINT products_gst_per_check
--         CHECK (gst_per IN (0, 5, 12, 18, 28, 40)) NOT VALID;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.products'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ~* '\mgst_per\M'
  LOOP
    EXECUTE format('ALTER TABLE public.products DROP CONSTRAINT %I', r.conname);
    RAISE NOTICE 'Dropped %', r.conname;
  END LOOP;

  ALTER TABLE public.products
    ADD CONSTRAINT products_gst_per_check CHECK (gst_per IN (0, 3, 5, 12, 18, 28, 40));
  RAISE NOTICE 'products_gst_per_check now allows 0, 3, 5, 12, 18, 28, 40';
END $$;
