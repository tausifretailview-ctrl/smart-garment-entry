import { istCalendarYmd } from "@/lib/localDayBounds";
import { syncBillPointsAfterReturn } from "@/lib/data/billPointsAfterReturn";
import { findLiveReturnsLinkedToSale, saleDeleteBlockedByReturnMessage } from "@/utils/saleDeleteReturnGuard";
import { getAccountingEngineSettingsRow } from "@/lib/data/orgSettings";
import { hardDeleteDocument, isOneStepHardDeleteEntity } from "@/lib/hardDeleteDocument";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useToast } from "@/hooks/use-toast";
import { orgSettingsQueryKey } from "@/hooks/useSettings";
import { filedPeriodForDate, filedPeriodLockMessage, resolveGstFilings } from "@/utils/gstFiling";
import { resolveGstFilingPrefs } from "@/utils/gstReadiness";
import { useProductProtection } from "@/hooks/useProductProtection";
import { logError } from "@/lib/errorLogger";
import { bestEffortWrite } from "@/lib/rollbackStep";
import { deleteLedgerEntries, ensureCustomerLedgerAfterSaleRestore } from "@/lib/customerLedger";
import { invalidateMoneyViewsAfterMutation } from "@/utils/moneyViewFreshnessInvalidation";
import {
  recordPurchaseJournalEntry,
  recordPurchaseReturnJournalEntry,
  repostJournalForRestoredVoucher,
  recordSaleJournalEntry,
  recordSaleReturnJournalEntry,
} from "@/utils/accounting/journalService";
import { isAccountingEngineEnabled } from "@/utils/accounting/isAccountingEngineEnabled";
import { parsePurchaseBillDeleteResult } from "@/utils/purchaseBillDeleteResult";
import { resyncBillAfterSupplierPaymentRestore } from "@/utils/supplierPaymentDelete";
import {
  restoreExchangeRefundsForSale,
  softDeleteExchangeRefundsForSale,
  type LeftoverExchangeRefund,
} from "@/utils/exchangeRefundAfterDelete";
import {
  formatSaleRestoreFindHint,
  friendlySaleNumberRestoreError,
  isSaleNumberActiveUniqueViolation,
  withSaleRestoreNumberResolution,
} from "@/utils/saleRestoreNumber";

export type SoftDeleteEntity = 
  | "customers"
  | "suppliers"
  | "employees"
  | "products"
  | "purchase_bills"
  | "sales"
  | "sale_returns"
  | "purchase_returns"
  | "sale_orders"
  | "purchase_orders"
  | "quotations"
  | "voucher_entries"
  | "credit_notes";

export interface StockDependency {
  sale_id: string;
  sale_number: string;
  sale_date: string;
  product_name: string;
  size: string;
  quantity: number;
  would_go_negative: boolean;
  current_stock: number;
  purchased_qty: number;
}

export type SoftDeleteOptions = {
  /** Called after purchase bill delete with leftover zero-stock existing products (review hint). */
  onPurchaseBillZeroStock?: (count: number) => void;
  /** Called after purchase bill delete with count of new product masters recycled. */
  onPurchaseBillNewProductsDeleted?: (count: number) => void;
  /** Called after sale soft-delete with stock qty restored to product_variants. */
  onSaleStockRestored?: (info: {
    qtyRestored: number;
    lines: number;
    saleNumber?: string;
    alreadyDeleted?: boolean;
  }) => void;
  /** Called after sale soft-delete with the POS exchange refund vouchers deleted with the bill. */
  onExchangeRefundVouchersDeleted?: (vouchers: LeftoverExchangeRefund[]) => void;
};

export interface BulkHardDeleteResult {
  successCount: number;
  failedCount: number;
  blockedProducts: Array<{ id: string; usedIn: string[] }>;
}

