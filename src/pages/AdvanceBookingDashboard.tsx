import { cn } from "@/lib/utils";
import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { useState, useMemo, useCallback, useRef, useEffect } from "react";
import { getAccountingEngineSettingsRow } from "@/lib/data/orgSettings";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { STALE_LIVE } from "@/lib/queryStaleTimes";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { DashboardStatTile, dashboardStatGridClass } from "@/components/dashboard/DashboardStatTile";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Coins, Gift, Plus, Search, RefreshCw, Undo2, IndianRupee, TrendingUp, Wallet, ChevronLeft, ChevronRight, Pencil, Printer, Trash2 } from "lucide-react";
import { useContextMenu, useIsDesktop } from "@/hooks/useContextMenu";
import { DesktopContextMenu, ContextMenuItem } from "@/components/DesktopContextMenu";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { format, parseISO, startOfDay, startOfWeek, startOfMonth } from "date-fns";
import { toast } from "sonner";
import { AddAdvanceBookingDialog } from "@/components/AddAdvanceBookingDialog";
import { useAuth } from "@/contexts/AuthContext";
import { useOpenCustomerAccount } from "@/hooks/useOpenCustomerAccount";
import {
  AdvanceBookingReceipt,
  AdvanceReceiptPaperSelect,
  advanceReceiptPageStyle,
  initialAdvanceReceiptPaper,
  type AdvanceReceiptPaper,
} from "@/components/AdvanceBookingReceipt";
import { useReactToPrint } from "@/hooks/useGuardedReactToPrint";
import { useSettings } from "@/hooks/useSettings";
import { isGiftVoucherEnabled } from "@/utils/whatsappFeatureSwitches";
import { useSearchParams } from "react-router-dom";
import { createAdvanceRefund } from "@/utils/advanceRefundService";
import { isAccountingEngineEnabled } from "@/utils/accounting/isAccountingEngineEnabled";
import { deleteJournalEntryByReference, repostCustomerAdvanceReceiptJournal } from "@/utils/accounting/journalService";
import { useDashboardFilterPersistence } from "@/hooks/useDashboardFilterPersistence";
import { restoreDashboardFilters } from "@/lib/dashboardFilterPersistence";
import { ResetPersistedFiltersButton } from "@/components/ResetPersistedFiltersButton";
import { invalidateCustomerFinancialSnapshot } from "@/utils/customerFinancialSnapshot";

const PAGE_SIZE = 50;

type DateFilter = "all" | "today" | "week" | "month";
type StatusFilter = "all" | "active" | "partially_used" | "fully_used" | "refunded";
/** Gift vouchers are advances too (same accounting); this splits the list. */
type TypeFilter = "all" | "advance" | "gift";

