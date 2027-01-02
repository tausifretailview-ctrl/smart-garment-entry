-- SQL 249 (2 Jan 2027, security check): two internal stock functions could be called by any login.
--
-- Both are helpers other database functions use. The app never calls them, and neither checks the
-- caller's shop. They were closed to logins before, but were opened again when a later SQL
-- re-created them (the database gives every re-created function back to logged-in users):
--   _stock_transfer_return_to_sender(transfer id)  adds a transfer's qty back to the sending shop,
--                                                  each time it is called, without cancelling it
--   reconcile_variant_stock_qty(item id)           rewrites one item's stock from its bills
--
-- This takes them away from logged-in and logged-out users. Reject / Cancel stock transfer and
-- stock reconciliation keep working: they run as the database owner.
-- No stock, bill or setting is changed. Any error changes nothing. Safe to run more than once.
-- Undo: GRANT EXECUTE ON FUNCTION <name> TO authenticated;

DO $close$
DECLARE
  r record;
  v_caller text;
BEGIN
  FOR r IN
    SELECT p.oid, p.proname, p.oid::regprocedure::text AS sig
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN ('_stock_transfer_return_to_sender', 'reconcile_variant_stock_qty',
                        'reconcile_variant_stock_qty_shop')
  LOOP
    -- A function that runs as the user and calls this one would stop working: do nothing then.
    SELECT string_agg(c.oid::regprocedure::text, ', ') INTO v_caller
    FROM pg_proc c
    WHERE c.pronamespace = 'public'::regnamespace
      AND NOT c.prosecdef
      AND c.oid <> r.oid
      AND c.prosrc ~ ('\m' || r.proname || '\M');
    IF v_caller IS NOT NULL THEN
      RAISE EXCEPTION '% is still used by %. Nothing was changed; send this message.', r.sig, v_caller;
    END IF;
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
  END LOOP;
END
$close$;

-- Both lines should say "closed".
SELECT p.proname AS function_name,
       CASE WHEN has_function_privilege('authenticated', p.oid, 'EXECUTE')
              OR has_function_privilege('anon', p.oid, 'EXECUTE')
            THEN 'STILL OPEN' ELSE 'closed' END AS logins
FROM pg_proc p
WHERE p.pronamespace = 'public'::regnamespace
  AND p.proname IN ('_stock_transfer_return_to_sender', 'reconcile_variant_stock_qty')
ORDER BY 1;
