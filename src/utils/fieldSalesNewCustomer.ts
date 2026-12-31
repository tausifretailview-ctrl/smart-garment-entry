/** What the salesman typed in the search box goes into Mobile (digits) or Name. */
export function splitCustomerSearchText(text: string): { name: string; phone: string } {
  const t = text.trim();
  if (!t) return { name: "", phone: "" };
  return /^\+?[\d\s-]+$/.test(t) ? { name: "", phone: t } : { name: t, phone: "" };
}
