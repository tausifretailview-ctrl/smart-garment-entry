/** True when Postgres unique on (organization_id, order_number) fired. */
export function isSaleOrderNumberConflict(error: {
  code?: string;
  message?: string;
  details?: string;
} | null | undefined): boolean {
  if (!error) return false;
  const blob = `${error.code || ""} ${error.message || ""} ${error.details || ""}`;
  const isDup = error.code === "23505" || /duplicate key/i.test(blob);
  if (!isDup) return false;
  return /order_number|sale_orders_organization_order_number/i.test(blob);
}

/** peek_sale_order_number is not on production until the race-safe migration is applied. */
export function isMissingSaleOrderNumberRpc(error: {
  code?: string;
  message?: string;
} | null | undefined): boolean {
  if (!error) return false;
  const msg = String(error.message || "");
  return (
    error.code === "42883" ||
    error.code === "PGRST202" ||
    /could not find the function|does not exist/i.test(msg)
  );
}

/** IST Apr–Mar prefix, e.g. SO/26-27/ — matches generate_sale_order_number. */
export function saleOrderFyPrefixIst(now = new Date()): string {
  const ist = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const m = ist.getMonth() + 1;
  const y = ist.getFullYear();
  const fyStart = m >= 4 ? y : y - 1;
  return `SO/${String(fyStart).slice(-2)}-${String(fyStart + 1).slice(-2)}/`;
}

/**
 * First number a Sale Order format gives, for the Settings preview.
 * Mirrors sale_order_number_parts / format_sale_order_number (SQL 236):
 * {FY} 26-27, {YYYY}, {YY}, {MM}; {N} = number, {###} = padded number.
 * Blank format = SO/{FY}/{N}. Start = first number (last digits of the text).
 */
export function previewSaleOrderNumber(
  format: string | null | undefined,
  start: string | number | null | undefined,
  now = new Date(),
): string {
  const ist = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const y = ist.getFullYear();
  const mo = ist.getMonth() + 1;
  const fyStart = mo >= 4 ? y : y - 1;
  const fy = `${String(fyStart).slice(-2)}-${String(fyStart + 1).slice(-2)}`;
  let fmt = String(format ?? "").trim() || "SO/{FY}/{N}";
  fmt = fmt
    .replace(/\{FY\}/gi, fy)
    .replace(/\{YYYY\}/gi, String(y))
    .replace(/\{YY\}/gi, String(y).slice(-2))
    .replace(/\{MM\}/gi, String(mo).padStart(2, "0"));
  const digits = String(start ?? "").trim().match(/(\d{1,9})\D*$/);
  const n = Math.max(1, digits ? parseInt(digits[1], 10) : 1);
  const m = fmt.match(/^(.*?)\{(#+|N)\}(.*)$/i);
  if (!m) return `${fmt}${n}`;
  const pad = /^#+$/.test(m[2]) && m[2].length > 1 ? m[2].length : 0;
  return `${m[1]}${String(n).padStart(pad, "0")}${m[3]}`;
}
