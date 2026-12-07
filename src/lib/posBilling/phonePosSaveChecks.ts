/**
 * Phone POS (owner app → Billing): the checks the computer POS makes just before a bill is saved
 * (POSSales passesPreSaveCartChecks), in the same order. The phone used to skip all of them, so a
 * bill refused at the counter could be made on the phone:
 * 1. stock — not enough stock (unless Settings → POS allows selling without stock);
 * 2. stock settlement — a product scanned into an open stock settlement session;
 * 3. counter shift — the shop needs an open shift to bill and this login has none;
 * 4. discount limit — more discount than User Rights allow this cashier.
 * Returns the message to show, or null when the bill may be saved.
 */
import { settlementLockedSaveToast } from "@/hooks/useOpenSettlementVariantIds";

export type PhonePosSaveBlock = { title: string; description: string };

export type PhonePosShortItem = { productName: string; size: string; requested: number; available: number };

export function phonePosSaveBlock(input: {
  shortItems: ReadonlyArray<PhonePosShortItem>;
  lockedItems: ReadonlyArray<{ productName?: string; barcode?: string | null }>;
  shiftRequiredButClosed: boolean;
  discountProblem: string | null;
}): PhonePosSaveBlock | null {
  if (input.shortItems.length > 0) {
    const list = input.shortItems
      .map((i) => `${i.productName}${i.size ? ` (${i.size})` : ""}: stock ${i.available}, bill ${i.requested}`)
      .join("; ");
    return { title: "Not enough stock", description: list };
  }
  if (input.lockedItems.length > 0) {
    return settlementLockedSaveToast([...input.lockedItems]);
  }
  if (input.shiftRequiredButClosed) {
    return {
      title: "Open your counter shift first",
      description:
        "This shop bills only with an open counter shift (Settings → POS → Counter shifts). Open your shift on the computer POS, then bill here.",
    };
  }
  if (input.discountProblem) {
    return { title: "Discount above your limit", description: input.discountProblem };
  }
  return null;
}
