import type { SupabaseClient } from "@supabase/supabase-js";
import { format } from "date-fns";
import { getAccountingEngineSettingsRow } from "@/lib/data/orgSettings";
import { recordCustomerCreditNoteApplicationJournalEntry } from "@/utils/accounting/journalService";
import { isAccountingEngineEnabled } from "@/utils/accounting/isAccountingEngineEnabled";
import { ensureCreditNoteForSaleReturn } from "@/utils/ensureCreditNoteForSaleReturn";
import {
  ensureCreditNoteHeadroom,
  isSaleReturnConsumedAtBilling,
  resolveSaleReturnCnAvailable,
} from "@/utils/saleReturnCnBalance";
import { applyRecomputedSalePaymentState } from "@/utils/recomputeSalePaymentState";

export type CnInvoiceAllocation = {
  saleId: string;
  saleNumber?: string | null;
  amount: number;
};

export type ApplySaleReturnCnResult = {
  appliedTotal: number;
  remainingCredit: number;
  voucherIds: string[];
};

function voucherIdFromRpcPayload(rpcData: unknown): string {
  if (rpcData == null) return "";
  if (typeof rpcData === "string") return rpcData;
  if (Array.isArray(rpcData) && rpcData.length > 0 && typeof rpcData[0] === "object" && rpcData[0] !== null) {
    const o = rpcData[0] as Record<string, unknown>;
    return String(o.voucher_entry_id ?? o.voucher_id ?? o.id ?? "");
  }
  if (typeof rpcData === "object") {
    const o = rpcData as Record<string, unknown>;
    return String(o.voucher_entry_id ?? o.voucher_id ?? o.id ?? "");
  }
  return "";
}

/**
 * Apply one sale return's credit note to one or more invoices.
 *
 * Same writes as Sale Return → Adjust (AdjustCustomerCreditNoteDialog):
 * `adjust_invoice_balance` per invoice (raises sales.sale_return_adjust, writes the
 * `credit_note_adjustment` receipt voucher and the CN used amount), sale payment status
 * recompute, excess-advance release, GL journal when the accounting engine is on, then
 * `sale_returns.credit_available_balance / credit_status`.
 *
 * The caller validates amounts against what it shows; this throws on any failure
 * (format with `formatCnApplyError`).
 */
