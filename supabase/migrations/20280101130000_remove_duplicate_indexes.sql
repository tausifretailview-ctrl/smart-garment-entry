-- SQL 203: drop exact duplicate indexes (found by 2_check_db_rls_indexes.sql, part C).
-- Only drops an index when another VALID index on the same table has the very same
-- columns, operator classes, expressions and WHERE. An index that backs a constraint
-- (unique key / primary key) is always the one kept. Run after shop hours: each DROP
-- holds a short lock on its table (a second or less on these sizes).
-- At the end it lists any duplicates still left (should be no rows).
DO $$
DECLARE
  g record;
  victim text;
  keep oid;
BEGIN
  FOR g IN
    SELECT i.indrelid,
           array_agg(i.indexrelid ORDER BY (c.conindid IS NULL), ic.relname) AS idx  -- constraint-backed first
    FROM pg_index i
    JOIN pg_class ic ON ic.oid = i.indexrelid
    JOIN pg_class t  ON t.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    LEFT JOIN pg_constraint c ON c.conindid = i.indexrelid
    WHERE n.nspname = 'public' AND i.indisvalid AND i.indisready
    GROUP BY i.indrelid, i.indkey::text, i.indclass::text, i.indcollation::text, i.indisunique,
             coalesce(pg_get_expr(i.indexprs, i.indrelid), ''),
             coalesce(pg_get_expr(i.indpred, i.indrelid), '')
    HAVING count(*) > 1
  LOOP
    keep := g.idx[1];
    FOR i IN 2 .. array_length(g.idx, 1) LOOP
      -- never drop one that backs a constraint
      CONTINUE WHEN EXISTS (SELECT 1 FROM pg_constraint WHERE conindid = g.idx[i]);
      SELECT format('%I.%I', n.nspname, c.relname) INTO victim
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.oid = g.idx[i];
      RAISE NOTICE 'drop % (same as %)', victim, keep::regclass;
      EXECUTE 'DROP INDEX ' || victim;
    END LOOP;
  END LOOP;
END $$;

-- Check: duplicates still left (expect none, or only pairs where both back a constraint)
SELECT t.relname AS tbl, string_agg(ic.relname, ' = ') AS still_duplicate
FROM pg_index i
JOIN pg_class ic ON ic.oid = i.indexrelid
JOIN pg_class t ON t.oid = i.indrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname = 'public'
GROUP BY t.relname, i.indrelid, i.indkey::text, i.indclass::text, i.indcollation::text, i.indisunique,
         coalesce(pg_get_expr(i.indexprs, i.indrelid), ''), coalesce(pg_get_expr(i.indpred, i.indrelid), '')
HAVING count(*) > 1;
