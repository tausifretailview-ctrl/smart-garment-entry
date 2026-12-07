-- SQL 164 — Review B23 (Dec 2026): the old Profit & Loss and Net Profit left out the last day's sales.
--
-- sales.sale_date is a date-and-time (timestamptz); get_pnl_aggregates and
-- get_net_profit_aggregates compared it with plain dates, which the database reads as midnight
-- UTC = 5:30 am India time. So "1 Apr to 30 Apr" counted sales from 1 Apr 5:30 am to 30 Apr
-- 5:30 am: nearly all of the last day was missing, and early-morning sales of the first day too.
-- Now a day is the India calendar day (00:00 to 23:59:59 IST), the same as the sale screens.
-- Returns, purchases and expenses use date columns and were already right; they are unchanged.
--
-- Same functions, same inputs and outputs; only the two sale_date lines change. Each keeps the
-- shop check added by the security review (_assert_org_access: only users of that shop).
-- Safe to run more than once.
-- UNDO: run supabase/migrations/20261226120000_legacy_profit_no_double_return.sql again.

CREATE OR REPLACE FUNCTION public.get_pnl_aggregates(p_org_id uuid, p_from_date date, p_to_date date)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  result JSON;
BEGIN
  PERFORM public._assert_org_access(p_org_id);
  SELECT json_build_object(
    'gross_sales', COALESCE((
      SELECT SUM(COALESCE(gross_amount, net_amount))
      FROM sales
      WHERE organization_id = p_org_id
        AND sale_date >= (p_from_date::timestamp AT TIME ZONE 'Asia/Kolkata')
        AND sale_date < ((p_to_date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
        AND deleted_at IS NULL
        AND is_cancelled = false
        AND net_amount >= 0
    ), 0),
    'sales_returns', COALESCE((
      SELECT SUM(COALESCE(gross_amount, net_amount))
      FROM sale_returns
      WHERE organization_id = p_org_id
        AND return_date >= p_from_date AND return_date <= p_to_date
        AND deleted_at IS NULL
        AND refund_type IN ('credit_note', 'exchange')
    ), 0),
    'purchases_gross', COALESCE((
      SELECT SUM(COALESCE(gross_amount, 0))
      FROM purchase_bills
      WHERE organization_id = p_org_id
        AND bill_date >= p_from_date AND bill_date <= p_to_date
        AND deleted_at IS NULL
    ), 0),
    'purchases_gst', COALESCE((
      SELECT SUM(COALESCE(gst_amount, 0))
      FROM purchase_bills
      WHERE organization_id = p_org_id
        AND bill_date >= p_from_date AND bill_date <= p_to_date
        AND deleted_at IS NULL
    ), 0),
    'purchase_returns', COALESCE((
      SELECT SUM(COALESCE(gross_amount, net_amount))
      FROM purchase_returns
      WHERE organization_id = p_org_id
        AND return_date >= p_from_date AND return_date <= p_to_date
        AND deleted_at IS NULL
    ), 0),
    'total_expenses', COALESCE((
      SELECT SUM(total_amount)
      FROM voucher_entries
      WHERE organization_id = p_org_id
        AND voucher_type = 'expense'
        AND voucher_date >= p_from_date AND voucher_date <= p_to_date
        AND deleted_at IS NULL
    ), 0),
    'input_gst', COALESCE((
      SELECT SUM(COALESCE(gst_amount, 0))
      FROM purchase_bills
      WHERE organization_id = p_org_id
        AND bill_date >= p_from_date AND bill_date <= p_to_date
        AND deleted_at IS NULL
    ), 0)
  ) INTO result;
  RETURN result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_net_profit_aggregates(p_org_id uuid, p_from_date date, p_to_date date)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  result JSON;
BEGIN
  PERFORM public._assert_org_access(p_org_id);
  SELECT json_build_object(
    'total_sales', COALESCE((
      SELECT SUM(net_amount)
      FROM sales
      WHERE organization_id = p_org_id
        AND sale_date >= (p_from_date::timestamp AT TIME ZONE 'Asia/Kolkata')
        AND sale_date < ((p_to_date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
        AND deleted_at IS NULL
        AND is_cancelled = false
        AND net_amount >= 0
    ), 0),
    'sales_returns', COALESCE((
      SELECT SUM(net_amount)
      FROM sale_returns
      WHERE organization_id = p_org_id
        AND return_date >= p_from_date AND return_date <= p_to_date
        AND deleted_at IS NULL
        AND refund_type IN ('credit_note', 'exchange')
    ), 0),
    'input_gst', COALESCE((
      SELECT SUM(COALESCE(gst_amount, 0))
      FROM purchase_bills
      WHERE organization_id = p_org_id
        AND bill_date >= p_from_date AND bill_date <= p_to_date
        AND deleted_at IS NULL
    ), 0),
    'total_expenses', COALESCE((
      SELECT SUM(total_amount)
      FROM voucher_entries
      WHERE organization_id = p_org_id
        AND voucher_type = 'expense'
        AND voucher_date >= p_from_date AND voucher_date <= p_to_date
        AND deleted_at IS NULL
    ), 0)
  ) INTO result;
  RETURN result;
END;
$function$;
