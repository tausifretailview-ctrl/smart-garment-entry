import { supabase } from "@/integrations/supabase/client";
import {
  fetchSameDaySupplierBills,
  findActiveBillWithSupplierInvoice,
  type BillWithInvoiceNo,
  type SameDayBill,
} from "@/lib/data/purchaseDuplicateChecks";
import { findDcMixedBarcodes, type DcMixedBarcode } from "@/utils/dcBarcodeMix";

/**
 * Purchase Entry's checks before a save used to run one after another: invoice number,
 * clash with another bill, same-day bills, GST / DC mix. Each is a round trip of about
 * 0.3-1 s on a shop's connection. None writes anything and each needs only what is on
 * screen when Save is pressed, so they start together here. The save still uses each
 * result at the same point and in the same order as before (after the same dialogs), and
 * reads again whenever its inputs changed in the meantime.
 */

export type AllocationResult = { data: unknown; error: unknown };

/** `allocate_supplier_invoice_number` only reads (it takes a lock for its own transaction). Never rejects. */
export async function allocateSupplierInvoiceNumber(organizationId: string, supplierId: string): Promise<AllocationResult> {
  try {
    const { data, error } = await supabase.rpc("allocate_supplier_invoice_number", {
      p_organization_id: organizationId,
      p_supplier_id: supplierId,
    });
    return { data, error };
  } catch (error) {
    return { data: null, error };
  }
}

/** The clash check as it was asked, so the save can tell whether it still applies. */
export type PrefetchedClash = {
  supplierId: string;
  invoiceNo: string;
  excludeBillId: string | null;
  bill: BillWithInvoiceNo | null;
};

export type PurchaseSavePrefetch = {
  allocation: Promise<AllocationResult> | null;
  /** Never rejects; a failed check resolves to null and the save asks again itself. */
  clash: Promise<PrefetchedClash | null> | null;
  /** Never rejects (a failed read gives no bills, as before). */
  sameDayBills: Promise<SameDayBill[]> | null;
  /** Never rejects (a failed read gives no mix, as before). */
  dcMixed: Promise<DcMixedBarcode[]> | null;
};

export function startPurchaseSavePrefetch(opts: {
  organizationId: string | null;
  supplierId: string | null;
  billDate: string;
  isEditMode: boolean;
  /** The invoice number is the auto serial (not typed by hand): allocate it. */
  allocateInvoiceNo: boolean;
  typedInvoiceNo: string;
  lines: ReadonlyArray<{ sku_id?: string | null }>;
  askDcMix: boolean;
  isDcPurchase: boolean;
  /** The bill the clash check must ignore for this invoice number (the bill being edited, or one partly saved). */
  clashExcludeBillId: (invoiceNo: string) => string | null;
}): PurchaseSavePrefetch {
  const { organizationId, supplierId, isEditMode } = opts;
  if (!organizationId) return { allocation: null, clash: null, sameDayBills: null, dcMixed: null };

  const allocation =
    !isEditMode && supplierId && opts.allocateInvoiceNo
      ? allocateSupplierInvoiceNumber(organizationId, supplierId)
      : null;

  const clash = supplierId
    ? (async (): Promise<PrefetchedClash | null> => {
        let invoiceNo = opts.typedInvoiceNo;
        if (allocation) {
          const { data, error } = await allocation;
          // A failed allocation falls back to a number worked out on screen: the save checks that one.
          if (error) return null;
          if (data) invoiceNo = String(data);
        }
        invoiceNo = invoiceNo.trim();
        if (!invoiceNo) return null;
        try {
          const excludeBillId = opts.clashExcludeBillId(invoiceNo) ?? null;
          const bill = await findActiveBillWithSupplierInvoice(organizationId, supplierId, invoiceNo, excludeBillId);
          return { supplierId, invoiceNo, excludeBillId, bill };
        } catch {
          return null;
        }
      })()
    : null;

  const sameDayBills =
    !isEditMode && supplierId
      ? fetchSameDaySupplierBills(organizationId, supplierId, opts.billDate).catch(() => [] as SameDayBill[])
      : null;

  const dcMixed = opts.askDcMix
    ? findDcMixedBarcodes(supabase, organizationId, opts.lines, opts.isDcPurchase).catch(() => [] as DcMixedBarcode[])
    : null;

  return { allocation, clash, sameDayBills, dcMixed };
}

/** The set of SKUs on a bill, in a form that can be compared. */
export function skuSetKey(lines: ReadonlyArray<{ sku_id?: string | null }>): string {
  return [...new Set(lines.map((l) => String(l.sku_id || "").trim()).filter(Boolean))].sort().join(",");
}
