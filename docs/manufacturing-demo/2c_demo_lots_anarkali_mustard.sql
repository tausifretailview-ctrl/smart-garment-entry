-- Manufacturing demo data, part 3 of 3: LOT B maroon anarkali (in process) and LOT C mustard kurti (cutting pending).
-- Run the files in order: 2a, then 2b, then 2c (each one in full, in the Supabase SQL editor).
-- Each file is all-or-nothing and refuses to run twice. Shop: line marked <<< SHOP SLUG.

DO $demo$
DECLARE
  v_slug text := 'Demo';                 -- <<< SHOP SLUG or exact shop name
  v_org uuid;
  v_user uuid;
  v_today date := CURRENT_DATE;

  -- stages
  s_cut uuid; s_stitch uuid; s_emb uuid; s_iron uuid; s_qc uuid;
  -- parties
  sup_fabric uuid; sup_stitch uuid; sup_emb uuid;
  emp_cut uuid; emp_finish uuid; emp_pack uuid;
  -- products
  p_cotton uuid; p_rayon uuid; p_buttons uuid; p_kurti uuid; p_anarkali uuid;
  v_cot_navy uuid; v_cot_mustard uuid; v_rayon uuid; v_buttons uuid;
  -- designs
  d_kurti uuid; d_anarkali uuid;
  -- lots
  l_a uuid; l_b uuid; l_c uuid;
  r record;
  v_bill uuid; v_bill_no text;
  v_card uuid; v_card2 uuid;
  v_pack uuid;
  v_roll uuid;
  v_sizes jsonb;
  v_cut jsonb;
  v_items jsonb;
  v_line integer := 0;
