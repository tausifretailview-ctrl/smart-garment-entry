-- SQL182: Sale / POS bill number was CUT to the {###} width.
-- Postgres lpad('1915', 3, '0') returns '191' (lpad shortens longer text), so a shop whose
-- "Series Start From" is INV/26-27/1914 got INV/26-27/191, then 192 (after 1916-1919 all cut to
-- 191 again). Any series that passes 999 with {###} hit the same thing.
-- Fix: pad only numbers shorter than the placeholder; longer numbers are written in full.

CREATE OR REPLACE FUNCTION public.generate_custom_sale_number(
  p_organization_id uuid,
  p_format text,
  p_year text,
  p_month text,
  p_min_sequence integer DEFAULT 1
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_sequence integer;
  v_invoice_number text;
  v_like_pattern text;
  v_exists boolean;
  v_iter integer := 0;
BEGIN
  -- Keep the shop check from the security guard pass (only members of this shop).
  PERFORM public._assert_org_access(p_organization_id);
  PERFORM pg_advisory_xact_lock(hashtext(p_organization_id::text || ':sale'));

  IF p_format !~ '\{#+\}' THEN
    RAISE EXCEPTION 'Sale invoice numbering format "%" is missing a sequence placeholder like {###}. Please update Sale Settings → Invoice Numbering Format.', p_format
      USING ERRCODE = '22023';
  END IF;

  v_like_pattern := p_format;
  v_like_pattern := regexp_replace(v_like_pattern, '\{#+\}', '%');
  v_like_pattern := replace(v_like_pattern, '{YYYY}', '%');
  v_like_pattern := replace(v_like_pattern, '{YY}', '%');
  v_like_pattern := replace(v_like_pattern, '{MM}', '%');

  SELECT COALESCE(
    MAX(
      CAST(
        NULLIF(substring(sale_number from '/([0-9]+)$'), '') AS integer
      )
    ),
    p_min_sequence - 1
  ) + 1
  INTO v_sequence
  FROM sales
  WHERE organization_id = p_organization_id
    AND deleted_at IS NULL
    AND sale_number LIKE v_like_pattern;

  v_sequence := GREATEST(v_sequence, p_min_sequence);

  LOOP
    v_iter := v_iter + 1;
    IF v_iter > 10000 THEN
      RAISE EXCEPTION 'generate_custom_sale_number exceeded 10000 iterations for org % (format %).', p_organization_id, p_format;
    END IF;

    v_invoice_number := p_format;
    v_invoice_number := replace(v_invoice_number, '{YYYY}', p_year);
    v_invoice_number := replace(v_invoice_number, '{YY}', right(p_year, 2));
    v_invoice_number := replace(v_invoice_number, '{MM}', p_month);
    v_invoice_number := replace(v_invoice_number, '{#####}', CASE WHEN length(v_sequence::text) >= 5 THEN v_sequence::text ELSE lpad(v_sequence::text, 5, '0') END);
    v_invoice_number := replace(v_invoice_number, '{####}', CASE WHEN length(v_sequence::text) >= 4 THEN v_sequence::text ELSE lpad(v_sequence::text, 4, '0') END);
    v_invoice_number := replace(v_invoice_number, '{###}', CASE WHEN length(v_sequence::text) >= 3 THEN v_sequence::text ELSE lpad(v_sequence::text, 3, '0') END);

    SELECT EXISTS(
      SELECT 1 FROM sales
      WHERE organization_id = p_organization_id
        AND deleted_at IS NULL
        AND sale_number = v_invoice_number
    ) INTO v_exists;

    EXIT WHEN NOT v_exists;
    v_sequence := v_sequence + 1;
  END LOOP;

  RETURN v_invoice_number;
END;
$function$;

CREATE OR REPLACE FUNCTION public.generate_custom_pos_number(
  p_organization_id uuid,
  p_format text,
  p_year text,
  p_month text,
  p_min_sequence integer DEFAULT 1
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_sequence integer;
  v_invoice_number text;
  v_like_pattern text;
  v_exists boolean;
  v_iter integer := 0;
BEGIN
  -- Keep the shop check from the security guard pass (only members of this shop).
  PERFORM public._assert_org_access(p_organization_id);
  PERFORM pg_advisory_xact_lock(hashtext(p_organization_id::text || ':pos'));

  IF p_format !~ '\{#+\}' THEN
    RAISE EXCEPTION 'POS numbering format "%" is missing a sequence placeholder like {###}. Please update Sale Settings → POS Numbering Format.', p_format
      USING ERRCODE = '22023';
  END IF;

  v_like_pattern := p_format;
  v_like_pattern := regexp_replace(v_like_pattern, '\{#+\}', '%');
  v_like_pattern := replace(v_like_pattern, '{YYYY}', '%');
  v_like_pattern := replace(v_like_pattern, '{YY}', '%');
  v_like_pattern := replace(v_like_pattern, '{MM}', '%');

  SELECT COALESCE(
    MAX(
      CAST(
        NULLIF(substring(sale_number from '/([0-9]+)$'), '') AS integer
      )
    ),
    p_min_sequence - 1
  ) + 1
  INTO v_sequence
  FROM sales
  WHERE organization_id = p_organization_id
    AND deleted_at IS NULL
    AND sale_number LIKE v_like_pattern;

  v_sequence := GREATEST(v_sequence, p_min_sequence);

  LOOP
    v_iter := v_iter + 1;
    IF v_iter > 10000 THEN
      RAISE EXCEPTION 'generate_custom_pos_number exceeded 10000 iterations for org % (format %).', p_organization_id, p_format;
    END IF;

    v_invoice_number := p_format;
    v_invoice_number := replace(v_invoice_number, '{YYYY}', p_year);
    v_invoice_number := replace(v_invoice_number, '{YY}', right(p_year, 2));
    v_invoice_number := replace(v_invoice_number, '{MM}', p_month);
    v_invoice_number := replace(v_invoice_number, '{#####}', CASE WHEN length(v_sequence::text) >= 5 THEN v_sequence::text ELSE lpad(v_sequence::text, 5, '0') END);
    v_invoice_number := replace(v_invoice_number, '{####}', CASE WHEN length(v_sequence::text) >= 4 THEN v_sequence::text ELSE lpad(v_sequence::text, 4, '0') END);
    v_invoice_number := replace(v_invoice_number, '{###}', CASE WHEN length(v_sequence::text) >= 3 THEN v_sequence::text ELSE lpad(v_sequence::text, 3, '0') END);

    SELECT EXISTS(
      SELECT 1 FROM sales
      WHERE organization_id = p_organization_id
        AND deleted_at IS NULL
        AND sale_number = v_invoice_number
    ) INTO v_exists;

    EXIT WHEN NOT v_exists;
    v_sequence := v_sequence + 1;
  END LOOP;

  RETURN v_invoice_number;
END;
$function$;

COMMENT ON FUNCTION public.generate_custom_sale_number(uuid, text, text, text, integer) IS
  'Race-safe custom INV number. Never cuts a long number to the {###} width (1915 stayed 191 before). Uses trailing sequence after last slash; ignores soft-deleted sales; LIKE pattern from format.';

COMMENT ON FUNCTION public.generate_custom_pos_number(uuid, text, text, text, integer) IS
  'Race-safe custom POS number. Never cuts a long number to the {###} width (1915 stayed 191 before). Uses trailing sequence after last slash; ignores soft-deleted sales; LIKE pattern from format.';

GRANT EXECUTE ON FUNCTION public.generate_custom_sale_number(uuid, text, text, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_custom_pos_number(uuid, text, text, text, integer) TO authenticated;
