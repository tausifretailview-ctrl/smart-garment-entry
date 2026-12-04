-- SQL 138 (part A): merge_products kept joining DIFFERENT barcodes of the same colour + size into
-- one item on the live database (Lucky Sales FLEXI C1, 04-12-2026: 17 cloth rolls joined into
-- other rolls). The repo fix 20261225090000_merge_products_keep_distinct_barcodes never reached
-- the live function (later edits, like the 03-01-2027 role guard, patch the LIVE definition).
-- This patches the live definition the same way: a source item joins a kept item only when the
-- barcode is the same, or the source has no barcode; otherwise it is moved as its own item.
-- Keeps the admin/manager guard and any other live fix. Safe to run more than once.
-- (The Lucky Sales roll repair, part B, was run once by hand; it is data, not schema.)

DO $merge_keep_barcodes$
DECLARE
  r record;
  v_def text;
  v_src text;
  v_new_src text;
  v_hits int;
  v_auth_had boolean;
  v_anon_had boolean;
  marker constant text := '-- SQL 138: a different barcode is a different item';
BEGIN
  FOR r IN
    SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'merge_products'
  LOOP
    v_def := pg_get_functiondef(r.oid);
    SELECT prosrc INTO v_src FROM pg_proc WHERE oid = r.oid;
    IF position(marker IN v_src) > 0 OR position('v_src_variant.barcode' IN v_src) > 0 THEN
      RAISE NOTICE 'merge_products already keeps different barcodes apart';
      CONTINUE;
    END IF;
    v_hits := (SELECT count(*) FROM regexp_matches(v_src, 'AND\s+size\s*=\s*v_src_variant\.size', 'g'));
    IF v_hits <> 1 THEN
      RAISE EXCEPTION 'merge_products: size match found % times (expected 1) - nothing changed', v_hits;
    END IF;
    v_new_src := regexp_replace(
      v_src,
      'AND\s+size\s*=\s*v_src_variant\.size',
      'AND size = v_src_variant.size' || E'\n'
        || '      ' || marker || E'\n'
        || '      AND (COALESCE(v_src_variant.barcode, '''') = '''' OR barcode = v_src_variant.barcode)');
    IF position(v_src IN v_def) = 0 THEN
      RAISE EXCEPTION 'merge_products: body not found in definition - nothing changed';
    END IF;
    v_auth_had := has_function_privilege('authenticated', r.oid, 'EXECUTE');
    v_anon_had := has_function_privilege('anon', r.oid, 'EXECUTE');
    EXECUTE overlay(v_def PLACING v_new_src FROM position(v_src IN v_def) FOR length(v_src));
    IF NOT v_auth_had THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, authenticated', r.oid::regprocedure);
    END IF;
    IF NOT v_anon_had THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', r.oid::regprocedure);
    END IF;
    RAISE NOTICE 'merge_products: different barcodes are now kept apart';
  END LOOP;
END
$merge_keep_barcodes$;
