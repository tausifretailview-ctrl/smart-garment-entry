-- Manufacturing demo data for ONE shop (run AFTER SQL 177).
--
-- Set to the "Demo" shop. To use another shop, change the line marked  <<< SHOP SLUG  and run the whole file once in the
-- Supabase SQL editor. Everything is done in one go: if any step fails, nothing is saved.
--
-- What it adds to that shop only:
--   * turns on Manufacturer ERP (Platform Admin feature + Settings switch)
--   * stages: Cutting, Stitching, Embroidery, Ironing & Finishing, Quality Check
--   * 1 fabric supplier, 2 job workers (suppliers), 3 staff (employees)
--   * fabrics in metres (MTR) + buttons, bought on a real purchase bill (stock goes in the usual way)
--   * 3 finished products with sizes, colours, barcodes and photos
--   * 2 design cards (fabric per piece, stage rates, overhead)
--   * 3 production lots, one at each point of the flow:
--       LOT A  Navy kurti      : fabric -> cutting -> stitching (job work) -> ironing -> in stock -> packed & dispatched
--       LOT B  Maroon anarkali : cut, stitched, part of embroidery still with the job worker (late), part in stock and packed
--       LOT C  Mustard kurti   : fabric issued, cutting not saved yet
--   * photos at every step (pictures served by the app under /demo/mfg/)
--
-- All names start with "DEMO" or are clearly sample names, so they are easy to spot. Running it a
-- second time stops with a message instead of adding everything again.

