-- SQL 236: Sale Order number format + start number (Settings → Sale → Sale Order number).
--
-- settings.sale_settings keys:
--   sale_order_numbering_format  e.g. 'SO/{FY}/{N}' (default when blank), '{N}', 'ORD-{####}'
--       {FY} = 26-27   {YYYY} = 2026   {YY} = 26   {MM} = 12
--       {N}  = order number, {###} = number padded to 3 digits (longer numbers are kept whole)
--       No number placeholder → number is added at the end.
--   sale_order_series_start      first number of the series, e.g. '1' or '500'
--       (a full number like 'SO/26-27/500' is fine: the last digits are used).
--       It never goes below orders already saved in the same format.
--
-- Blank format = the old SO/YY-YY/N series, same sequence row, so nothing changes
-- for shops that do not touch the setting.

CREATE OR REPLACE FUNCTION public.sale_order_number_parts(
  p_organization_id uuid,
  OUT o_prefix text,
  OUT o_suffix text,
  OUT o_pad integer,
  OUT o_series text,
  OUT o_start integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_fmt TEXT;
  v_start_raw TEXT;
  v_is_default BOOLEAN := false;
  ist_date DATE;
  fy_start_year INTEGER;
  fy TEXT;
  m TEXT[];
BEGIN
  SELECT NULLIF(btrim(s.sale_settings->>'sale_order_numbering_format'), ''),
         NULLIF(btrim(s.sale_settings->>'sale_order_series_start'), '')
  INTO v_fmt, v_start_raw
  FROM public.settings s
  WHERE s.organization_id = p_organization_id
  LIMIT 1;

  IF v_fmt IS NULL OR upper(v_fmt) = 'SO/{FY}/{N}' THEN
    v_fmt := 'SO/{FY}/{N}';
    v_is_default := true;
  END IF;

  ist_date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  IF EXTRACT(MONTH FROM ist_date) >= 4 THEN
    fy_start_year := EXTRACT(YEAR FROM ist_date)::integer;
  ELSE
    fy_start_year := EXTRACT(YEAR FROM ist_date)::integer - 1;
  END IF;
  fy := SUBSTRING(fy_start_year::TEXT FROM 3 FOR 2) || '-'
        || SUBSTRING((fy_start_year + 1)::TEXT FROM 3 FOR 2);

  v_fmt := regexp_replace(v_fmt, '\{FY\}', fy, 'gi');
  v_fmt := regexp_replace(v_fmt, '\{YYYY\}', to_char(ist_date, 'YYYY'), 'gi');
  v_fmt := regexp_replace(v_fmt, '\{YY\}', to_char(ist_date, 'YY'), 'gi');
  v_fmt := regexp_replace(v_fmt, '\{MM\}', to_char(ist_date, 'MM'), 'gi');

  m := regexp_match(v_fmt, '^(.*?)\{(#+|N)\}(.*)$', 'i');
  IF m IS NULL THEN
    o_prefix := v_fmt;
    o_suffix := '';
    o_pad := 0;
  ELSE
    o_prefix := m[1];
    o_suffix := m[3];
    o_pad := CASE WHEN m[2] ~ '^#+$' AND length(m[2]) > 1 THEN length(m[2]) ELSE 0 END;
  END IF;

  IF v_is_default THEN
    o_series := 'SO/' || fy;              -- same row the old function used
  ELSE
    o_series := 'SOF:' || o_prefix || '{N}' || o_suffix;
  END IF;

  o_start := COALESCE(NULLIF(substring(v_start_raw FROM '(\d{1,9})\D*$'), '')::integer, 1);
  IF o_start < 1 THEN o_start := 1; END IF;

  -- A start typed in Settings counts in its own row, so a wrong start (5000 for 500)
  -- can be corrected once the order saved with it is deleted.
  IF v_start_raw IS NOT NULL THEN
    o_series := o_series || '@' || o_start::text;
  END IF;
END;
$function$;

-- Highest number already used by live orders in this prefix/suffix.
CREATE OR REPLACE FUNCTION public.sale_order_number_live_max(
  p_organization_id uuid, p_prefix text, p_suffix text
)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(MAX(mid::integer), 0)
  FROM (
    SELECT substr(order_number, length(p_prefix) + 1,
                  length(order_number) - length(p_prefix) - length(p_suffix)) AS mid
    FROM public.sale_orders
    WHERE organization_id = p_organization_id
      AND deleted_at IS NULL
      AND order_number LIKE replace(replace(replace(p_prefix, '\', '\\'), '%', '\%'), '_', '\_') || '%'
      AND right(order_number, length(p_suffix)) = p_suffix
      AND length(order_number) > length(p_prefix) + length(p_suffix)
  ) t
  WHERE mid ~ '^\d{1,9}$';
$function$;

CREATE OR REPLACE FUNCTION public.format_sale_order_number(
  p_prefix text, p_suffix text, p_pad integer, p_no integer
)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $function$
  SELECT p_prefix
    || CASE WHEN p_pad > 0 AND length(p_no::text) < p_pad
            THEN lpad(p_no::text, p_pad, '0') ELSE p_no::text END
    || p_suffix;
$function$;

CREATE OR REPLACE FUNCTION public.peek_sale_order_number(p_organization_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  p RECORD;
  v_seq INTEGER;
  v_next INTEGER;
  v_number TEXT;
  v_iter INTEGER := 0;
BEGIN
  IF p_organization_id IS NULL THEN
    RAISE EXCEPTION 'peek_sale_order_number: organization_id is required';
  END IF;

  IF auth.role() = 'anon'
  OR (auth.role() = 'authenticated'
      AND NOT (p_organization_id IN (SELECT public.get_user_organization_ids(auth.uid())))) THEN
    RAISE EXCEPTION 'Not authorized for this organization' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO p FROM public.sale_order_number_parts(p_organization_id);

  SELECT last_number INTO v_seq
  FROM public.bill_number_sequences
  WHERE organization_id = p_organization_id AND series = p.o_series;

  v_next := GREATEST(
    COALESCE(v_seq, 0),
    public.sale_order_number_live_max(p_organization_id, p.o_prefix, p.o_suffix),
    p.o_start - 1
  ) + 1;

  LOOP
    v_iter := v_iter + 1;
    v_number := public.format_sale_order_number(p.o_prefix, p.o_suffix, p.o_pad, v_next);
    EXIT WHEN v_iter > 10000 OR NOT EXISTS (
      SELECT 1 FROM public.sale_orders
      WHERE organization_id = p_organization_id
        AND order_number = v_number
        AND deleted_at IS NULL
    );
    v_next := v_next + 1;
  END LOOP;

  RETURN v_number;
END;
$function$;

CREATE OR REPLACE FUNCTION public.generate_sale_order_number(p_organization_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  p RECORD;
  v_next INTEGER;
  v_floor INTEGER;
  v_number TEXT;
  v_iter INTEGER := 0;
BEGIN
  IF p_organization_id IS NULL THEN
    RAISE EXCEPTION 'generate_sale_order_number: organization_id is required';
  END IF;

  IF auth.role() = 'anon'
  OR (auth.role() = 'authenticated'
      AND NOT (p_organization_id IN (SELECT public.get_user_organization_ids(auth.uid())))) THEN
    RAISE EXCEPTION 'Not authorized for this organization' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO p FROM public.sale_order_number_parts(p_organization_id);

  PERFORM pg_advisory_xact_lock(hashtext(p_organization_id::text || ':SO'));

  v_floor := GREATEST(
    public.sale_order_number_live_max(p_organization_id, p.o_prefix, p.o_suffix),
    p.o_start - 1
  );

  INSERT INTO public.bill_number_sequences (organization_id, series, last_number)
  VALUES (p_organization_id, p.o_series, v_floor + 1)
  ON CONFLICT (organization_id, series)
  DO UPDATE SET last_number = GREATEST(public.bill_number_sequences.last_number, v_floor) + 1
  RETURNING last_number INTO v_next;

  LOOP
    v_iter := v_iter + 1;
    IF v_iter > 10000 THEN
      RAISE EXCEPTION 'generate_sale_order_number exceeded 10000 iterations for org % / %',
        p_organization_id, p.o_series;
    END IF;

    v_number := public.format_sale_order_number(p.o_prefix, p.o_suffix, p.o_pad, v_next);

    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.sale_orders
      WHERE organization_id = p_organization_id
        AND order_number = v_number
        AND deleted_at IS NULL
    );
    v_next := v_next + 1;
  END LOOP;

  UPDATE public.bill_number_sequences
  SET last_number = v_next
  WHERE organization_id = p_organization_id
    AND series = p.o_series;

  RETURN v_number;
END;
$function$;

COMMENT ON FUNCTION public.generate_sale_order_number(uuid) IS
  'Race-safe sale order number per organization in the format from settings.sale_settings.sale_order_numbering_format (default SO/YY-YY/N) starting at sale_order_series_start. SQL 236.';

-- Helpers have no shop check of their own: only peek / generate call them, never a login.
REVOKE EXECUTE ON FUNCTION public.sale_order_number_parts(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sale_order_number_live_max(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sale_order_number_parts(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.sale_order_number_live_max(uuid, text, text) TO service_role;

REVOKE EXECUTE ON FUNCTION public.peek_sale_order_number(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.peek_sale_order_number(uuid) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.generate_sale_order_number(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_sale_order_number(uuid) TO authenticated, service_role;
