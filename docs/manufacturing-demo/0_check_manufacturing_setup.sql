-- Read only. Shows whether the manufacturing database parts are in place and whether the
-- "Demo" shop has Manufacturer ERP switched on. Run it before and after the other two files.

SELECT 'Phase 1 (stages, design cards)' AS part, to_regclass('public.mfg_designs') IS NOT NULL AS installed
UNION ALL SELECT 'Phase 2 (lots, cutting, job work)', to_regclass('public.mfg_lots') IS NOT NULL
UNION ALL SELECT 'SQL 177 (photos, packing)', to_regclass('public.mfg_packings') IS NOT NULL;

SELECT o.name, o.slug,
       COALESCE(o.enabled_features, '[]'::jsonb) ? 'manufacturer_erp' AS platform_feature_on,
       COALESCE((s.product_settings->'manufacturer_erp'->>'enabled')::boolean, false) AS settings_switch_on,
       (SELECT count(*) FROM public.mfg_lots l WHERE l.organization_id = o.id) AS lots
  FROM public.organizations o
  LEFT JOIN public.settings s ON s.organization_id = o.id
 WHERE lower(btrim(o.name)) = 'demo' OR lower(o.slug) LIKE '%demo%'
 ORDER BY o.name;
