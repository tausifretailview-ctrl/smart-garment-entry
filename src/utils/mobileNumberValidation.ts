/**
 * Mobile numbers typed into "Add customer" forms.
 *
 * A number is accepted when, after removing spaces / dashes / brackets, it is exactly
 * 10 digits. A leading +91 / 91 (12 digits) or 0 (11 digits) is allowed and ignored.
 * Anything else (typically a missed digit: 8 or 9 digits) is rejected so a wrong number
 * is not saved and WhatsApp / SMS do not silently fail later.
 *
 * International numbers: a number typed with a leading "+" (or "00") and a country code
 * other than 91 is accepted when it has 8 to 15 digits in all (the E.164 limit), e.g.
 * "+971 50 123 4567". It is saved as "+<digits>" so it is never mistaken for an Indian number.
 */

export const MOBILE_NUMBER_LENGTH = 10;
const INTERNATIONAL_MIN_DIGITS = 8;
const INTERNATIONAL_MAX_DIGITS = 15;

/**
 * Digits (country code first, no "+") of a number typed in international form with a
 * country code other than India's, or null when the text is not such a number.
 * "+91 ..." / "0091 ..." returns null: those stay on the Indian 10-digit rule.
 */
export function internationalPhoneDigits(raw: string | number | null | undefined): string | null {
  const text = String(raw ?? "").trim();
  let digits: string;
  if (text.startsWith("+")) {
    digits = text.replace(/\D/g, "");
  } else if (/^00[1-9]/.test(text.replace(/[\s\-().]/g, ""))) {
    digits = text.replace(/\D/g, "").slice(2);
  } else {
    return null;
  }
  if (!digits || digits.startsWith("0") || digits.startsWith("91")) return null;
  return digits;
}

/** "+<digits>" for a valid international (non-India) number, else null. */
export function normalizeInternationalPhone(raw: string | number | null | undefined): string | null {
  const digits = internationalPhoneDigits(raw);
  if (!digits) return null;
  if (digits.length < INTERNATIONAL_MIN_DIGITS || digits.length > INTERNATIONAL_MAX_DIGITS) return null;
  return `+${digits}`;
}

/** Digits of the number with an optional +91 / 0 prefix removed. */
export function mobileDigits(raw: string | null | undefined): string {
  let digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.length === MOBILE_NUMBER_LENGTH + 2 && digits.startsWith("91")) {
    digits = digits.slice(2);
  } else if (digits.length === MOBILE_NUMBER_LENGTH + 1 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }
  return digits;
}

/**
 * Error text for a mobile number, or null when it is acceptable.
 * Blank is acceptable unless `required` is set (many forms treat mobile as optional).
 */
export function mobileNumberError(
  raw: string | null | undefined,
  options: { required?: boolean } = {},
): string | null {
  const text = String(raw ?? "").trim();
  if (!text) return options.required ? "Mobile number is required" : null;
  const intlDigits = internationalPhoneDigits(text);
  if (intlDigits !== null) {
    if (intlDigits.length >= INTERNATIONAL_MIN_DIGITS && intlDigits.length <= INTERNATIONAL_MAX_DIGITS) return null;
    return `International number must be 8 to 15 digits including the country code (you entered ${intlDigits.length}).`;
  }
  const digits = mobileDigits(text);
  if (digits.length === MOBILE_NUMBER_LENGTH) return null;
  const entered = text.replace(/\D/g, "").length;
  return `Mobile number must be exactly ${MOBILE_NUMBER_LENGTH} digits (you entered ${entered}). For a foreign number, start with + and the country code.`;
}

export function isValidMobileNumber(
  raw: string | null | undefined,
  options: { required?: boolean } = {},
): boolean {
  return mobileNumberError(raw, options) === null;
}