export function useSoftDelete() {
  const { user } = useAuth();
  const { organizationRole, currentOrganization } = useOrganization();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { checkVariantHasTransactions, checkProductHasTransactions } = useProductProtection();

  const softDelete = async (
    entity: SoftDeleteEntity,
    id: string,
    options?: SoftDeleteOptions,
  ) => {
    if (!user?.id) {
      toast({ title: "Error", description: "User not authenticated", variant: "destructive" });
      return false;
    }

    try {
      switch (entity) {
        case "purchase_bills": {
          const { data, error: pbError } = await supabase.rpc("soft_delete_purchase_bill", {
            p_bill_id: id,
            p_user_id: user.id,
          });
          if (pbError) throw pbError;
          const parsed = parsePurchaseBillDeleteResult(data);
          if (parsed.autoDeletedProducts > 0) {
            options?.onPurchaseBillNewProductsDeleted?.(parsed.autoDeletedProducts);
          }
          if (parsed.zeroStockRemaining > 0) {
            options?.onPurchaseBillZeroStock?.(parsed.zeroStockRemaining);
          }
          break;
        }

        case "sales": {
          // A bill dated in a GST period already marked filed (GST Filing page) stays as filed.
          const gstSettings = queryClient.getQueryData<{ report_settings?: unknown } | null>(
            orgSettingsQueryKey(currentOrganization?.id),
          );
          const gstFilings = resolveGstFilings(gstSettings);
          if (Object.keys(gstFilings).length > 0) {
            const { data: dated } = await supabase
              .from("sales")
              .select("sale_number, sale_date, payment_status")
              .eq("id", id)
              .maybeSingle();
            const filedLock =
              String(dated?.payment_status || "").toLowerCase() === "hold"
                ? null
                : filedPeriodForDate(gstFilings, resolveGstFilingPrefs(gstSettings).scheme, dated?.sale_date);
            if (filedLock) throw new Error(filedPeriodLockMessage(dated?.sale_number, filedLock));
          }
          // A bill that has a live sale return adjusted on it must have that return
          // deleted first; deleting the bill underneath it strands the return's credit.
          const linkedReturns = await findLiveReturnsLinkedToSale(supabase, id);
          if (linkedReturns.length > 0) {
            const { data: saleNoRow } = await supabase
              .from("sales")
              .select("sale_number")
              .eq("id", id)
              .maybeSingle();
            throw new Error(
              saleDeleteBlockedByReturnMessage(saleNoRow?.sale_number, linkedReturns),
            );
          }
          const { data: saleDeleteResult, error: saleError } = await supabase.rpc(
            "soft_delete_sale",
            {
              p_sale_id: id,
              p_user_id: user.id,
            },
          );
          if (saleError) throw saleError;
          const result =
            saleDeleteResult && typeof saleDeleteResult === "object"
              ? (saleDeleteResult as {
                  success?: boolean;
                  error?: string;
                  qty_restored?: number;
                  lines?: number;
                  sale_number?: string;
                  already_deleted?: boolean;
                })
              : null;
          if (result && result.success === false) {
            throw new Error(result.error || "Failed to delete sale");
          }
          options?.onSaleStockRestored?.({
            qtyRestored: Number(result?.qty_restored ?? 0),
            lines: Number(result?.lines ?? 0),
            saleNumber: result?.sale_number,
            alreadyDeleted: Boolean(result?.already_deleted),
          });
          // The bill is gone, so its POS exchange cash refund is void too.
          if (currentOrganization?.id) {
            const { deleted } = await softDeleteExchangeRefundsForSale(
              supabase,
              currentOrganization.id,
              result?.sale_number,
              id,
              user.id,
            );
            for (const v of deleted) {
              await deleteLedgerEntries({
                organizationId: currentOrganization.id,
                voucherNo: v.voucher_number,
                voucherTypes: ["PAYMENT"],
              });
            }
            if (deleted.length > 0) options?.onExchangeRefundVouchersDeleted?.(deleted);
          }
          break;
        }

        case "sale_returns": {
          // The bill this return was made against (if any): its points come back with the goods.
          const { data: returnRow } = await supabase
            .from("sale_returns")
            .select("organization_id, original_sale_number, return_number")
            .eq("id", id)
            .maybeSingle();
          const { error: srError } = await supabase.rpc("soft_delete_sale_return", {
            p_return_id: id,
            p_user_id: user.id,
          });
          if (srError) throw srError;
          const againstBill = (returnRow as { organization_id?: string; original_sale_number?: string | null; return_number?: string | null } | null);
          if (againstBill?.organization_id && againstBill.original_sale_number) {
            void syncBillPointsAfterReturn(supabase as never, {
              organizationId: againstBill.organization_id,
              saleNumber: againstBill.original_sale_number,
              reason: `return ${againstBill.return_number ?? ""} deleted`.trim(),
            }).catch((e) => console.error("Points after return delete failed (non-blocking):", e));
          }
          break;
        }

        case "purchase_returns":
          const { error: prError } = await supabase.rpc("soft_delete_purchase_return", {
            p_return_id: id,
            p_user_id: user.id,
          });
          if (prError) throw prError;
          break;

        case "sale_orders":
          const { error: soError } = await supabase.rpc("soft_delete_sale_order", {
            p_order_id: id,
            p_user_id: user.id,
          });
          if (soError) throw soError;
          break;

        case "quotations":
          const { error: qError } = await supabase.rpc("soft_delete_quotation", {
            p_quotation_id: id,
            p_user_id: user.id,
          });
          if (qError) throw qError;
          break;

        case "voucher_entries":
          const { error: vError } = await supabase.rpc("soft_delete_voucher", {
            p_voucher_id: id,
            p_user_id: user.id,
          });
          if (vError) throw vError;
          break;

        default:
          const { error } = await supabase
            .from(entity)
            .update({
              deleted_at: new Date().toISOString(),
              deleted_by: user.id,
            })
            .eq("id", id);
          if (error) throw error;
      }

      return true;
    } catch (error: any) {
      logError(
        {
          operation: `entity_soft_delete_${entity}`,
          additionalContext: { entity, id },
        },
        error
      );
      console.error(`Error soft deleting ${entity}:`, error);
      toast({
        title: "Error",
        description: error.message || `Failed to delete ${entity}`,
        variant: "destructive",
      });
      return false;
    }
  };

  const bulkSoftDelete = async (
    entity: SoftDeleteEntity,
    ids: string[],
    options?: SoftDeleteOptions,
  ) => {
    let successCount = 0;
    let totalZeroStockProducts = 0;
    let totalNewProductsDeleted = 0;
    for (const id of ids) {
      if (entity === "purchase_bills") {
        const ok = await softDelete(entity, id, {
          onPurchaseBillZeroStock: (n) => {
            totalZeroStockProducts += n;
          },
          onPurchaseBillNewProductsDeleted: (n) => {
            totalNewProductsDeleted += n;
          },
        });
        if (ok) successCount++;
      } else {
        const success = await softDelete(entity, id);
        if (success) successCount++;
      }
    }
    if (entity === "purchase_bills" && totalNewProductsDeleted > 0) {
      options?.onPurchaseBillNewProductsDeleted?.(totalNewProductsDeleted);
    }
    if (entity === "purchase_bills" && totalZeroStockProducts > 0) {
      options?.onPurchaseBillZeroStock?.(totalZeroStockProducts);
    }
    return successCount;
  };

  const restore = async (entity: SoftDeleteEntity, id: string): Promise<boolean | string> => {
    try {
      let restoreNote: string | null = null;
      switch (entity) {
        case "purchase_bills": {
          const { error: pbError } = await supabase.rpc("restore_purchase_bill", { p_bill_id: id });
          if (pbError) throw pbError;
          const { data: billRow } = await supabase
            .from("purchase_bills")
            .select("organization_id, net_amount, paid_amount, bill_date")
            .eq("id", id)
            .maybeSingle();
          if (billRow?.organization_id) {
            const setB = await getAccountingEngineSettingsRow(billRow.organization_id, supabase);
            if (isAccountingEngineEnabled(setB as { accounting_engine_enabled?: boolean } | null)) {
              try {
                const billYmd =
                  billRow.bill_date != null ? String(billRow.bill_date).slice(0, 10) : undefined;
                await recordPurchaseJournalEntry(
                  id,
                  billRow.organization_id,
                  Number(billRow.net_amount) || 0,
                  Number(billRow.paid_amount ?? 0),
                  "pay_later",
                  supabase,
                  billYmd
                );
              } catch (glErr) {
                console.error("Repost Purchase journal after restore:", glErr);
                toast({
                  title: "Ledger warning",
                  description:
                    "Purchase bill was restored but the day book entry could not be reposted. Check Journal Vouchers or contact support.",
                  variant: "destructive",
                });
              }
            }
          }
          break;
        }

        case "sales": {
          const { data: deletedSaleRow } = await supabase
            .from("sales")
            .select("organization_id, sale_number, deleted_at")
            .eq("id", id)
            .maybeSingle();
          try {
            restoreNote = await withSaleRestoreNumberResolution(id, async () => {
              const { error: saleRestErr } = await supabase.rpc("restore_sale", { p_sale_id: id });
              if (saleRestErr) throw saleRestErr;
            });
          } catch (saleRestErr) {
            if (isSaleNumberActiveUniqueViolation(saleRestErr)) {
              throw new Error(friendlySaleNumberRestoreError());
            }
            throw saleRestErr;
          }
          const { data: saleRow } = await supabase
            .from("sales")
            .select(
              "organization_id, customer_id, sale_number, net_amount, paid_amount, payment_method, sale_date, sale_return_adjust, refund_amount",
            )
            .eq("id", id)
            .maybeSingle();
          if (saleRow?.organization_id) {
            try {
              await ensureCustomerLedgerAfterSaleRestore(saleRow);
            } catch (ledgerErr) {
              console.error("Rebuild customer statement after sale restore:", ledgerErr);
            }
            // Bring back the exchange refund vouchers that were deleted with the bill.
            const restoredRefunds = await restoreExchangeRefundsForSale(
              supabase,
              saleRow.organization_id,
              deletedSaleRow?.sale_number ?? saleRow.sale_number,
              id,
              deletedSaleRow?.deleted_at,
            );
            for (const v of restoredRefunds) {
              if (!v.id) continue;
              try {
                await repostJournalForRestoredVoucher(v.id, supabase);
              } catch (glErr) {
                console.error("Repost exchange refund journal after sale restore:", glErr);
              }
            }
            invalidateMoneyViewsAfterMutation(
              queryClient,
              saleRow.organization_id,
              saleRow.customer_id,
            );
            const findHint = formatSaleRestoreFindHint({
              saleNumber: saleRow.sale_number,
              saleDate: saleRow.sale_date,
            });
            restoreNote = restoreNote
              ? `${restoreNote} ${findHint}`
              : `${saleRow.sale_number || "Sale"} restored. Stock deducted again. ${findHint}`;
            if (restoredRefunds.length > 0) {
              restoreNote += ` Exchange refund ${restoredRefunds.map((v) => v.voucher_number).join(", ")} restored too.`;
            }
            const setS = await getAccountingEngineSettingsRow(saleRow.organization_id, supabase);
            if (isAccountingEngineEnabled(setS as { accounting_engine_enabled?: boolean } | null)) {
              try {
                const saleYmd =
                  saleRow.sale_date != null ? String(saleRow.sale_date).slice(0, 10) : undefined;
                await recordSaleJournalEntry(
                  id,
                  saleRow.organization_id,
                  Number(saleRow.net_amount) || 0,
                  Number(saleRow.paid_amount ?? 0),
                  String(saleRow.payment_method || "cash"),
                  supabase,
                  saleYmd
                );
              } catch (glErr) {
                console.error("Repost Sale journal after restore:", glErr);
                toast({
                  title: "Ledger warning",
                  description:
                    "Sale was restored but the day book entry could not be reposted. Check Journal Vouchers or contact support.",
                  variant: "destructive",
                });
              }
            }
          }
          break;
        }

        case "sale_returns":
          const { error: srError } = await supabase.rpc("restore_sale_return", { p_return_id: id });
          if (srError) throw srError;
          {
            const { data: srRow } = await supabase
              .from("sale_returns")
              .select("organization_id, net_amount, refund_type, return_date, return_number, payment_method")
              .eq("id", id)
              .maybeSingle();
            if (srRow?.organization_id) {
              const setSr = await getAccountingEngineSettingsRow(srRow.organization_id, supabase);
              if (isAccountingEngineEnabled(setSr as { accounting_engine_enabled?: boolean } | null)) {
                try {
                  await recordSaleReturnJournalEntry(
                    id,
                    srRow.organization_id,
                    Number(srRow.net_amount) || 0,
                    srRow.refund_type || "credit_note",
                    srRow.return_date || istCalendarYmd(),
                    `Sale return ${srRow.return_number || id.slice(0, 8)}`,
                    supabase,
                    srRow.payment_method ?? null
                  );
                  await bestEffortWrite(
                    "restore:sale-returns-journal-posted",
                    () =>
                      supabase
                        .from("sale_returns")
                        .update({ journal_status: "posted", journal_error: null })
                        .eq("id", id),
                    { organizationId: srRow.organization_id, recordId: id },
                  );
                } catch (glErr) {
                  const errMsg = glErr instanceof Error ? glErr.message : String(glErr);
                  await bestEffortWrite(
                    "restore:sale-returns-journal-failed",
                    () =>
                      supabase
                        .from("sale_returns")
                        .update({ journal_status: "failed", journal_error: errMsg.slice(0, 2000) })
                        .eq("id", id),
                    { organizationId: srRow.organization_id, recordId: id },
                  );
                  console.error("Repost SaleReturn journal after restore:", glErr);
                  toast({
                    title: "Ledger warning",
                    description:
                      "Return was restored but the day book entry could not be reposted. Check Journal Vouchers or contact support.",
                    variant: "destructive",
                  });
                }
              }
            }
          }
          break;

        case "purchase_returns":
          const { error: prError } = await supabase.rpc("restore_purchase_return", { p_return_id: id });
          if (prError) throw prError;
          {
            const { data: prRow } = await supabase
              .from("purchase_returns")
              .select("organization_id, net_amount, return_date, return_number, payment_method")
              .eq("id", id)
              .maybeSingle();
            if (prRow?.organization_id) {
              const setPr = await getAccountingEngineSettingsRow(prRow.organization_id, supabase);
              if (isAccountingEngineEnabled(setPr as { accounting_engine_enabled?: boolean } | null)) {
                try {
                  await recordPurchaseReturnJournalEntry(
                    id,
                    prRow.organization_id,
                    Number(prRow.net_amount) || 0,
                    prRow.return_date || istCalendarYmd(),
                    `Purchase return ${prRow.return_number || id.slice(0, 8)}`,
                    supabase,
                    prRow.payment_method ?? null
                  );
                  await bestEffortWrite(
                    "restore:purchase-returns-journal-posted",
                    () =>
                      supabase
                        .from("purchase_returns")
                        .update({ journal_status: "posted", journal_error: null })
                        .eq("id", id),
                    { organizationId: prRow.organization_id, recordId: id },
                  );
                } catch (glErr) {
                  const errMsg = glErr instanceof Error ? glErr.message : String(glErr);
                  await bestEffortWrite(
                    "restore:purchase-returns-journal-failed",
                    () =>
                      supabase
                        .from("purchase_returns")
                        .update({ journal_status: "failed", journal_error: errMsg.slice(0, 2000) })
                        .eq("id", id),
                    { organizationId: prRow.organization_id, recordId: id },
                  );
                  console.error("Repost PurchaseReturn journal after restore:", glErr);
                  toast({
                    title: "Ledger warning",
                    description:
                      "Purchase return was restored but the day book entry could not be reposted. Check Journal Vouchers or contact support.",
                    variant: "destructive",
                  });
                }
              }
            }
          }
          break;

        case "sale_orders":
          const { error: soError } = await supabase.rpc("restore_sale_order", { p_order_id: id });
          if (soError) throw soError;
          break;

        case "quotations":
          const { error: qError } = await supabase.rpc("restore_quotation", { p_quotation_id: id });
          if (qError) throw qError;
          break;

        case "voucher_entries": {
          const { error: vError } = await supabase.rpc("restore_voucher", { p_voucher_id: id });
          if (vError) throw vError;
          try {
            await resyncBillAfterSupplierPaymentRestore(id, supabase);
          } catch (billErr) {
            console.error("Resync purchase bill after supplier payment restore:", billErr);
          }
          try {
            await repostJournalForRestoredVoucher(id, supabase);
          } catch (glErr) {
            console.error("Repost voucher journal after restore:", glErr);
            toast({
              title: "Ledger warning",
              description:
                "Voucher was restored but the day book entry could not be reposted. Check Journal Vouchers or contact support.",
              variant: "destructive",
            });
          }
          break;
        }

        default:
          const { error } = await supabase
            .from(entity)
            .update({
              deleted_at: null,
              deleted_by: null,
            })
            .eq("id", id);
          if (error) throw error;
      }

      return restoreNote || true;
    } catch (error: any) {
      console.error(`Error restoring ${entity}:`, error);
      toast({
        title: "Error",
        description: isSaleNumberActiveUniqueViolation(error)
          ? friendlySaleNumberRestoreError()
          : error.message || `Failed to restore ${entity}`,
        variant: "destructive",
      });
      return false;
    }
  };

  const hardDelete = async (
    entity: SoftDeleteEntity,
    id: string,
    options?: { suppressProductBlockedToast?: boolean },
  ) => {
    if (!user?.id) {
      toast({ title: "Error", description: "User not authenticated", variant: "destructive" });
      return false;
    }

    const orgId = currentOrganization?.id;
    if (!orgId) {
      toast({ title: "Error", description: "No organization selected", variant: "destructive" });
      return false;
    }

    try {
      const protectedEntities: SoftDeleteEntity[] = [
        "purchase_bills",
        "sales",
        "sale_returns",
        "purchase_returns",
        "products",
        "customers",
      ];
      const isAdminOrOwner = organizationRole === "admin";
      if (protectedEntities.includes(entity) && !isAdminOrOwner) {
        toast({
          title: "Permission Denied",
          description: "Only admin can permanently delete this record.",
          variant: "destructive",
        });
        return false;
      }

      // For products, check if it has transactions before allowing hard delete
      if (entity === "products") {
        const { hasTransactions, usedIn } = await checkProductHasTransactions(id);
        if (hasTransactions) {
          if (!options?.suppressProductBlockedToast) {
            toast({
              title: "Cannot Delete Product",
              description: `This product is used in ${usedIn.join(", ")} and cannot be permanently deleted.`,
              variant: "destructive",
            });
          }
          return false;
        }
      }

      // Plan Phase 2 (A3): lines and header in one database transaction. Falls back to the
      // step-by-step deletes below while the hard_delete_document SQL is not applied.
      if (isOneStepHardDeleteEntity(entity)) {
        const done = await hardDeleteDocument(supabase, entity, id);
        if (done) return true;
      }

      // For entities with child items, delete children first
      switch (entity) {
        case "purchase_bills": {
          // Stock-safe permanent delete in one DB transaction (see hard_delete_purchase_bill).
          const { data: hardDelResult, error: hardDelErr } = await (supabase as any).rpc(
            "hard_delete_purchase_bill",
            {
              p_bill_id: id,
              p_user_id: user.id,
            },
          );
          if (hardDelErr) throw hardDelErr;
          const ok =
            hardDelResult &&
            typeof hardDelResult === "object" &&
            (hardDelResult as { success?: boolean }).success === true;
          if (!ok) {
            throw new Error("Permanent delete of purchase bill failed");
          }
          return true;
        }
        case "sales": {
          const { error: commissionDelErr } = await (supabase.from("salesman_commissions" as any) as any)
            .delete()
            .eq("sale_id", id);
          if (commissionDelErr) throw commissionDelErr;
          {
            const { error: childDelErr } = await supabase.from("sale_items").delete().eq("sale_id", id);
            if (childDelErr) throw childDelErr;
          }
          break;
        }
        case "sale_returns":
          {
            const { error: childDelErr } = await supabase.from("sale_return_items").delete().eq("return_id", id);
            if (childDelErr) throw childDelErr;
          }
          break;
        case "purchase_returns":
          {
            const { error: childDelErr } = await supabase.from("purchase_return_items").delete().eq("return_id", id);
            if (childDelErr) throw childDelErr;
          }
          break;
        case "sale_orders":
          {
            const { error: childDelErr } = await supabase.from("sale_order_items").delete().eq("order_id", id);
            if (childDelErr) throw childDelErr;
          }
          break;
        case "quotations":
          {
            const { error: childDelErr } = await supabase.from("quotation_items").delete().eq("quotation_id", id);
            if (childDelErr) throw childDelErr;
          }
          break;
        case "voucher_entries":
          {
            const { error: childDelErr } = await supabase.from("voucher_items").delete().eq("voucher_id", id);
            if (childDelErr) throw childDelErr;
          }
          break;
        case "products": {
          const { error: variantError } = await supabase
            .from("product_variants")
            .delete()
            .eq("product_id", id)
            .eq("organization_id", orgId);
          if (variantError) throw variantError;
          break;
        }
      }

      // Delete the main record (scoped by org; verify a row was removed)
      const { data: deletedRows, error } = await supabase
        .from(entity)
        .delete()
        .eq("id", id)
        .eq("organization_id", orgId)
        .select("id");
      if (error) throw error;
      if (!deletedRows?.length) {
        throw new Error(
          "Delete was not applied. You may not have permission to permanently delete this record.",
        );
      }

      return true;
    } catch (error: any) {
      logError(
        {
          operation: `entity_hard_delete_${entity}`,
          additionalContext: { entity, id },
        },
        error
      );
      console.error(`Error permanently deleting ${entity}:`, error);
      toast({
        title: "Error",
        description: error.message || `Failed to permanently delete ${entity}`,
        variant: "destructive",
      });
      return false;
    }
  };

  const bulkHardDelete = async (
    entity: SoftDeleteEntity,
    ids: string[],
  ): Promise<BulkHardDeleteResult> => {
    const result: BulkHardDeleteResult = {
      successCount: 0,
      failedCount: 0,
      blockedProducts: [],
    };

    for (const id of ids) {
      if (entity === "products") {
        const { hasTransactions, usedIn } = await checkProductHasTransactions(id);
        if (hasTransactions) {
          result.blockedProducts.push({ id, usedIn });
          result.failedCount++;
          continue;
        }
      }

      const success = await hardDelete(entity, id, { suppressProductBlockedToast: true });
      if (success) {
        result.successCount++;
      } else {
        result.failedCount++;
      }
    }

    if (result.blockedProducts.length > 0 && result.successCount === 0) {
      const first = result.blockedProducts[0];
      toast({
        title: "Cannot Delete Product(s)",
        description:
          result.blockedProducts.length === 1
            ? `This product is used in ${first.usedIn.join(", ")} and cannot be permanently deleted.`
            : `${result.blockedProducts.length} product(s) have transaction history and cannot be permanently deleted.`,
        variant: "destructive",
      });
    } else if (result.failedCount > 0 && result.successCount > 0) {
      toast({
        title: "Partially Deleted",
        description: `${result.successCount} deleted, ${result.failedCount} could not be deleted.`,
        variant: "destructive",
      });
    }

    return result;
  };

  const bulkRestore = async (entity: SoftDeleteEntity, ids: string[]) => {
    let successCount = 0;
    for (const id of ids) {
      const success = await restore(entity, id);
      if (success) successCount++;
    }
    return successCount;
  };

  const checkPurchaseStockDependencies = async (billId: string): Promise<StockDependency[]> => {
    try {
      const { data, error } = await supabase.rpc("check_purchase_stock_dependencies", {
        p_bill_id: billId,
      });

      if (error) {
        console.error("Error checking stock dependencies:", error);
        return [];
      }

      return (data || []) as StockDependency[];
    } catch (error) {
      console.error("Error checking stock dependencies:", error);
      return [];
    }
  };

  return {
    softDelete,
    bulkSoftDelete,
    restore,
    hardDelete,
    bulkHardDelete,
    bulkRestore,
    checkPurchaseStockDependencies,
  };
}