export default function AdvanceBookingDashboard() {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const orgId = currentOrganization?.id;

  const isDesktop = useIsDesktop();
  const rowContextMenu = useContextMenu<any>();

  const getAdvanceContextMenuItems = (adv: any): ContextMenuItem[] => {
    const canEdit = adv.status === "active" || adv.status === "partially_used";
    const available = (adv.amount || 0) - (adv.used_amount || 0);
    // Go by the money left, not the status word: status can be stale "fully_used"
    // while amount − used still shows a balance (SHIREEN ASHRAF ADV ₹1,400 had no Refund).
    const canRefund = available > 0.009;
    return [
      {
        label: "Print Receipt",
        icon: Printer,
        onClick: () => openPrintDialog(adv),
      },
      {
        label: "Edit",
        icon: Pencil,
        onClick: () => openEdit(adv),
        hidden: !canEdit,
      },
      {
        label: `Refund ₹${available.toLocaleString("en-IN")}`,
        icon: Undo2,
        onClick: () => openRefund(adv),
        hidden: !canRefund,
      },
    ];
  };

  const handleRowContextMenu = (e: React.MouseEvent, adv: any) => {
    if (!isDesktop) return;
    rowContextMenu.openMenu(e, adv);
  };

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [currentPage, setCurrentPage] = useState(1);

  const advanceBookingFilterSnapshot = useMemo(
    () => ({
      search,
      dateFilter,
      statusFilter,
      typeFilter,
      currentPage,
    }),
    [search, dateFilter, statusFilter, typeFilter, currentPage],
  );

  const { clearPersistedFilters, filtersReady } = useDashboardFilterPersistence(
    "advance-booking-dashboard",
    orgId,
    advanceBookingFilterSnapshot,
    (saved) => {
      restoreDashboardFilters(saved, {
        strings: [
          ["search", setSearch],
          ["dateFilter", (v) => setDateFilter(v as DateFilter)],
          ["statusFilter", (v) => setStatusFilter(v as StatusFilter)],
          ["typeFilter", (v) => setTypeFilter(v as TypeFilter)],
        ],
        numbers: [["currentPage", setCurrentPage]],
      });
    },
  );

  const advanceBookingFiltersDirty =
    search !== "" ||
    dateFilter !== "all" ||
    statusFilter !== "all" ||
    typeFilter !== "all" ||
    currentPage !== 1;

  const resetAdvanceBookingFilters = () => {
    setSearch("");
    setDebouncedSearch("");
    setDateFilter("all");
    setStatusFilter("all");
    setTypeFilter("all");
    setCurrentPage(1);
    clearPersistedFilters();
  };

   const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [sellGiftVoucher, setSellGiftVoucher] = useState(false);
   const [refundDialogOpen, setRefundDialogOpen] = useState(false);
   const [editDialogOpen, setEditDialogOpen] = useState(false);
   const [selectedAdvance, setSelectedAdvance] = useState<any>(null);
   const [refundAmount, setRefundAmount] = useState("");
   const [refundMethod, setRefundMethod] = useState("cash");
   const [refundReason, setRefundReason] = useState("");
   const [editAmount, setEditAmount] = useState("");
   const [editPaymentMethod, setEditPaymentMethod] = useState("cash");
   const [editDescription, setEditDescription] = useState("");
   const [editChequeNumber, setEditChequeNumber] = useState("");
   const [editTransactionId, setEditTransactionId] = useState("");
   const openCustomerAccount = useOpenCustomerAccount();
   const [printAdvance, setPrintAdvance] = useState<any>(null);
   const [printPaperSize, setPrintPaperSize] = useState<AdvanceReceiptPaper>("A5");
   const [printDialogOpen, setPrintDialogOpen] = useState(false);
   const dashPrintRef = useRef<HTMLDivElement>(null);
   const { data: settings } = useSettings();
   const giftVouchersOn = isGiftVoucherEnabled((settings as { sale_settings?: unknown } | null)?.sale_settings);
   const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
   const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

   const dashPrintPageStyle = advanceReceiptPageStyle(printPaperSize);
   const handleDashPrint = useReactToPrint({
     contentRef: dashPrintRef,
     ...(dashPrintPageStyle ? { pageStyle: dashPrintPageStyle } : {}),
     documentTitle: `Advance-${printAdvance?.advance_number || "Receipt"}`,
     onAfterPrint: () => {
       setPrintDialogOpen(false);
       setPrintAdvance(null);
     },
   });

   const openPrintDialog = (adv: any) => {
     setPrintAdvance(adv);
     setPrintPaperSize(initialAdvanceReceiptPaper(settings));
     setPrintDialogOpen(true);
   };

   const dashCompanyDetails = {
     businessName: (settings as any)?.business_name || currentOrganization?.name || "Business",
     address: (settings as any)?.address || "",
     phone: (settings as any)?.mobile_number || "",
     email: (settings as any)?.email_id || "",
     gstNumber: (settings as any)?.gst_number || "",
   };

  // Debounced search
  const handleSearch = useCallback((value: string) => {
    setSearch(value);
    setCurrentPage(1);
    const timeout = setTimeout(() => setDebouncedSearch(value), 300);
    return () => clearTimeout(timeout);
  }, []);

  // Pre-fill search from URL query param (e.g., from Customer Ledger "Refund Advance").
  // Runs after saved filters are restored, and clears them: a saved "Today" date,
  // status or page 2 left from earlier work hid the customer's advance, so the
  // Refund button could not be found (SHIREEN ASHRAF ADV/26-27/1299, ₹1,400).
  const [searchParams] = useSearchParams();
  const urlSearchAppliedRef = useRef(false);
  useEffect(() => {
    if (!filtersReady || urlSearchAppliedRef.current) return;
    urlSearchAppliedRef.current = true;
    const urlSearch = searchParams.get('search');
    if (urlSearch) {
      setSearch(urlSearch);
      setDebouncedSearch(urlSearch);
      setDateFilter("all");
      setStatusFilter("all");
      setTypeFilter("all");
      setCurrentPage(1);
    }
  }, [filtersReady, searchParams]);

  // Date range helper
  const getDateRange = () => {
    const now = new Date();
    switch (dateFilter) {
      case "today": return startOfDay(now).toISOString();
      case "week": return startOfWeek(now, { weekStartsOn: 1 }).toISOString();
      case "month": return startOfMonth(now).toISOString();
      default: return null;
    }
  };

  // Customer IDs matching the search box (name / phone)
  const findSearchCustomerIds = async (): Promise<string[] | null> => {
    if (!debouncedSearch) return null;
    const term = `%${debouncedSearch}%`;
    const { data: matchedCustomers } = await supabase
      .from("customers")
      .select("id")
      .eq("organization_id", orgId!)
      .or(`customer_name.ilike.${pgFilterValue(term)},phone.ilike.${pgFilterValue(term)}`)
      .limit(200);
    return matchedCustomers?.map(c => c.id) || [];
  };

  // Same filters for the list, the summary cards and the grand total row
  const applyAdvanceFilters = <Q extends { or: any; ilike: any; gte: any; eq: any }>(
    query: Q,
    customerIds: string[] | null,
  ): Q => {
    let q: any = query;
    if (debouncedSearch) {
      const term = `%${debouncedSearch}%`;
      if (customerIds && customerIds.length > 0) {
        q = q.or(`advance_number.ilike.${pgFilterValue(term)},customer_id.in.(${customerIds.join(",")})`);
      } else if (/^gv/i.test(debouncedSearch.trim())) {
        q = q.or(`advance_number.ilike.${pgFilterValue(term)},voucher_code.ilike.${pgFilterValue(term)}`);
      } else {
        q = q.ilike("advance_number", term);
      }
    }
    const dateFrom = getDateRange();
    if (dateFrom) q = q.gte("advance_date", dateFrom);
    if (statusFilter !== "all") q = q.eq("status", statusFilter);
    if (typeFilter === "gift") q = q.eq("is_gift_voucher", true);
    if (typeFilter === "advance") q = q.or("is_gift_voucher.is.null,is_gift_voucher.eq.false");
    return q as Q;
  };

  // Summary cards + grand total row: follow the active search / date / status / type
  // filters and read every page (no 1000-row cap).
  const { data: summary } = useQuery({
    queryKey: ["advance-summary", orgId, debouncedSearch, dateFilter, statusFilter, typeFilter],
    queryFn: async () => {
      const customerIds = await findSearchCustomerIds();
      let total = 0;
      let totalAmount = 0;
      let usedAmount = 0;
      let giftCount = 0;
      let giftAvailable = 0;
      const PAGE = 1000;
      let offset = 0;
      while (true) {
        const { data: pageRows, error } = await applyAdvanceFilters(
          supabase
            .from("customer_advances")
            .select("id, amount, used_amount, is_gift_voucher")
            .eq("organization_id", orgId!),
          customerIds,
        )
          .order("id", { ascending: true })
          .range(offset, offset + PAGE - 1);
        if (error) throw error;
        const rows = (pageRows || []) as Array<{ amount: number | null; used_amount: number | null; is_gift_voucher?: boolean | null }>;
        if (!rows.length) break;
        for (const row of rows) {
          const amt = Number(row.amount || 0);
          const used = Number(row.used_amount || 0);
          total += 1;
          totalAmount += amt;
          usedAmount += used;
          if (row.is_gift_voucher) {
            giftCount += 1;
            giftAvailable += amt - used;
          }
        }
        if (rows.length < PAGE) break;
        offset += PAGE;
      }
      return { total, totalAmount, usedAmount, available: totalAmount - usedAmount, giftCount, giftAvailable };
    },
    enabled: !!orgId,
    staleTime: STALE_LIVE,
  });

  // Paginated advances query
  const { data: advancesData, isLoading } = useQuery({
    queryKey: ["advance-dashboard", orgId, debouncedSearch, dateFilter, statusFilter, typeFilter, currentPage],
    queryFn: async () => {
      const customerIds = await findSearchCustomerIds();

      const query = applyAdvanceFilters(
        supabase
          .from("customer_advances")
          .select("*, customers(customer_name, phone)", { count: "exact" })
          .eq("organization_id", orgId!),
        customerIds,
      ).order("created_at", { ascending: false });

      const offset = (currentPage - 1) * PAGE_SIZE;
      const { data, error, count } = await query.range(offset, offset + PAGE_SIZE - 1);
      if (error) throw error;
      return { data: data || [], count: count || 0 };
    },
    enabled: !!orgId,
    staleTime: STALE_LIVE,
  });

  const advances = advancesData?.data || [];
  const totalCount = advancesData?.count || 0;
  const totalPages = Math.ceil(totalCount / PAGE_SIZE);

  const grandTotalAmount = summary?.totalAmount ?? advances.reduce((s, a) => s + (a.amount || 0), 0);
  const grandTotalUsed = summary?.usedAmount ?? advances.reduce((s, a) => s + (a.used_amount || 0), 0);
  const grandTotalAvailable = summary?.available ?? grandTotalAmount - grandTotalUsed;

  // Refund mutation
  const refundMutation = useMutation({
    mutationFn: async ({ advanceId, amount, method, reason }: { advanceId: string; amount: number; method: string; reason: string }) => {
      const result = await createAdvanceRefund({
        organizationId: orgId!,
        advanceId,
        amount,
        method,
        reason: reason || null,
        createdBy: user?.id || null,
        client: supabase,
      });
      return result;
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["advance-dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["advance-summary"] });
      queryClient.invalidateQueries({ queryKey: ["customer-advances"] });
      queryClient.invalidateQueries({ queryKey: ["customer-balance"] });
      queryClient.invalidateQueries({ queryKey: ["customer-ledger-adv-refunds"] });
      queryClient.invalidateQueries({ queryKey: ["voucher-entries"] });
      queryClient.invalidateQueries({ queryKey: ["journal-vouchers"] });
      invalidateCustomerFinancialSnapshot(queryClient, orgId, selectedAdvance?.customer_id);
      toast.success(`Refund ${result.refundNumber} recorded successfully`);
      setRefundDialogOpen(false);
      setSelectedAdvance(null);
      setRefundAmount("");
      setRefundMethod("cash");
      setRefundReason("");
    },
    onError: (err: Error) => toast.error(`Refund failed: ${err.message}`),
  });

   const openRefund = (advance: any) => {
     setSelectedAdvance(advance);
     setRefundDialogOpen(true);
   };

   const openEdit = (advance: any) => {
     setSelectedAdvance(advance);
     setEditAmount(String(advance.amount || ""));
     setEditPaymentMethod(advance.payment_method || "cash");
     setEditDescription(advance.description || "");
     setEditChequeNumber(advance.cheque_number || "");
     setEditTransactionId(advance.transaction_id || "");
     setEditDialogOpen(true);
   };

   // Edit mutation
   const editMutation = useMutation({
     mutationFn: async ({ advanceId, amount, paymentMethod, description, chequeNumber, transactionId }: {
       advanceId: string; amount: number; paymentMethod: string; description: string; chequeNumber: string; transactionId: string;
     }) => {
       const updateData: any = {
         amount,
         payment_method: paymentMethod,
         description: description || null,
         cheque_number: paymentMethod === "cheque" ? (chequeNumber || null) : null,
         transaction_id: (paymentMethod === "upi" || paymentMethod === "bank_transfer") ? (transactionId || null) : null,
       };
       const { error } = await supabase
         .from("customer_advances")
         .update(updateData)
         .eq("id", advanceId);
       if (error) throw error;
       // The receipt journal still holds the old amount / mode until it is re-posted.
       try {
         await repostCustomerAdvanceReceiptJournal(advanceId, orgId!, supabase);
       } catch (glErr) {
         console.error("Advance edit: ledger re-post failed", glErr);
         toast.warning(
           `Advance saved, but the ledger was not updated: ${glErr instanceof Error ? glErr.message : "unknown error"}`,
         );
       }
     },
     onSuccess: () => {
       queryClient.invalidateQueries({ queryKey: ["advance-dashboard"] });
       queryClient.invalidateQueries({ queryKey: ["advance-summary"] });
       queryClient.invalidateQueries({ queryKey: ["customer-advances"] });
       queryClient.invalidateQueries({ queryKey: ["customer-balance"] });
       invalidateCustomerFinancialSnapshot(queryClient, orgId, selectedAdvance?.customer_id);
       toast.success("Advance updated successfully");
       setEditDialogOpen(false);
       setSelectedAdvance(null);
     },
     onError: (err: Error) => toast.error(`Update failed: ${err.message}`),
   });

   const handleEditSubmit = () => {
     if (!selectedAdvance || !editAmount || parseFloat(editAmount) <= 0) {
       toast.error("Enter a valid amount");
       return;
     }
     const newAmount = parseFloat(editAmount);
     if (newAmount < (selectedAdvance.used_amount || 0)) {
       toast.error("Amount cannot be less than already used amount (₹" + fmt(selectedAdvance.used_amount || 0) + ")");
       return;
     }
     editMutation.mutate({
       advanceId: selectedAdvance.id,
       amount: newAmount,
       paymentMethod: editPaymentMethod,
       description: editDescription,
       chequeNumber: editChequeNumber,
       transactionId: editTransactionId,
     });
   };

   const handleRefundSubmit = () => {
     if (!selectedAdvance || !refundAmount || parseFloat(refundAmount) <= 0) {
       toast.error("Enter a valid refund amount");
       return;
     }
     refundMutation.mutate({
       advanceId: selectedAdvance.id,
       amount: parseFloat(refundAmount),
       method: refundMethod,
       reason: refundReason,
     });
   };

  const availableForRefund = selectedAdvance ? (selectedAdvance.amount - selectedAdvance.used_amount) : 0;

  // Selection helpers
  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === advances.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(advances.map((a: any) => a.id)));
    }
  };

  // Delete mutation
  const deleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      // Safety check: don't allow deleting advances that have been adjusted against invoices
      const { data: rows, error: fetchErr } = await supabase
        .from("customer_advances")
        .select("id, advance_number, used_amount")
        .in("id", ids);
      if (fetchErr) throw fetchErr;
      const used = (rows || []).filter((r: any) => Number(r.used_amount) > 0);
      if (used.length > 0) {
        const nums = used.map((r: any) => r.advance_number).join(", ");
        throw new Error(
          `Cannot delete used advance(s): ${nums}. Already adjusted against invoices — reverse the adjustment first.`
        );
      }

      const acctDel = await getAccountingEngineSettingsRow(orgId!, supabase);
      if (
        isAccountingEngineEnabled(acctDel as { accounting_engine_enabled?: boolean } | null)
      ) {
        for (const id of ids) {
          await deleteJournalEntryByReference(orgId!, "CustomerAdvanceReceipt", id, supabase);
        }
      }

      const { data: deleted, error } = await supabase
        .from("customer_advances")
        .delete()
        .in("id", ids)
        .select("id");
      if (error) throw error;
      if (!deleted || deleted.length === 0) {
        throw new Error("No records were deleted. You may not have permission.");
      }
      if (deleted.length !== ids.length) {
        throw new Error(`Only ${deleted.length} of ${ids.length} advances were deleted.`);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["advance-dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["advance-summary"] });
      queryClient.invalidateQueries({ queryKey: ["customer-advances"] });
      queryClient.invalidateQueries({ queryKey: ["customer-balance"] });
      queryClient.invalidateQueries({ queryKey: ["journal-vouchers"] });
      invalidateCustomerFinancialSnapshot(queryClient, orgId);
      toast.success(`${selectedIds.size} advance(s) deleted`);
      setSelectedIds(new Set());
      setDeleteDialogOpen(false);
    },
    onError: (err: Error) => toast.error(`Delete failed: ${err.message}`),
  });

  const getStatusBadge = (status: string | null) => {
    switch (status) {
      case "active": return <Badge className="bg-green-600 text-white">Active</Badge>;
      case "partially_used": return <Badge className="bg-yellow-600 text-white">Partial</Badge>;
      case "fully_used": return <Badge className="bg-muted text-muted-foreground">Used</Badge>;
      case "refunded": return <Badge className="bg-red-600 text-white">Refunded</Badge>;
      default: return <Badge variant="outline">{status}</Badge>;
    }
  };

  const fmt = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

  return (
    <div className="erp-grid-dashboard erp-scroll-workspace bg-slate-100 pl-[18px] pr-[8px] py-[6px] pb-24 lg:pb-[6px] space-y-[6px]">
      {/* Header */}
      <div className="erp-dashboard-readable flex flex-wrap items-center gap-2">
        <div className="mr-auto flex min-w-0 items-baseline gap-2.5">
          <h1 className="text-[20px] font-bold leading-7 tracking-tight text-slate-900">Advance Booking</h1>
          <p className="hidden truncate text-[14px] text-slate-600 md:block">{totalCount.toLocaleString("en-IN")} records · customer advances and gift vouchers</p>
        </div>
         <Button
          onClick={() => {
            setSellGiftVoucher(false);
            setAddDialogOpen(true);
          }}
          className="h-9 px-4 bg-purple-600 hover:bg-purple-700 text-white text-sm font-semibold gap-1.5"
        >
          <Plus className="h-4 w-4" /> New Advance
        </Button>
        {giftVouchersOn && (
          <Button
            onClick={() => {
              setSellGiftVoucher(true);
              setAddDialogOpen(true);
            }}
            className="h-9 px-4 bg-pink-600 hover:bg-pink-700 text-white text-sm font-semibold gap-1.5"
          >
            <Gift className="h-4 w-4" /> Gift Voucher
          </Button>
        )}
        {selectedIds.size > 0 && (
          <Button
            variant="destructive"
            size="sm"
            className="h-9 gap-1.5"
            onClick={() => setDeleteDialogOpen(true)}
          >
            <Trash2 className="h-4 w-4" /> Delete ({selectedIds.size})
          </Button>
        )}
      </div>

      {/* Summary tiles */}
      <div className={cn("erp-dashboard-readable", dashboardStatGridClass(4))}>
        <DashboardStatTile
          label="Total Advances"
          value={summary?.total || 0}
          sub={summary?.giftCount ? `incl. ${summary.giftCount} gift voucher${summary.giftCount > 1 ? "s" : ""} · ₹${fmt(summary.giftAvailable)} unused` : undefined}
          icon={Coins}
          tone="blue"
        />
        <DashboardStatTile label="Total Amount" value={`₹${fmt(summary?.totalAmount || 0)}`} icon={IndianRupee} tone="green" />
        <DashboardStatTile label="Used Amount" value={`₹${fmt(summary?.usedAmount || 0)}`} icon={TrendingUp} tone="orange" />
        <DashboardStatTile label="Available Balance" value={`₹${fmt(summary?.available || 0)}`} icon={Wallet} tone="purple" />
      </div>

      <Card className="erp-dashboard-readable rounded-lg border border-slate-300 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.06)] overflow-hidden p-0">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 px-[8px] py-[6px] border-b border-slate-200 bg-white">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search advance no, customer, phone..."
            className="pl-8 h-9 text-[14px] border-slate-300 bg-white no-uppercase"
            value={search}
            onChange={(e) => handleSearch(e.target.value)}
          />
        </div>
        <Select value={dateFilter} onValueChange={(v) => { setDateFilter(v as DateFilter); setCurrentPage(1); }}>
          <SelectTrigger className="h-9 w-[130px] text-[14px] border-slate-300 bg-white"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Time</SelectItem>
            <SelectItem value="today">Today</SelectItem>
            <SelectItem value="week">This Week</SelectItem>
            <SelectItem value="month">This Month</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v as StatusFilter); setCurrentPage(1); }}>
          <SelectTrigger className="h-9 w-[140px] text-[14px] border-slate-300 bg-white"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="partially_used">Partially Used</SelectItem>
            <SelectItem value="fully_used">Fully Used</SelectItem>
            <SelectItem value="refunded">Refunded</SelectItem>
          </SelectContent>
        </Select>
        <Select value={typeFilter} onValueChange={(v) => { setTypeFilter(v as TypeFilter); setCurrentPage(1); }}>
          <SelectTrigger className="h-9 w-[150px] text-[14px] border-slate-300 bg-white"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Advances + Gifts</SelectItem>
            <SelectItem value="advance">Advances only</SelectItem>
            <SelectItem value="gift">Gift vouchers only</SelectItem>
          </SelectContent>
        </Select>
        <ResetPersistedFiltersButton
          visible={advanceBookingFiltersDirty}
          onReset={resetAdvanceBookingFilters}
        />
        <Button variant="outline" size="icon" className="h-9 w-9 border-slate-300" title="Refresh" onClick={() => {
          queryClient.invalidateQueries({ queryKey: ["advance-dashboard"] });
          queryClient.invalidateQueries({ queryKey: ["advance-summary"] });
        }}>
          <RefreshCw className="h-4 w-4" />
        </Button>
      </div>

      {/* Table */}
      <div className="overflow-auto">
        <Table className="erp-desktop-table w-full">
           <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-10">
                <Checkbox
                  checked={advances.length > 0 && selectedIds.size === advances.length}
                  onCheckedChange={toggleSelectAll}
                />
              </TableHead>
              <TableHead>Advance No</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>Date</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="text-right">Used</TableHead>
              <TableHead className="text-right">Available</TableHead>
              <TableHead>Payment</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow><TableCell colSpan={11} className="text-center py-8 text-muted-foreground">Loading...</TableCell></TableRow>
            ) : advances.length === 0 ? (
              <TableRow><TableCell colSpan={11} className="text-center py-8 text-muted-foreground">No advance bookings found</TableCell></TableRow>
            ) : (
              advances.map((adv: any) => {
                const available = (adv.amount || 0) - (adv.used_amount || 0);
                const canEdit = adv.status === "active" || adv.status === "partially_used";
                // Money left decides Refund, not the status word (status can be stale).
                const canRefund = available > 0.009;
                return (
                  <TableRow
                    key={adv.id}
                    className={selectedIds.has(adv.id) ? "bg-muted/50" : ""}
                    onContextMenu={(e) => handleRowContextMenu(e, adv)}
                  >
                    <TableCell>
                      <Checkbox
                        checked={selectedIds.has(adv.id)}
                        onCheckedChange={() => toggleSelect(adv.id)}
                      />
                    </TableCell>
                    <TableCell className="font-medium text-sm">
                      {adv.advance_number}
                      {adv.is_gift_voucher && (
                        <span className="mt-0.5 flex w-fit items-center gap-1 rounded bg-pink-100 px-1.5 py-0.5 text-[10px] font-semibold text-pink-700">
                          <Gift className="h-3 w-3" /> Gift {adv.voucher_code}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">
                      <button
                        className="text-primary hover:underline cursor-pointer bg-transparent border-none p-0 font-inherit text-left"
                        onClick={(e) => {
                          e.stopPropagation();
                          openCustomerAccount(adv.customer_id, adv.customers?.customer_name || "-");
                        }}
                      >
                        {adv.customers?.customer_name || "-"}
                      </button>
                    </TableCell>
                    <TableCell className="text-sm">{adv.customers?.phone || "-"}</TableCell>
                    <TableCell className="text-sm">{adv.advance_date ? format(new Date(adv.advance_date), "dd/MM/yy") : "-"}</TableCell>
                    <TableCell className="text-right text-sm font-medium">₹{fmt(adv.amount || 0)}</TableCell>
                    <TableCell className="text-right text-sm text-muted-foreground">₹{fmt(adv.used_amount || 0)}</TableCell>
                    <TableCell className="text-right text-sm font-semibold text-green-600">₹{fmt(available)}</TableCell>
                    <TableCell className="text-sm capitalize">{adv.payment_method?.replace("_", " ") || "-"}</TableCell>
                    <TableCell>{getStatusBadge(adv.status)}</TableCell>
                     <TableCell>
                       <div className="flex items-center gap-1.5">
                         <Button
                           variant="ghost"
                           size="icon"
                           onClick={() => openPrintDialog(adv)}
                           title="Print Receipt"
                           className="h-7 w-7 text-muted-foreground hover:text-foreground"
                         >
                           <Printer className="h-3.5 w-3.5" />
                         </Button>
                         {canEdit && (
                             <Button
                               variant="outline"
                               size="sm"
                               onClick={() => openEdit(adv)}
                               className="h-7 px-2 text-xs text-blue-600 border-blue-200 hover:bg-blue-50"
                             >
                               <Pencil className="h-3 w-3 mr-1" /> Edit
                             </Button>
                         )}
                         {canRefund && (
                             <Button
                               variant="outline"
                               size="sm"
                               onClick={() => openRefund(adv)}
                               className="h-7 px-2 text-xs text-red-600 border-red-200 hover:bg-red-50"
                             >
                               <Undo2 className="h-3 w-3 mr-1" /> Refund ₹{((adv.amount || 0) - (adv.used_amount || 0)).toLocaleString('en-IN')}
                             </Button>
                         )}
                       </div>
                     </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
          {advances.length > 0 && (
            <TableFooter className="border-t-2 border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 [&>tr]:border-0 [&>tr]:hover:bg-transparent">
              <TableRow>
                <TableCell colSpan={5} className="font-bold text-primary py-2.5">
                  GRAND TOTAL
                </TableCell>
                <TableCell className="text-right font-bold tabular-nums py-2.5">
                  ₹{fmt(grandTotalAmount)}
                </TableCell>
                <TableCell className="text-right font-bold tabular-nums text-muted-foreground py-2.5">
                  ₹{fmt(grandTotalUsed)}
                </TableCell>
                <TableCell className="text-right font-bold tabular-nums text-green-600 py-2.5">
                  ₹{fmt(grandTotalAvailable)}
                </TableCell>
                <TableCell colSpan={3} />
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-slate-200 px-3 py-1.5">
          <p className="text-xs text-muted-foreground">
            Page {currentPage} of {totalPages} ({totalCount} total)
          </p>
          <div className="flex gap-1">
            <Button variant="outline" size="xs" disabled={currentPage <= 1} onClick={() => setCurrentPage(p => p - 1)}>
              <ChevronLeft className="h-3 w-3" /> Prev
            </Button>
            <Button variant="outline" size="xs" disabled={currentPage >= totalPages} onClick={() => setCurrentPage(p => p + 1)}>
              Next <ChevronRight className="h-3 w-3" />
            </Button>
          </div>
        </div>
      )}
      </Card>

      {/* Add Advance Dialog */}
      {orgId && (
        <AddAdvanceBookingDialog
          open={addDialogOpen}
          onOpenChange={(open) => {
            setAddDialogOpen(open);
            if (!open) {
              queryClient.invalidateQueries({ queryKey: ["advance-dashboard"] });
              queryClient.invalidateQueries({ queryKey: ["advance-summary"] });
            }
          }}
          organizationId={orgId}
          giftVoucher={sellGiftVoucher}
        />
      )}

      {/* Refund Dialog */}
      <Dialog open={refundDialogOpen} onOpenChange={setRefundDialogOpen}>
        <DialogContent className="sm:max-w-[450px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Undo2 className="h-5 w-5 text-red-500" />
              Refund Advance
            </DialogTitle>
            <DialogDescription>Process a refund for this advance booking.</DialogDescription>
          </DialogHeader>

          {selectedAdvance && (
            <div className="space-y-4 py-2">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div><span className="text-muted-foreground">Advance No:</span> <span className="font-medium">{selectedAdvance.advance_number}</span></div>
                <div><span className="text-muted-foreground">Customer:</span> <span className="font-medium">{selectedAdvance.customers?.customer_name}</span></div>
                <div><span className="text-muted-foreground">Amount:</span> <span className="font-medium">₹{fmt(selectedAdvance.amount)}</span></div>
                <div><span className="text-muted-foreground">Used:</span> <span className="font-medium">₹{fmt(selectedAdvance.used_amount)}</span></div>
              </div>

              <div className="bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 rounded-md p-3 text-center">
                <p className="text-xs text-muted-foreground">Refundable Balance</p>
                <p className="text-2xl font-bold text-green-600">₹{fmt(availableForRefund)}</p>
              </div>

              <div className="space-y-2">
                <Label>Refund Amount *</Label>
                <Input
                  type="number"
                  placeholder={`Max ₹${fmt(availableForRefund)}`}
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                  max={availableForRefund}
                />
              </div>

              <div className="space-y-2">
                <Label>Refund Method</Label>
                <Select value={refundMethod} onValueChange={setRefundMethod}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="upi">UPI</SelectItem>
                    <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                    <SelectItem value="cheque">Cheque</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Reason (Optional)</Label>
                <Textarea
                  placeholder="Reason for refund..."
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  rows={2}
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setRefundDialogOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={handleRefundSubmit} disabled={refundMutation.isPending}>
              {refundMutation.isPending ? "Processing..." : "Process Refund"}
            </Button>
          </DialogFooter>
        </DialogContent>
       </Dialog>

       {/* Edit Dialog */}
       <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
         <DialogContent className="sm:max-w-[450px]">
           <DialogHeader>
             <DialogTitle className="flex items-center gap-2">
               <Pencil className="h-5 w-5 text-blue-500" />
               Edit Advance
             </DialogTitle>
             <DialogDescription>Update advance booking details.</DialogDescription>
           </DialogHeader>

           {selectedAdvance && (
             <div className="space-y-4 py-2">
               <div className="grid grid-cols-2 gap-3 text-sm">
                 <div><span className="text-muted-foreground">Advance No:</span> <span className="font-medium">{selectedAdvance.advance_number}</span></div>
                 <div><span className="text-muted-foreground">Customer:</span> <span className="font-medium">{selectedAdvance.customers?.customer_name}</span></div>
                 {(selectedAdvance.used_amount || 0) > 0 && (
                   <div className="col-span-2"><span className="text-muted-foreground">Used Amount:</span> <span className="font-medium text-orange-600">₹{fmt(selectedAdvance.used_amount || 0)}</span></div>
                 )}
               </div>

               <div className="space-y-2">
                 <Label>Amount *</Label>
                 <Input
                   type="number"
                   placeholder="Enter amount"
                   value={editAmount}
                   onChange={(e) => setEditAmount(e.target.value)}
                   min={selectedAdvance.used_amount || 0}
                 />
                 {(selectedAdvance.used_amount || 0) > 0 && (
                   <p className="text-xs text-muted-foreground">Minimum: ₹{fmt(selectedAdvance.used_amount || 0)} (already used)</p>
                 )}
               </div>

               <div className="space-y-2">
                 <Label>Payment Method</Label>
                 <Select value={editPaymentMethod} onValueChange={setEditPaymentMethod}>
                   <SelectTrigger><SelectValue /></SelectTrigger>
                   <SelectContent>
                     <SelectItem value="cash">Cash</SelectItem>
                     <SelectItem value="card">Card</SelectItem>
                     <SelectItem value="upi">UPI</SelectItem>
                     <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                     <SelectItem value="cheque">Cheque</SelectItem>
                   </SelectContent>
                 </Select>
               </div>

               {editPaymentMethod === "cheque" && (
                 <div className="space-y-2">
                   <Label>Cheque Number</Label>
                   <Input
                     placeholder="Enter cheque number"
                     value={editChequeNumber}
                     onChange={(e) => setEditChequeNumber(e.target.value)}
                   />
                 </div>
               )}

               {(editPaymentMethod === "upi" || editPaymentMethod === "bank_transfer") && (
                 <div className="space-y-2">
                   <Label>Transaction ID</Label>
                   <Input
                     placeholder="Enter transaction ID"
                     value={editTransactionId}
                     onChange={(e) => setEditTransactionId(e.target.value)}
                   />
                 </div>
               )}

               <div className="space-y-2">
                 <Label>Description (Optional)</Label>
                 <Textarea
                   placeholder="Description..."
                   value={editDescription}
                   onChange={(e) => setEditDescription(e.target.value)}
                   rows={2}
                 />
               </div>
             </div>
           )}

           <DialogFooter>
             <Button variant="outline" onClick={() => setEditDialogOpen(false)}>Cancel</Button>
             <Button onClick={handleEditSubmit} disabled={editMutation.isPending}>
               {editMutation.isPending ? "Saving..." : "Save Changes"}
             </Button>
           </DialogFooter>
         </DialogContent>
       </Dialog>

       {/* Print Dialog */}
       <Dialog open={printDialogOpen} onOpenChange={setPrintDialogOpen}>
         <DialogContent className="sm:max-w-[400px]">
           <DialogHeader>
             <DialogTitle className="flex items-center gap-2">
               <Printer className="h-5 w-5 text-primary" />
               Print Advance Receipt
             </DialogTitle>
             <DialogDescription>
               Print receipt for advance <strong>{printAdvance?.advance_number}</strong>
             </DialogDescription>
           </DialogHeader>
           {printAdvance && (
             <div className="space-y-4 py-2">
               <div className="grid grid-cols-2 gap-2 text-sm">
                 <div><span className="text-muted-foreground">Customer:</span> <span className="font-medium">{printAdvance.customers?.customer_name}</span></div>
                 <div><span className="text-muted-foreground">Amount:</span> <span className="font-medium">₹{fmt(printAdvance.amount)}</span></div>
               </div>
               <div className="space-y-2">
                 <Label>Paper Size</Label>
                 <AdvanceReceiptPaperSelect value={printPaperSize} onChange={setPrintPaperSize} />
               </div>
             </div>
           )}
           <DialogFooter>
             <Button variant="outline" onClick={() => setPrintDialogOpen(false)}>Cancel</Button>
             <Button onClick={() => handleDashPrint()}>
               <Printer className="h-4 w-4 mr-1" /> Print
             </Button>
           </DialogFooter>
         </DialogContent>
       </Dialog>

       {/* Hidden print receipt */}
       {printAdvance && (
         <AdvanceBookingReceipt
           ref={dashPrintRef}
           data={{
             advanceNumber: printAdvance.advance_number,
             advanceDate: printAdvance.advance_date,
             customerName: printAdvance.customers?.customer_name || "",
             customerPhone: printAdvance.customers?.phone || undefined,
             amount: printAdvance.amount || 0,
             paymentMethod: printAdvance.payment_method || "cash",
             chequeNumber: printAdvance.cheque_number || undefined,
             transactionId: printAdvance.transaction_id || undefined,
             description: printAdvance.is_gift_voucher ? undefined : printAdvance.description || undefined,
             giftVoucher:
               printAdvance.is_gift_voucher && printAdvance.voucher_code
                 ? {
                     code: printAdvance.voucher_code,
                     validTill: printAdvance.voucher_expires_on
                       ? format(parseISO(printAdvance.voucher_expires_on), "dd MMM yyyy")
                       : undefined,
                     from: printAdvance.voucher_from || undefined,
                   }
                 : undefined,
           }}
           company={dashCompanyDetails}
           paperSize={printPaperSize}
         />
       )}

       {/* Delete Confirmation Dialog */}
       <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
         <AlertDialogContent>
           <AlertDialogHeader>
             <AlertDialogTitle>Delete {selectedIds.size} Advance Booking(s)?</AlertDialogTitle>
             <AlertDialogDescription>
               This action cannot be undone. The selected advance records will be permanently deleted.
             </AlertDialogDescription>
           </AlertDialogHeader>
           <AlertDialogFooter>
             <AlertDialogCancel>Cancel</AlertDialogCancel>
             <AlertDialogAction
               className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
               onClick={() => deleteMutation.mutate(Array.from(selectedIds))}
               disabled={deleteMutation.isPending}
             >
               {deleteMutation.isPending ? "Deleting..." : "Delete"}
             </AlertDialogAction>
           </AlertDialogFooter>
         </AlertDialogContent>
       </AlertDialog>

       {isDesktop && (
         <DesktopContextMenu
           isOpen={rowContextMenu.isOpen}
           position={rowContextMenu.position}
           items={rowContextMenu.contextData ? getAdvanceContextMenuItems(rowContextMenu.contextData) : []}
           onClose={rowContextMenu.closeMenu}
         />
       )}
      </div>
   );
}
