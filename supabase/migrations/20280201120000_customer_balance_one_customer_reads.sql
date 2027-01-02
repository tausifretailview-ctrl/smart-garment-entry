-- SQL 250 (2 Jan 2027): customer balances without reading the whole shop for every customer.
--
-- get_customer_financial_snapshot_batch (customer search in POS, Sale Bill, Payments) was the
-- second heaviest call since 31 Dec (3,327 calls, 431 ms each for up to 10 customers; 7.7 s at
-- worst). For EACH customer, reconcile_customer_balance and _customer_sale_return_credit_total
-- read every receipt, credit note and refund voucher of the shop, and every sale return.
--
-- The rules and the numbers do not change, only how much is read:
--   1) reconcile_customer_balance: receipts are first narrowed to the ones pointing at this
--      customer or this customer's bills (index on voucher_entries.reference_id). uuid columns
--      are compared as uuid, not as text, so their indexes can be used.
--   2) _org_sale_return_balance_remaining gets a version for one customer. Its totals were
--      already worked out customer by customer (20270520120000), so one customer alone gives the
--      same result. The whole-shop version now calls it, so there is one copy of the rules.
--   3) Three small helpers lose their "SET search_path". They use only built-in functions, and
--      with the setting Postgres makes a full function call for every voucher instead of reading
--      the rule inside the query. Do not add it back: Customer Balances takes twice as long.
--   4) get_organization_receivables_summary: bill items are totalled only for bills with a sale
--      return adjusted, the only ones where that total is used.
--
-- Live function bodies differ from the migration files in places, so this edits the LIVE text and
-- needs each place to be found exactly as expected. It works out balances before and after for the
-- 3 busiest shops, and if anything differs it stops and NOTHING is changed. Safe to run twice.

CREATE TEMP TABLE IF NOT EXISTS sql250_result (ord int, what text, before_ms int, after_ms int, result text);
TRUNCATE sql250_result;

DO $sql250$
DECLARE
  c_rec constant regprocedure := to_regprocedure('public.reconcile_customer_balance(uuid, uuid)');
  c_cn constant regprocedure := to_regprocedure('public._customer_sale_return_credit_total(uuid, uuid)');
  c_rem constant regprocedure := to_regprocedure('public._org_sale_return_balance_remaining(uuid)');
  c_sum constant regprocedure := to_regprocedure('public.get_organization_receivables_summary(uuid)');
  v_orgs uuid[];
  v_org uuid;
  v_def text;
  v_new text;
  v_n int;
  v_r record;
  v_t timestamptz;
  v_ms1 int;
  v_ms2 int;
  v_old jsonb := '{}';
  v_x jsonb;
  v_bad int;
