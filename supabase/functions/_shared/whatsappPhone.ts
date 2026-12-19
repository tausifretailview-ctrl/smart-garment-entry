/** A WhatsApp group id (…@g.us), only sendable through Ezzy ERP WhatsApp (the wa-gateway). */
export function isWhatsAppGroupId(phone: string | null | undefined): boolean {
  return /^[0-9-]+@g\.us$/.test(String(phone ?? "").trim());
}

/** Normalize phone for WhatsApp send (Indian numbers → 91 prefix). A group id passes through as is. */
export function formatPhoneNumber(phone: string): string {
  if (!phone) return "";
  if (isWhatsAppGroupId(phone)) return phone.trim();

  const cleaned = phone.replace(/\D/g, "");

  // Saved with "+" and a country code (international customer): already complete
  if (phone.trim().startsWith("+")) return cleaned;

  if (cleaned.length === 10) {
    return `91${cleaned}`;
  }

  return cleaned;
}
