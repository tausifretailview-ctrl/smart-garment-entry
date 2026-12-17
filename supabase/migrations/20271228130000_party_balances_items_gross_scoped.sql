-- Customer Balances (get_customer_party_balances_all) speed: scope items_gross in the live
-- _get_customer_party_balances_rows(uuid, text) to bills with sale_return_adjust > 0.
-- items_gross is only read by the sale_return_adjust gate, which needs sale_return_adjust > 0,
-- so balances are unchanged. Live plan (SM HAIR, 11k bills): items_gross seq-scanned all
-- sale_items, ~150 of 340 ms. The live body was patched in place before, so this patches the
-- text the same way (marker /* items-gross-scoped */, idempotent).

DO $patch$
DECLARE
  v_oid oid;
  d text;
  n int;
  marker constant text := '/* items-gross-scoped */';
  pat constant text :=
    '(INNER JOIN public\.sales s2\s+ON s2\.id = si\.sale_id\s+AND s2\.organization_id = (\$1|p_organization_id))(\s+WHERE si\.deleted_at IS NULL\s+GROUP BY si\.sale_id)';
  repl constant text :=
    '\1' || chr(10) || '     AND COALESCE(s2.sale_return_adjust, 0) > 0 /* items-gross-scoped */\3';
BEGIN
  SELECT p.oid INTO v_oid
  FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace AND ns.nspname = 'public'
  WHERE p.proname = '_get_customer_party_balances_rows'
    AND pg_get_function_identity_arguments(p.oid) = 'p_organization_id uuid, p_search text';
  d := pg_get_functiondef(v_oid);
  IF position(marker IN d) > 0 THEN
    RAISE NOTICE 'already scoped; nothing to do';
    RETURN;
  END IF;
  -- items_gross must only be used by the sale_return_adjust gate (sale_return_adjust > 0).
  IF (SELECT count(*) FROM regexp_matches(d, '\mig\.gross\M', 'g')) <> 2
     OR (SELECT count(*) FROM regexp_matches(d, 'LEFT JOIN items_gross ig', 'g')) <> 1 THEN
    RAISE EXCEPTION 'SQL 192: items_gross is used differently than expected; nothing changed. Send this to Claude.';
  END IF;
  n := (SELECT count(*) FROM regexp_matches(d, pat, 'g'));
  IF n <> 1 THEN
    RAISE EXCEPTION 'SQL 192: found % items_gross blocks (expected 1); nothing changed. Send this to Claude.', n;
  END IF;
  EXECUTE regexp_replace(d, pat, repl);
END
$patch$;