BEGIN
  IF c_rec IS NULL OR c_cn IS NULL OR c_rem IS NULL
     OR to_regprocedure('public._get_customer_party_balances_rows(uuid, text)') IS NULL THEN
    RAISE EXCEPTION 'SQL 250: a balance function is missing. Nothing was changed; send this message.';
  END IF;
  IF (SELECT atttypid FROM pg_attribute
      WHERE attrelid = 'public.voucher_entries'::regclass AND attname = 'reference_id') <> 'uuid'::regtype THEN
    RAISE EXCEPTION 'SQL 250: voucher_entries.reference_id is not uuid. Nothing was changed; send this message.';
  END IF;
  IF pg_get_functiondef(c_rec) LIKE '%/* one customer receipts */%' THEN
    INSERT INTO sql250_result VALUES (0, 'Already installed earlier', NULL, NULL, 'nothing to do');
    RETURN;
  END IF;

  -- Logins' rights on every function touched here (an event trigger opens them on each change).
  CREATE TEMP TABLE sql250_rights ON COMMIT DROP AS
  SELECT p.oid::regprocedure AS fn,
         has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_ok,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_ok
  FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace
    AND p.proname IN ('reconcile_customer_balance', '_customer_sale_return_credit_total',
                      '_org_sale_return_balance_remaining', 'get_organization_receivables_summary',
                      '_is_settlement_memo_receipt', '_is_sale_day_receipt',
                      '_sale_return_remaining_credit_for_balance');

  ------------------------------------------------------------------ before
  SELECT array_agg(x.organization_id) INTO v_orgs
  FROM (SELECT organization_id FROM public.voucher_entries
        WHERE deleted_at IS NULL GROUP BY 1 ORDER BY count(*) DESC LIMIT 3) x;

  -- Per shop: 5 customers with a sale return, 5 with a voucher on their own name, 3 others.
  CREATE TEMP TABLE sql250_cust ON COMMIT DROP AS
  SELECT o.org, c.id, NULL::jsonb AS old_rows
  FROM unnest(v_orgs) AS o(org)
  CROSS JOIN LATERAL (
    (SELECT c.id FROM public.customers c
     WHERE c.organization_id = o.org AND c.deleted_at IS NULL
       AND EXISTS (SELECT 1 FROM public.sale_returns r WHERE r.organization_id = o.org
                   AND r.customer_id = c.id AND r.deleted_at IS NULL)
     ORDER BY md5(c.id::text) LIMIT 5)
    UNION
    (SELECT c.id FROM public.customers c
     WHERE c.organization_id = o.org AND c.deleted_at IS NULL
       AND EXISTS (SELECT 1 FROM public.voucher_entries v WHERE v.organization_id = o.org
                   AND v.reference_id = c.id AND v.deleted_at IS NULL)
     ORDER BY md5(c.id::text) LIMIT 5)
    UNION
    (SELECT c.id FROM public.customers c
     WHERE c.organization_id = o.org AND c.deleted_at IS NULL
     ORDER BY md5(c.id::text) LIMIT 3)
  ) c;

  v_t := clock_timestamp();
  UPDATE sql250_cust t
  SET old_rows = (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.source)
                  FROM public.reconcile_customer_balance(t.id, t.org) r);
  v_ms1 := extract(epoch FROM clock_timestamp() - v_t) * 1000;
  SELECT count(*) INTO v_n FROM sql250_cust;
  INSERT INTO sql250_result VALUES (1, v_n || ' customers of 3 busiest shops, one by one', v_ms1);

  FOREACH v_org IN ARRAY COALESCE(v_orgs, '{}') LOOP
    v_t := clock_timestamp();
    SELECT jsonb_build_object('bal', md5(string_agg(r::text, '|' ORDER BY r.out_customer_id)))
      INTO v_x FROM public._get_customer_party_balances_rows(v_org, NULL) r;
    INSERT INTO sql250_result
      SELECT 2, 'Customer Balances list: ' || o.name, extract(epoch FROM clock_timestamp() - v_t) * 1000
      FROM public.organizations o WHERE o.id = v_org;
    SELECT v_x || jsonb_build_object('rem', md5(string_agg(r::text, '|' ORDER BY r.sale_return_id)))
      INTO v_x FROM public._org_sale_return_balance_remaining(v_org) r;
    IF c_sum IS NOT NULL THEN
      v_t := clock_timestamp();
      EXECUTE 'SELECT $2 || jsonb_build_object(''sum'', (SELECT md5(r::text) FROM public.get_organization_receivables_summary($1) r))'
        INTO v_x USING v_org, v_x;
      INSERT INTO sql250_result
        SELECT 3, 'Receivables total: ' || o.name, extract(epoch FROM clock_timestamp() - v_t) * 1000
        FROM public.organizations o WHERE o.id = v_org;
    END IF;
    v_old := v_old || jsonb_build_object(v_org::text, v_x);
  END LOOP;

  ------------------------------------------------------------------ change
  -- 1) reconcile_customer_balance
  v_def := pg_get_functiondef(c_rec);
  v_new := replace(v_def, 's.id::text = ve.reference_id::text', 's.id = ve.reference_id');
  v_new := replace(v_new, 's2.id::text = ve.reference_id::text', 's2.id = ve.reference_id');
  v_new := replace(v_new, 'trim(COALESCE(ve.reference_id::text, '''')) = trim(p_customer_id::text)',
                          've.reference_id = p_customer_id');
  SELECT count(*) INTO v_n FROM regexp_matches(v_new,
    'AND NOT public\._is_settlement_memo_receipt\(ve\.payment_method, ve\.description\)\s+AND \(\s+EXISTS \(', 'g');
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'SQL 250: receipts part found % times (expected 1). Nothing was changed; send this message.', v_n;
  END IF;
  -- Only narrows: each receipt the rule below accepts points at the customer or one of these bills.
  v_new := regexp_replace(v_new,
    '(AND NOT public\._is_settlement_memo_receipt\(ve\.payment_method, ve\.description\))(\s+AND \(\s+EXISTS \()',
    E'\\1\n    AND ve.reference_id = ANY (ARRAY(\n'
    || E'      SELECT s0.id FROM public.sales s0\n'
    || E'      WHERE s0.organization_id = p_organization_id\n'
    || E'        AND s0.customer_id = p_customer_id\n'
    || E'        AND s0.deleted_at IS NULL\n'
    || E'      UNION ALL SELECT p_customer_id\n'
    || E'    )) /* one customer receipts */\\2');
  EXECUTE v_new;

  -- 2) remaining sale-return credit for one customer, made from the live whole-shop function
  IF to_regprocedure('public._org_sale_return_balance_remaining(uuid, uuid)') IS NULL THEN
    v_def := pg_get_functiondef(c_rem);
    IF v_def NOT LIKE '%cur_cid%' OR v_def NOT LIKE '%_assert_org_access(p_organization_id)%' THEN
      RAISE EXCEPTION 'SQL 250: sale return function is not as expected. Nothing was changed; send this message.';
    END IF;
    v_new := replace(v_def, '_org_sale_return_balance_remaining(p_organization_id uuid)',
                            '_org_sale_return_balance_remaining(p_organization_id uuid, p_customer_id uuid)');
    SELECT count(*) INTO v_n FROM regexp_matches(v_new, 'WHERE (s|sr)\.organization_id = p_organization_id', 'g');
    IF v_n <> 4 OR v_new NOT LIKE '%p_customer_id uuid%' THEN
      RAISE EXCEPTION 'SQL 250: sale return reads found % times (expected 4). Nothing was changed; send this message.', v_n;
    END IF;
    v_new := regexp_replace(v_new, 'WHERE (s|sr)\.organization_id = p_organization_id',
      'WHERE \1.organization_id = p_organization_id AND (p_customer_id IS NULL OR \1.customer_id = p_customer_id)', 'g');
    EXECUTE v_new;
    ALTER FUNCTION public._org_sale_return_balance_remaining(uuid, uuid) SET plan_cache_mode = 'force_custom_plan';
    COMMENT ON FUNCTION public._org_sale_return_balance_remaining(uuid, uuid) IS
      'Remaining sale-return credit of one customer (NULL = whole shop). The only copy of the rules; internal.';
    REVOKE EXECUTE ON FUNCTION public._org_sale_return_balance_remaining(uuid, uuid) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public._org_sale_return_balance_remaining(uuid, uuid) TO service_role;

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public._org_sale_return_balance_remaining(p_organization_id uuid)
      RETURNS TABLE (sale_return_id uuid, out_customer_id uuid, remaining numeric)
      LANGUAGE plpgsql STABLE SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $body$
      BEGIN
        PERFORM public._assert_org_access(p_organization_id);
        -- Rules: _org_sale_return_balance_remaining(shop, customer); NULL = every customer.
        RETURN QUERY SELECT * FROM public._org_sale_return_balance_remaining(p_organization_id, NULL::uuid);
      END;
      $body$
    $fn$;
  END IF;

  v_def := pg_get_functiondef(c_cn);
  v_new := replace(v_def, 'public._org_sale_return_balance_remaining(p_organization_id) rem',
                          'public._org_sale_return_balance_remaining(p_organization_id, p_customer_id) rem');
  IF v_new NOT LIKE '%_remaining(p_organization_id, p_customer_id) rem%' THEN
    RAISE EXCEPTION 'SQL 250: customer sale return total is not as expected. Nothing was changed; send this message.';
  END IF;
  EXECUTE v_new;

  -- 3) helpers read inside the query instead of called per voucher (built-in functions only)
  FOR v_r IN
    SELECT p.oid::regprocedure AS fn FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN ('_is_settlement_memo_receipt', '_is_sale_day_receipt',
                        '_sale_return_remaining_credit_for_balance')
      AND p.proconfig IS NOT NULL
      AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'sql')
      AND NOT p.prosecdef
      AND regexp_replace(p.prosrc, '''[^'']*''', '', 'g') !~* '\mfrom\M|public\.'
  LOOP
    EXECUTE format('ALTER FUNCTION %s RESET search_path', v_r.fn);
    EXECUTE format('COMMENT ON FUNCTION %s IS %L', v_r.fn,
      'Built-in functions only. No SET search_path on purpose (SQL 250): with it, every voucher costs a full function call.');
  END LOOP;

  -- 4) receivables total
  IF c_sum IS NOT NULL THEN
    v_def := pg_get_functiondef(c_sum);
    SELECT count(*) INTO v_n FROM regexp_matches(v_def,
      'JOIN public\.sales s2 ON s2\.id = si\.sale_id\s+WHERE s2\.organization_id = p_organization_id\s+AND si\.deleted_at IS NULL', 'g');
    IF v_n = 1 AND (SELECT count(*) FROM regexp_matches(v_def, '\mit\.gross\M', 'g')) = 2 THEN
      EXECUTE regexp_replace(v_def,
        '(JOIN public\.sales s2 ON s2\.id = si\.sale_id\s+WHERE s2\.organization_id = p_organization_id)(\s+AND si\.deleted_at IS NULL)',
        E'\\1\n      AND COALESCE(s2.sale_return_adjust, 0) > 0\\2');
    ELSE
      INSERT INTO sql250_result VALUES (4, 'Receivables total', NULL, NULL, 'left as it was (different text)');
    END IF;
  END IF;

  -- Same rights as before.
  FOR v_r IN SELECT * FROM sql250_rights LOOP
    IF NOT v_r.auth_ok THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, authenticated', v_r.fn);
    END IF;
    IF NOT v_r.anon_ok THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', v_r.fn);
    END IF;
  END LOOP;

  ------------------------------------------------------------------ after
  v_t := clock_timestamp();
  SELECT count(*) INTO v_bad
  FROM sql250_cust t
  WHERE t.old_rows IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.source)
                                     FROM public.reconcile_customer_balance(t.id, t.org) r);
  v_ms2 := extract(epoch FROM clock_timestamp() - v_t) * 1000;
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'SQL 250: % customer balances came out different. Nothing was changed; send this message.', v_bad;
  END IF;
  UPDATE sql250_result SET after_ms = v_ms2, result = 'same balances' WHERE ord = 1;

  FOREACH v_org IN ARRAY COALESCE(v_orgs, '{}') LOOP
    v_t := clock_timestamp();
    SELECT jsonb_build_object('bal', md5(string_agg(r::text, '|' ORDER BY r.out_customer_id)))
      INTO v_x FROM public._get_customer_party_balances_rows(v_org, NULL) r;
    v_ms1 := extract(epoch FROM clock_timestamp() - v_t) * 1000;
    SELECT v_x || jsonb_build_object('rem', md5(string_agg(r::text, '|' ORDER BY r.sale_return_id)))
      INTO v_x FROM public._org_sale_return_balance_remaining(v_org) r;
    v_ms2 := NULL;
    IF c_sum IS NOT NULL THEN
      v_t := clock_timestamp();
      EXECUTE 'SELECT $2 || jsonb_build_object(''sum'', (SELECT md5(r::text) FROM public.get_organization_receivables_summary($1) r))'
        INTO v_x USING v_org, v_x;
      v_ms2 := extract(epoch FROM clock_timestamp() - v_t) * 1000;
    END IF;
    IF v_x IS DISTINCT FROM v_old -> v_org::text THEN
      RAISE EXCEPTION 'SQL 250: whole-shop balances came out different. Nothing was changed; send this message.';
    END IF;
    UPDATE sql250_result t SET after_ms = CASE WHEN t.ord = 2 THEN v_ms1 ELSE v_ms2 END, result = 'same balances'
    FROM public.organizations o
    WHERE o.id = v_org AND t.ord IN (2, 3) AND t.what LIKE '%: ' || o.name;
  END LOOP;
END
$sql250$;

-- Every line should say "same balances".
SELECT what, before_ms, after_ms, result FROM sql250_result ORDER BY ord, what;