DO $demo$
DECLARE
  v_slug text := 'Demo';                 -- <<< SHOP SLUG or exact shop name
  v_org uuid;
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
  IF to_regclass('public.mfg_packings') IS NULL THEN
    RAISE EXCEPTION 'Run SQL 177 (manufacturing photos and packing) first.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.mfg_designs WHERE organization_id = v_org AND design_no IN ('DEMO-KRT-101', 'DEMO-ANK-205')) THEN
    RAISE EXCEPTION 'Demo data is already loaded in this shop (design DEMO-KRT-101 exists).';
  END IF;

  -- 1. Turn Manufacturer ERP on for this shop ------------------------------------------------
  UPDATE public.organizations
     SET enabled_features = CASE
           WHEN COALESCE(enabled_features, '[]'::jsonb) ? 'manufacturer_erp' THEN enabled_features
           ELSE COALESCE(enabled_features, '[]'::jsonb) || '["manufacturer_erp"]'::jsonb END
   WHERE id = v_org;

  UPDATE public.settings
     SET product_settings = jsonb_set(
           COALESCE(product_settings, '{}'::jsonb),
           '{manufacturer_erp}',
           COALESCE(product_settings->'manufacturer_erp', '{}'::jsonb)
             || '{"enabled": true, "allowed_wastage_percent": 5, "over_issue_action": "warn", "end_bits_default": "stock"}'::jsonb)
   WHERE organization_id = v_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This shop has no settings row yet. Open Settings once in the app, then run this again.';
  END IF;

  -- 2. Stages (kept if the shop already has them) ---------------------------------------------
  INSERT INTO public.mfg_stages (organization_id, name, sequence, work_type, default_rate, allowed_days, is_cutting, notes)
  VALUES
    (v_org, 'Cutting',             1, 'in_house', 8,  1,    true,  'Cutting master on the cutting table'),
    (v_org, 'Stitching',           2, 'job_work', 55, 5,    false, 'Outside stitching unit'),
    (v_org, 'Embroidery',          3, 'job_work', 60, 6,    false, 'Hand and machine embroidery'),
    (v_org, 'Ironing & Finishing', 4, 'in_house', 6,  1,    false, 'Thread cutting, ironing, tags'),
    (v_org, 'Quality Check',       5, 'in_house', 0,  NULL, false, 'Final check before stock')
  ON CONFLICT (organization_id, lower(btrim(name))) DO NOTHING;

  SELECT id INTO s_cut    FROM public.mfg_stages WHERE organization_id = v_org AND lower(btrim(name)) = 'cutting';
  SELECT id INTO s_stitch FROM public.mfg_stages WHERE organization_id = v_org AND lower(btrim(name)) = 'stitching';
  SELECT id INTO s_emb    FROM public.mfg_stages WHERE organization_id = v_org AND lower(btrim(name)) = 'embroidery';
  SELECT id INTO s_iron   FROM public.mfg_stages WHERE organization_id = v_org AND lower(btrim(name)) = 'ironing & finishing';
  SELECT id INTO s_qc     FROM public.mfg_stages WHERE organization_id = v_org AND lower(btrim(name)) = 'quality check';
  UPDATE public.mfg_stages SET is_cutting = true WHERE id = s_cut;

  -- 3. Fabric supplier, job workers, staff ----------------------------------------------------
  INSERT INTO public.suppliers (organization_id, supplier_name, contact_person, phone, address)
  VALUES (v_org, 'DEMO Surat Textile Mills', 'Mahesh Patel', '9800000001', 'Ring Road, Surat, Gujarat')
  RETURNING id INTO sup_fabric;
  INSERT INTO public.suppliers (organization_id, supplier_name, contact_person, phone, address)
  VALUES (v_org, 'DEMO Shree Ganesh Stitching Unit', 'Ganesh Pawar', '9800000002', 'Bhiwandi, Maharashtra')
  RETURNING id INTO sup_stitch;
  INSERT INTO public.suppliers (organization_id, supplier_name, contact_person, phone, address)
  VALUES (v_org, 'DEMO Noor Embroidery Works', 'Noor Ahmed', '9800000003', 'Dharavi, Mumbai')
  RETURNING id INTO sup_emb;

  INSERT INTO public.employees (organization_id, employee_name, designation, phone)
  VALUES (v_org, 'DEMO Ramesh (Cutting Master)', 'Cutting Master', '9800000011') RETURNING id INTO emp_cut;
  INSERT INTO public.employees (organization_id, employee_name, designation, phone)
  VALUES (v_org, 'DEMO Sunita (Finishing)', 'Finishing', '9800000012') RETURNING id INTO emp_finish;
  INSERT INTO public.employees (organization_id, employee_name, designation, phone)
  VALUES (v_org, 'DEMO Imran (Warehouse Packing)', 'Warehouse', '9800000013') RETURNING id INTO emp_pack;

  -- 4. Fabrics (metres) and buttons ------------------------------------------------------------
  INSERT INTO public.products (organization_id, product_name, uom, category, brand, hsn_code, gst_per, purchase_gst_percent, sale_gst_percent,
                               default_pur_price, default_sale_price, product_type, image_url)
  VALUES (v_org, 'DEMO Cotton Cambric 60x60', 'MTR', 'Fabric', 'Surat Mills', '5208', 5, 5, 5, 120, 160, 'goods', '/demo/mfg/fabric-cotton-navy.svg')
  RETURNING id INTO p_cotton;
  INSERT INTO public.products (organization_id, product_name, uom, category, brand, hsn_code, gst_per, purchase_gst_percent, sale_gst_percent,
                               default_pur_price, default_sale_price, product_type, image_url)
  VALUES (v_org, 'DEMO Rayon Floral Print', 'MTR', 'Fabric', 'Surat Mills', '5408', 5, 5, 5, 150, 200, 'goods', '/demo/mfg/fabric-rayon-maroon.svg')
  RETURNING id INTO p_rayon;
  INSERT INTO public.products (organization_id, product_name, uom, category, hsn_code, gst_per, purchase_gst_percent, sale_gst_percent,
                               default_pur_price, default_sale_price, product_type, image_url)
  VALUES (v_org, 'DEMO Wooden Buttons 12mm', 'NOS', 'Trims', '9606', 12, 12, 12, 2, 4, 'goods', '/demo/mfg/buttons.svg')
  RETURNING id INTO p_buttons;

  INSERT INTO public.product_variants (organization_id, product_id, size, color, barcode, pur_price, sale_price, mrp, stock_qty, opening_qty)
  VALUES (v_org, p_cotton, 'MTR', 'Navy Blue', public.generate_next_barcode(v_org), 120, 160, 160, 0, 0) RETURNING id INTO v_cot_navy;
  INSERT INTO public.product_variants (organization_id, product_id, size, color, barcode, pur_price, sale_price, mrp, stock_qty, opening_qty)
  VALUES (v_org, p_cotton, 'MTR', 'Mustard', public.generate_next_barcode(v_org), 120, 160, 160, 0, 0) RETURNING id INTO v_cot_mustard;
  INSERT INTO public.product_variants (organization_id, product_id, size, color, barcode, pur_price, sale_price, mrp, stock_qty, opening_qty)
  VALUES (v_org, p_rayon, 'MTR', 'Maroon', public.generate_next_barcode(v_org), 150, 200, 200, 0, 0) RETURNING id INTO v_rayon;
  INSERT INTO public.product_variants (organization_id, product_id, size, color, barcode, pur_price, sale_price, mrp, stock_qty, opening_qty)
  VALUES (v_org, p_buttons, 'Free', 'Natural', public.generate_next_barcode(v_org), 2, 4, 4, 0, 0) RETURNING id INTO v_buttons;

  -- 5. Finished products: sizes x colours, barcodes, photos ------------------------------------
  INSERT INTO public.products (organization_id, product_name, uom, category, brand, style, hsn_code, gst_per, purchase_gst_percent, sale_gst_percent,
                               default_pur_price, default_sale_price, product_type, image_url)
  VALUES (v_org, 'DEMO Cotton A-Line Kurti', 'NOS', 'Kurti', 'House Brand', 'KRT-101', '6204', 5, 5, 5, 0, 899, 'goods', '/demo/mfg/kurti-navy.svg')
  RETURNING id INTO p_kurti;
  INSERT INTO public.products (organization_id, product_name, uom, category, brand, style, hsn_code, gst_per, purchase_gst_percent, sale_gst_percent,
                               default_pur_price, default_sale_price, product_type, image_url)
  VALUES (v_org, 'DEMO Rayon Anarkali Kurti', 'NOS', 'Kurti', 'House Brand', 'ANK-205', '6204', 5, 5, 5, 0, 1499, 'goods', '/demo/mfg/anarkali-maroon.svg')
  RETURNING id INTO p_anarkali;

  FOR r IN
    SELECT c.color, s.size, s.ord
      FROM (VALUES ('Navy Blue'), ('Mustard')) AS c(color)
      CROSS JOIN (VALUES ('S', 1), ('M', 2), ('L', 3), ('XL', 4)) AS s(size, ord)
     ORDER BY c.color DESC, s.ord
  LOOP
    INSERT INTO public.product_variants (organization_id, product_id, size, color, barcode, pur_price, sale_price, mrp, stock_qty, opening_qty)
    VALUES (v_org, p_kurti, r.size, r.color, public.generate_next_barcode(v_org), 0, 899, 999, 0, 0);
  END LOOP;
  FOR r IN SELECT * FROM (VALUES ('M', 1), ('L', 2), ('XL', 3), ('XXL', 4)) AS s(size, ord) ORDER BY ord LOOP
    INSERT INTO public.product_variants (organization_id, product_id, size, color, barcode, pur_price, sale_price, mrp, stock_qty, opening_qty)
    VALUES (v_org, p_anarkali, r.size, 'Maroon', public.generate_next_barcode(v_org), 0, 1499, 1699, 0, 0);
  END LOOP;

  INSERT INTO public.product_images (organization_id, product_id, image_url, display_order) VALUES
    (v_org, p_kurti, '/demo/mfg/kurti-navy.svg', 1),
    (v_org, p_kurti, '/demo/mfg/kurti-mustard.svg', 2),
    (v_org, p_anarkali, '/demo/mfg/anarkali-maroon.svg', 1),
    (v_org, p_cotton, '/demo/mfg/fabric-cotton-navy.svg', 1),
    (v_org, p_cotton, '/demo/mfg/fabric-cotton-mustard.svg', 2),
    (v_org, p_rayon, '/demo/mfg/fabric-rayon-maroon.svg', 1),
    (v_org, p_buttons, '/demo/mfg/buttons.svg', 1);

  -- 6. Buy the fabric: one purchase bill (stock goes in through the normal purchase trigger) ----
  v_bill_no := public.generate_purchase_bill_number_atomic(v_org);
  INSERT INTO public.purchase_bills (organization_id, supplier_id, supplier_name, supplier_invoice_no, software_bill_no, bill_date,
                                     gross_amount, gst_amount, net_amount, discount_amount, round_off, paid_amount, payment_status,
                                     total_qty, total_items, notes)
  VALUES (v_org, sup_fabric, 'DEMO Surat Textile Mills', 'STM/2026/4471', v_bill_no, v_today - 20,
          85000, 4250, 89250, 0, 0, 0, 'unpaid', 1150, 4, 'DEMO fabric purchase for production')
  RETURNING id INTO v_bill;

  FOR r IN
    SELECT * FROM (VALUES
      (v_cot_navy,    p_cotton,  'DEMO Cotton Cambric 60x60', 'MTR',  'Navy Blue', 250::numeric, 120::numeric, 160::numeric, 5::numeric, '5208', 'Fabric'),
      (v_cot_mustard, p_cotton,  'DEMO Cotton Cambric 60x60', 'MTR',  'Mustard',   200::numeric, 120::numeric, 160::numeric, 5::numeric, '5208', 'Fabric'),
      (v_rayon,       p_rayon,   'DEMO Rayon Floral Print',   'MTR',  'Maroon',    200::numeric, 150::numeric, 200::numeric, 5::numeric, '5408', 'Fabric'),
      (v_buttons,     p_buttons, 'DEMO Wooden Buttons 12mm',  'Free', 'Natural',   500::numeric,   2::numeric,   4::numeric, 12::numeric, '9606', 'Trims')
    ) AS x(sku, pid, pname, size, color, qty, pur, sale, gst, hsn, cat)
  LOOP
    v_line := v_line + 1;
    INSERT INTO public.purchase_items (bill_id, product_id, sku_id, product_name, size, color, barcode, qty, pur_price, sale_price, mrp,
                                       gst_per, hsn_code, line_total, bill_number, line_number, category)
    SELECT v_bill, r.pid, r.sku, r.pname, r.size, r.color, pv.barcode, r.qty, r.pur, r.sale, r.sale,
           r.gst, r.hsn, r.qty * r.pur, v_bill_no, v_line, r.cat
      FROM public.product_variants pv WHERE pv.id = r.sku;
  END LOOP;
  -- Totals from the lines (gross = qty x rate, 5% / 12% GST).
  UPDATE public.purchase_bills b
     SET gross_amount = t.gross, gst_amount = t.gst, net_amount = round(t.gross + t.gst), round_off = round(t.gross + t.gst) - (t.gross + t.gst),
         total_qty = t.qty, total_items = t.n
    FROM (SELECT SUM(line_total) AS gross, SUM(round(line_total * gst_per / 100, 2)) AS gst, SUM(qty) AS qty, COUNT(*) AS n
            FROM public.purchase_items WHERE bill_id = v_bill) t
   WHERE b.id = v_bill;

  -- 7. Design cards -------------------------------------------------------------------------------
  INSERT INTO public.mfg_designs (organization_id, design_no, design_name, finished_product_id, overhead_per_piece, notes)
  VALUES (v_org, 'DEMO-KRT-101', 'Cotton A-Line Kurti', p_kurti, 15, 'Front placket with 6 wooden buttons, 3/4 sleeves')
  RETURNING id INTO d_kurti;
  INSERT INTO public.mfg_design_materials (organization_id, design_id, material_product_id, material_type, qty_per_piece, wastage_percent, sort_order)
  VALUES (v_org, d_kurti, p_cotton, 'fabric', 2.25, 3, 1),
         (v_org, d_kurti, p_buttons, 'trim', 6, 0, 2);
  INSERT INTO public.mfg_design_stage_rates (organization_id, design_id, stage_id, rate)
  VALUES (v_org, d_kurti, s_cut, 8), (v_org, d_kurti, s_stitch, 55), (v_org, d_kurti, s_iron, 6), (v_org, d_kurti, s_qc, 0);

  INSERT INTO public.mfg_designs (organization_id, design_no, design_name, finished_product_id, overhead_per_piece, notes)
  VALUES (v_org, 'DEMO-ANK-205', 'Rayon Anarkali Kurti', p_anarkali, 20, 'Flared anarkali, yoke embroidery')
  RETURNING id INTO d_anarkali;
  INSERT INTO public.mfg_design_materials (organization_id, design_id, material_product_id, material_type, qty_per_piece, wastage_percent, sort_order)
  VALUES (v_org, d_anarkali, p_rayon, 'fabric', 3.0, 4, 1);
  INSERT INTO public.mfg_design_stage_rates (organization_id, design_id, stage_id, rate)
  VALUES (v_org, d_anarkali, s_cut, 10), (v_org, d_anarkali, s_stitch, 85), (v_org, d_anarkali, s_emb, 60),
         (v_org, d_anarkali, s_iron, 8), (v_org, d_anarkali, s_qc, 0);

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

  RAISE NOTICE 'Manufacturing demo loaded for %: lots %, %, %. Log out and in again (or refresh) to see the Manufacturing menu.',
    v_slug,
    (SELECT lot_no FROM public.mfg_lots WHERE id = l_a),
    (SELECT lot_no FROM public.mfg_lots WHERE id = l_b),
    (SELECT lot_no FROM public.mfg_lots WHERE id = l_c);
END;
$demo$;
