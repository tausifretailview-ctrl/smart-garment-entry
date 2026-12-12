-- Manufacturing demo data, part 2 of 3: LOT A navy kurti, fabric to cutting, stitching, ironing, stock, packing, dispatch.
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
  IF EXISTS (SELECT 1 FROM public.mfg_lots WHERE organization_id = v_org AND notes = 'DEMO order for Lakme Fashion Store') THEN
    RAISE EXCEPTION 'Part 2 (navy kurti lot) is already loaded. Go on with 2c.';
  END IF;

  -- 8. LOT A: Navy kurti, full flow to packing and dispatch ----------------------------------------
  SELECT jsonb_agg(jsonb_build_object('variant_id', pv.id, 'planned_qty',
           CASE pv.size WHEN 'S' THEN 10 WHEN 'M' THEN 12 WHEN 'L' THEN 12 ELSE 6 END))
    INTO v_sizes
    FROM public.product_variants pv WHERE pv.product_id = p_kurti AND pv.color = 'Navy Blue';
  l_a := public.mfg_create_lot(v_org, p_kurti, d_kurti, v_today - 18, ARRAY[s_stitch, s_iron], 'stock', NULL,
                               'DEMO order for Lakme Fashion Store', v_sizes);
  v_roll := public.mfg_issue_fabric(l_a, v_cot_navy, 95);
  INSERT INTO public.mfg_photos (organization_id, lot_id, step, image_url, caption, created_at)
  VALUES (v_org, l_a, 'fabric', '/demo/mfg/fabric-cotton-navy.svg', '95 m navy cotton issued from the warehouse', now() - interval '18 days');

  SELECT jsonb_agg(jsonb_build_object('lot_size_id', ls.id, 'cut_qty', ls.planned_qty)) INTO v_cut
    FROM public.mfg_lot_sizes ls WHERE ls.lot_id = l_a;
  PERFORM public.mfg_save_cutting(l_a, v_cut, jsonb_build_array(jsonb_build_object('lot_roll_id', v_roll, 'leftover_meters', 2.5)),
                                  'stock', 'employee', emp_cut, NULL, 'DEMO Ramesh (Cutting Master)', 8);
  UPDATE public.mfg_lots SET cut_at = now() - interval '17 days' WHERE id = l_a;
  INSERT INTO public.mfg_photos (organization_id, lot_id, step, image_url, caption, created_at)
  VALUES (v_org, l_a, 'cutting', '/demo/mfg/cutting.svg', '40 pieces cut, 2.5 m end bits back to stock', now() - interval '17 days');

  INSERT INTO public.mfg_job_cards (organization_id, lot_id, stage_id, worker_type, supplier_id, worker_name, sent_qty, rate, sent_date, due_date, notes)
  VALUES (v_org, l_a, s_stitch, 'supplier', sup_stitch, 'DEMO Shree Ganesh Stitching Unit', 40, 55, v_today - 16, v_today - 11, 'With 240 buttons')
  RETURNING id INTO v_card;
  INSERT INTO public.mfg_photos (organization_id, lot_id, step, stage_id, job_card_id, image_url, caption, created_at)
  VALUES (v_org, l_a, 'stage', s_stitch, v_card, '/demo/mfg/stitching.svg', 'Cut bundles sent to Shree Ganesh', now() - interval '16 days');
  INSERT INTO public.mfg_job_receipts (organization_id, job_card_id, lot_id, good_qty, rejected_qty, wasted_qty, reason, received_date)
  VALUES (v_org, v_card, l_a, 39, 1, 0, '1 pc stitching fault on sleeve', v_today - 11);

  INSERT INTO public.mfg_job_cards (organization_id, lot_id, stage_id, worker_type, employee_id, worker_name, sent_qty, rate, sent_date, due_date)
  VALUES (v_org, l_a, s_iron, 'employee', emp_finish, 'DEMO Sunita (Finishing)', 39, 6, v_today - 10, v_today - 9)
  RETURNING id INTO v_card;
  INSERT INTO public.mfg_job_receipts (organization_id, job_card_id, lot_id, good_qty, received_date)
  VALUES (v_org, v_card, l_a, 39, v_today - 9);
  INSERT INTO public.mfg_photos (organization_id, lot_id, step, stage_id, job_card_id, image_url, caption, created_at)
  VALUES (v_org, l_a, 'stage', s_iron, v_card, '/demo/mfg/ironing.svg', 'Ironed, tagged and checked', now() - interval '9 days');

  SELECT jsonb_agg(jsonb_build_object('lot_size_id', ls.id, 'qty', ls.cut_qty - CASE WHEN pv.size = 'XL' THEN 1 ELSE 0 END))
    INTO v_items
    FROM public.mfg_lot_sizes ls JOIN public.product_variants pv ON pv.id = ls.variant_id WHERE ls.lot_id = l_a;
  PERFORM public.mfg_finish_lot(l_a, v_items, 372, true);
  UPDATE public.mfg_lots SET finished_at = now() - interval '8 days' WHERE id = l_a;
  INSERT INTO public.mfg_photos (organization_id, lot_id, step, image_url, caption, created_at)
  VALUES (v_org, l_a, 'finished', '/demo/mfg/kurti-navy.svg', '39 ready kurtis into stock at Rs 372 / pc', now() - interval '8 days');

  SELECT jsonb_agg(jsonb_build_object('variant_id', ls.variant_id,
           'qty', CASE pv.size WHEN 'S' THEN 10 WHEN 'M' THEN 10 WHEN 'L' THEN 10 ELSE 0 END))
    INTO v_items
    FROM public.mfg_lot_sizes ls JOIN public.product_variants pv ON pv.id = ls.variant_id WHERE ls.lot_id = l_a;
  v_pack := public.mfg_save_packing(l_a, v_today - 7, 'Warehouse A · Rack 2', 3, 'DEMO Imran (Warehouse Packing)',
                                    '10 pcs per carton', v_items);
  INSERT INTO public.mfg_photos (organization_id, lot_id, step, packing_id, image_url, caption, created_at)
  VALUES (v_org, l_a, 'packing', v_pack, '/demo/mfg/carton.svg', '3 cartons sealed and labelled', now() - interval '7 days');
  PERFORM public.mfg_set_packing_status(v_pack, 'dispatched', 'Sent to Lakme Fashion Store by VRL transport');
  UPDATE public.mfg_packings SET dispatched_at = now() - interval '6 days' WHERE id = v_pack;
  INSERT INTO public.mfg_photos (organization_id, lot_id, step, packing_id, image_url, caption, created_at)
  VALUES (v_org, l_a, 'packing', v_pack, '/demo/mfg/dispatch.svg', 'Loaded for dispatch', now() - interval '6 days');

  SELECT jsonb_agg(jsonb_build_object('variant_id', ls.variant_id,
           'qty', CASE pv.size WHEN 'M' THEN 2 WHEN 'L' THEN 2 WHEN 'XL' THEN 5 ELSE 0 END))
    INTO v_items
    FROM public.mfg_lot_sizes ls JOIN public.product_variants pv ON pv.id = ls.variant_id WHERE ls.lot_id = l_a;
  v_pack := public.mfg_save_packing(l_a, v_today - 7, 'Warehouse A · Rack 2', 1, 'DEMO Imran (Warehouse Packing)',
                                    'Mixed sizes carton', v_items);

  RAISE NOTICE 'Part 2 done. Now run 2c_demo_lots_anarkali_mustard.sql';
END;
$demo$;