export async function applySaleReturnCnToInvoices(
  client: SupabaseClient,
  params: {
    organizationId: string;
    saleReturnId: string;
    /** credit_notes.id — already ensured to exist. */
    creditNoteId: string;
    /** Live CN available for this return (cap for the whole call). */
    maxCredit: number;
    returnNumber: string;
    allocations: CnInvoiceAllocation[];
  },
): Promise<ApplySaleReturnCnResult> {
  const { organizationId, saleReturnId, creditNoteId, maxCredit, returnNumber } = params;
  const entries = params.allocations
    .map((a) => ({ ...a, amount: Math.round((Number(a.amount) || 0) * 100) / 100 }))
    .filter((a) => a.amount > 0.01)
    .sort((a, b) => a.saleId.localeCompare(b.saleId));
  if (entries.length === 0) {
    return { appliedTotal: 0, remainingCredit: Math.max(0, maxCredit), voucherIds: [] };
  }
  const total = entries.reduce((s, e) => s + e.amount, 0);
  if (total > maxCredit + 0.01) {
    throw new Error("exceeds available credit note balance");
  }

  const sb = client as any;
  const acct = await getAccountingEngineSettingsRow(organizationId, client);
  const glOn = isAccountingEngineEnabled(acct as { accounting_engine_enabled?: boolean } | null);
  const today = format(new Date(), "yyyy-MM-dd");

  let appliedTotal = 0;
  const voucherIds: string[] = [];

  for (const { saleId, saleNumber, amount } of entries) {
    await ensureCreditNoteHeadroom(client, {
      organizationId,
      creditNoteId,
      amountNeeded: amount,
      maxPoolFromReturn: maxCredit,
      saleReturnId,
    });
    const { data: rpcData, error } = await sb.rpc("adjust_invoice_balance", {
      p_organization_id: organizationId,
      p_invoice_id: saleId,
      p_adjustment_type: "CREDIT_NOTE",
      p_source_document_id: creditNoteId,
      p_amount_applied: amount,
    });
    if (error) throw error;
    appliedTotal += amount;

    // Persist status from compute_sale_settlement (paid + SRA vs net).
    try {
      await applyRecomputedSalePaymentState(saleId, organizationId, client);
    } catch (recomputeErr) {
      console.warn("CN adjust: sale payment recompute failed", saleId, recomputeErr);
    }

    try {
      const { releaseExcessAdvanceOnSale } = await import("@/utils/releaseExcessAdvanceSettlement");
      await releaseExcessAdvanceOnSale(organizationId, saleId, client);
    } catch (releaseErr) {
      console.warn("CN adjust: excess advance release failed", saleId, releaseErr);
    }

    let voucherEntryId = voucherIdFromRpcPayload(rpcData);
    if (!voucherEntryId && glOn) {
      const { data: vRows, error: vErr } = await client
        .from("voucher_entries")
        .select("id")
        .eq("organization_id", organizationId)
        .eq("reference_type", "sale")
        .eq("reference_id", saleId)
        .eq("voucher_type", "receipt")
        .eq("payment_method", "credit_note_adjustment")
        .order("created_at", { ascending: false })
        .limit(1);
      if (vErr) throw vErr;
      voucherEntryId = (vRows?.[0] as { id?: string } | undefined)?.id || "";
    }
    if (voucherEntryId) voucherIds.push(voucherEntryId);

    if (glOn) {
      if (!voucherEntryId) {
        // adjust_invoice_balance writes the voucher inline; absence means RPC failed silently.
        throw new Error("Receipt voucher missing for credit-note adjustment.");
      }
      await recordCustomerCreditNoteApplicationJournalEntry(
        voucherEntryId,
        organizationId,
        amount,
        today,
        `Credit note ${returnNumber} → ${saleNumber || saleId}`,
        client,
      );
    }
  }

  const remainingCredit = Math.max(0, Math.round((maxCredit - appliedTotal) * 100) / 100);
  const nextCreditStatus = remainingCredit <= 0.01 ? "adjusted" : "partially_adjusted";
  const linkedSaleForStatus = entries.length === 1 ? entries[0].saleId : null;

  const { error: returnUpdateError } = await client
    .from("sale_returns")
    .update({
      credit_available_balance: remainingCredit,
      credit_status: nextCreditStatus,
      linked_sale_id: linkedSaleForStatus,
    })
    .eq("id", saleReturnId)
    .eq("organization_id", organizationId);
  if (returnUpdateError) throw returnUpdateError;

  return { appliedTotal, remainingCredit, voucherIds };
}

/**
 * Live check + credit_notes row for a return before applying it.
 * Returns the live available amount and the credit note id, or throws a user-facing message.
 */
export async function prepareSaleReturnCnForApply(
  client: SupabaseClient,
  params: {
    organizationId: string;
    saleReturnId: string;
    creditNoteIdHint?: string | null;
    returnNumber: string;
    customerName?: string;
    creditAmountFallback?: number;
  },
): Promise<{ available: number; creditNoteId: string }> {
  const live = await resolveSaleReturnCnAvailable(client, {
    organizationId: params.organizationId,
    saleReturnId: params.saleReturnId,
    healCabDrift: true,
  });
  const { data: current, error } = await client
    .from("sale_returns")
    .select("credit_status, linked_sale_id")
    .eq("id", params.saleReturnId)
    .eq("organization_id", params.organizationId)
    .maybeSingle();
  if (error) throw error;
  const status = String((current as any)?.credit_status || "");
  // A return absorbed into an invoice at billing already gave its credit — never apply it twice.
  if (isSaleReturnConsumedAtBilling({ credit_status: status, linked_sale_id: (current as any)?.linked_sale_id })) {
    throw new Error(`${params.returnNumber} was already adjusted at billing`);
  }
  if (status === "refunded" || live.available <= 0.01) {
    throw new Error(`${params.returnNumber} has no credit left to adjust`);
  }
  const creditNoteId = await ensureCreditNoteForSaleReturn(client, {
    organizationId: params.organizationId,
    saleReturnId: params.saleReturnId,
    creditNoteIdHint: params.creditNoteIdHint,
    customerNameFallback: params.customerName,
    returnNumberFallback: params.returnNumber,
    creditAmountFallback: params.creditAmountFallback,
  });
  if (!creditNoteId) throw new Error(`Could not prepare credit note for ${params.returnNumber}`);
  return { available: Math.max(0, Math.round(live.available)), creditNoteId };
}