BEGIN
  SELECT id INTO v_org FROM public.organizations WHERE lower(slug) = lower(btrim(v_slug));
  IF v_org IS NULL THEN
    IF (SELECT count(*) FROM public.organizations WHERE lower(btrim(name)) = lower(btrim(v_slug))) > 1 THEN
      RAISE EXCEPTION 'More than one shop is named "%". Put the shop slug on the line marked <<< SHOP SLUG.', v_slug;
    END IF;
    SELECT id INTO v_org FROM public.organizations WHERE lower(btrim(name)) = lower(btrim(v_slug));
  END IF;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'No shop with slug or name "%". Put the shop slug on the line marked <<< SHOP SLUG.', v_slug;
  END IF;
  -- The SQL editor has no logged-in user, and the bill/barcode number functions need one:
  -- act as this shop's admin for this run only (ends with the transaction).
  SELECT om.user_id INTO v_user FROM public.organization_members om
   WHERE om.organization_id = v_org AND om.user_id IS NOT NULL
   ORDER BY (om.role::text = 'admin') DESC, om.created_at LIMIT 1;
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'This shop has no users yet. Add its admin login first.';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', v_user::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  IF to_regclass('public.mfg_packings') IS NULL THEN
    RAISE EXCEPTION 'Run SQL 177 (manufacturing photos and packing) first.';
  END IF;
  SELECT id INTO s_cut    FROM public.mfg_stages WHERE organization_id = v_org AND lower(btrim(name)) = 'cutting';
  SELECT id INTO s_stitch FROM public.mfg_stages WHERE organization_id = v_org AND lower(btrim(name)) = 'stitching';
  SELECT id INTO s_emb    FROM public.mfg_stages WHERE organization_id = v_org AND lower(btrim(name)) = 'embroidery';
  SELECT id INTO s_iron   FROM public.mfg_stages WHERE organization_id = v_org AND lower(btrim(name)) = 'ironing & finishing';
  SELECT id INTO sup_stitch FROM public.suppliers WHERE organization_id = v_org AND supplier_name = 'DEMO Shree Ganesh Stitching Unit' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO sup_emb    FROM public.suppliers WHERE organization_id = v_org AND supplier_name = 'DEMO Noor Embroidery Works' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO emp_cut    FROM public.employees WHERE organization_id = v_org AND employee_name = 'DEMO Ramesh (Cutting Master)' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO emp_finish FROM public.employees WHERE organization_id = v_org AND employee_name = 'DEMO Sunita (Finishing)' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO p_kurti    FROM public.products WHERE organization_id = v_org AND product_name = 'DEMO Cotton A-Line Kurti' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO p_anarkali FROM public.products WHERE organization_id = v_org AND product_name = 'DEMO Rayon Anarkali Kurti' AND deleted_at IS NULL LIMIT 1;
  SELECT pv.id INTO v_cot_navy    FROM public.product_variants pv JOIN public.products p ON p.id = pv.product_id
   WHERE p.organization_id = v_org AND p.product_name = 'DEMO Cotton Cambric 60x60' AND pv.color = 'Navy Blue' AND pv.deleted_at IS NULL LIMIT 1;
  SELECT pv.id INTO v_cot_mustard FROM public.product_variants pv JOIN public.products p ON p.id = pv.product_id
   WHERE p.organization_id = v_org AND p.product_name = 'DEMO Cotton Cambric 60x60' AND pv.color = 'Mustard' AND pv.deleted_at IS NULL LIMIT 1;
  SELECT pv.id INTO v_rayon       FROM public.product_variants pv JOIN public.products p ON p.id = pv.product_id
   WHERE p.organization_id = v_org AND p.product_name = 'DEMO Rayon Floral Print' AND pv.deleted_at IS NULL LIMIT 1;
  SELECT id INTO d_kurti    FROM public.mfg_designs WHERE organization_id = v_org AND design_no = 'DEMO-KRT-101';
  SELECT id INTO d_anarkali FROM public.mfg_designs WHERE organization_id = v_org AND design_no = 'DEMO-ANK-205';
  IF d_kurti IS NULL OR p_kurti IS NULL OR v_cot_navy IS NULL OR sup_stitch IS NULL OR emp_cut IS NULL THEN
    RAISE EXCEPTION 'Run part 1 (2a_demo_setup.sql) first.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.mfg_lots WHERE organization_id = v_org AND notes IN ('DEMO festive stock', 'DEMO repeat order')) THEN
    RAISE EXCEPTION 'Part 3 is already loaded. The demo is complete.';
  END IF;

  -- 9. LOT B: Maroon anarkali, part still with the embroidery job worker --------------------------
  SELECT jsonb_agg(jsonb_build_object('variant_id', pv.id, 'planned_qty',
           CASE pv.size WHEN 'M' THEN 8 WHEN 'L' THEN 10 WHEN 'XL' THEN 8 ELSE 4 END))
    INTO v_sizes
    FROM public.product_variants pv WHERE pv.product_id = p_anarkali;
  l_b := public.mfg_create_lot(v_org, p_anarkali, d_anarkali, v_today - 12, ARRAY[s_stitch, s_emb, s_iron], 'wastage', NULL,
                               'DEMO festive stock', v_sizes);
  v_roll := public.mfg_issue_fabric(l_b, v_rayon, 96);
  INSERT INTO public.mfg_photos (organization_id, lot_id, step, image_url, caption, created_at)
  VALUES (v_org, l_b, 'fabric', '/demo/mfg/fabric-rayon-maroon.svg', '96 m rayon floral issued', now() - interval '12 days');
  SELECT jsonb_agg(jsonb_build_object('lot_size_id', ls.id, 'cut_qty', ls.planned_qty)) INTO v_cut
    FROM public.mfg_lot_sizes ls WHERE ls.lot_id = l_b;
  PERFORM public.mfg_save_cutting(l_b, v_cut, jsonb_build_array(jsonb_build_object('lot_roll_id', v_roll, 'leftover_meters', 1.2)),
                                  'wastage', 'employee', emp_cut, NULL, 'DEMO Ramesh (Cutting Master)', 10);
  UPDATE public.mfg_lots SET cut_at = now() - interval '11 days' WHERE id = l_b;
  INSERT INTO public.mfg_photos (organization_id, lot_id, step, image_url, caption, created_at)
  VALUES (v_org, l_b, 'cutting', '/demo/mfg/cutting.svg', '30 anarkali panels cut', now() - interval '11 days');

  INSERT INTO public.mfg_job_cards (organization_id, lot_id, stage_id, worker_type, supplier_id, worker_name, sent_qty, rate, sent_date, due_date)
  VALUES (v_org, l_b, s_stitch, 'supplier', sup_stitch, 'DEMO Shree Ganesh Stitching Unit', 30, 85, v_today - 10, v_today - 5)
  RETURNING id INTO v_card;
  INSERT INTO public.mfg_job_receipts (organization_id, job_card_id, lot_id, good_qty, received_date)
  VALUES (v_org, v_card, l_b, 30, v_today - 6);
  INSERT INTO public.mfg_photos (organization_id, lot_id, step, stage_id, job_card_id, image_url, caption, created_at)
  VALUES (v_org, l_b, 'stage', s_stitch, v_card, '/demo/mfg/stitching.svg', 'All 30 stitched and back', now() - interval '6 days');

  INSERT INTO public.mfg_job_cards (organization_id, lot_id, stage_id, worker_type, supplier_id, worker_name, sent_qty, rate, sent_date, due_date, notes)
  VALUES (v_org, l_b, s_emb, 'supplier', sup_emb, 'DEMO Noor Embroidery Works', 30, 60, v_today - 6, v_today - 2, 'Gold zari yoke')
  RETURNING id INTO v_card2;
  INSERT INTO public.mfg_photos (organization_id, lot_id, step, stage_id, job_card_id, image_url, caption, created_at)
  VALUES (v_org, l_b, 'stage', s_emb, v_card2, '/demo/mfg/embroidery.svg', 'Yoke embroidery in progress', now() - interval '3 days');
  INSERT INTO public.mfg_job_receipts (organization_id, job_card_id, lot_id, good_qty, received_date)
  VALUES (v_org, v_card2, l_b, 18, v_today - 2);

  INSERT INTO public.mfg_job_cards (organization_id, lot_id, stage_id, worker_type, employee_id, worker_name, sent_qty, rate, sent_date, due_date)
  VALUES (v_org, l_b, s_iron, 'employee', emp_finish, 'DEMO Sunita (Finishing)', 18, 8, v_today - 2, v_today - 1)
  RETURNING id INTO v_card;
  INSERT INTO public.mfg_job_receipts (organization_id, job_card_id, lot_id, good_qty, received_date)
  VALUES (v_org, v_card, l_b, 18, v_today - 1);

  SELECT jsonb_agg(jsonb_build_object('lot_size_id', ls.id,
           'qty', CASE pv.size WHEN 'M' THEN 6 WHEN 'L' THEN 6 WHEN 'XL' THEN 4 ELSE 2 END))
    INTO v_items
    FROM public.mfg_lot_sizes ls JOIN public.product_variants pv ON pv.id = ls.variant_id WHERE ls.lot_id = l_b;
  PERFORM public.mfg_finish_lot(l_b, v_items, 646, false);
  INSERT INTO public.mfg_photos (organization_id, lot_id, step, image_url, caption, created_at)
  VALUES (v_org, l_b, 'finished', '/demo/mfg/anarkali-maroon.svg', 'First 18 pieces ready', now() - interval '1 day');

  SELECT jsonb_agg(jsonb_build_object('variant_id', ls.variant_id,
           'qty', CASE pv.size WHEN 'M' THEN 6 WHEN 'L' THEN 6 WHEN 'XL' THEN 4 ELSE 2 END))
    INTO v_items
    FROM public.mfg_lot_sizes ls JOIN public.product_variants pv ON pv.id = ls.variant_id WHERE ls.lot_id = l_b;
  v_pack := public.mfg_save_packing(l_b, v_today, 'Warehouse A · Rack 5', 2, 'DEMO Imran (Warehouse Packing)',
                                    'Festive boxes, 9 pcs each', v_items);
  INSERT INTO public.mfg_photos (organization_id, lot_id, step, packing_id, image_url, caption, created_at)
  VALUES (v_org, l_b, 'packing', v_pack, '/demo/mfg/carton.svg', '2 festive cartons on Rack 5', now());

  -- 10. LOT C: Mustard kurti, fabric issued, cutting not saved yet ---------------------------------
  SELECT jsonb_agg(jsonb_build_object('variant_id', pv.id, 'planned_qty',
           CASE pv.size WHEN 'S' THEN 8 WHEN 'M' THEN 10 WHEN 'L' THEN 10 ELSE 8 END))
    INTO v_sizes
    FROM public.product_variants pv WHERE pv.product_id = p_kurti AND pv.color = 'Mustard';
  l_c := public.mfg_create_lot(v_org, p_kurti, d_kurti, v_today, ARRAY[s_stitch, s_iron], 'stock', NULL,
                               'DEMO repeat order', v_sizes);
  PERFORM public.mfg_issue_fabric(l_c, v_cot_mustard, 84);
  INSERT INTO public.mfg_photos (organization_id, lot_id, step, image_url, caption, created_at)
  VALUES (v_org, l_c, 'fabric', '/demo/mfg/fabric-cotton-mustard.svg', 'Mustard cotton on the cutting table', now());

  RAISE NOTICE 'Demo complete. Refresh the app and open Manufacturing.';
END;
$demo$;
