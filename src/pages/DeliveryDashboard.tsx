import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { STALE_LIVE } from "@/lib/queryStaleTimes";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { useOrganization } from "@/contexts/OrganizationContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Package, Clock, CheckCircle2, TrendingUp, Search, Calendar as CalendarIcon, MessageCircle, Download, User } from "lucide-react";
import { useContextMenu, useIsDesktop } from "@/hooks/useContextMenu";
import { DesktopContextMenu, ContextMenuItem } from "@/components/DesktopContextMenu";
import { AnimatedChart } from "@/components/dashboard/AnimatedChart";
import { format, startOfDay, endOfDay } from "date-fns";
import {
  DELIVERY_LIST_COLUMNS,
  DELIVERY_LIST_ROW_CAP,
  deliveryStatusPie,
  filterDeliveryRowsByText,
  deliverySummaryFromRpc,
  deliveryTrendChart,
  summarizeDeliveryRows,
  type DeliveryRow,
  type DeliverySummary,
} from "@/lib/deliveryDashboardSummary";
import { useState, useMemo, useCallback, useEffect } from "react";
import { useDashboardFilterPersistence } from "@/hooks/useDashboardFilterPersistence";
import { restoreDashboardFilters } from "@/lib/dashboardFilterPersistence";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type * as XLSXType from "xlsx";
/** Lazily loaded on export — keeps the xlsx bundle off this page's initial chunk. */
let xlsxModulePromise: Promise<typeof XLSXType> | null = null;
const loadXlsx = (): Promise<typeof XLSXType> => (xlsxModulePromise ??= import("xlsx"));

import { useWhatsAppTemplates } from "@/hooks/useWhatsAppTemplates";
import { useOpenCustomerAccount } from "@/hooks/useOpenCustomerAccount";

const DeliveryDashboard = () => {
  const { currentOrganization } = useOrganization();
  const queryClient = useQueryClient();
  const { formatMessage } = useWhatsAppTemplates();

  const isDesktop = useIsDesktop();
  const rowContextMenu = useContextMenu<any>();

  const getDeliveryContextMenuItems = (invoice: any): ContextMenuItem[] => [
    {
      label: "Update Delivery Status",
      icon: Package,
      onClick: () => openStatusDialog(invoice),
    },
    {
      label: "Open Customer",
      icon: User,
      onClick: () => {
        if (invoice.customer_id) {
          openCustomerAccount(invoice.customer_id, invoice.customer_name);
        }
      },
      disabled: !invoice.customer_id,
    },
  ];

  const handleRowContextMenu = (e: React.MouseEvent, invoice: any) => {
    if (!isDesktop) return;
    rowContextMenu.openMenu(e, invoice);
  };

  const [selectedStatus, setSelectedStatus] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  // One search per typing pause (the list is filtered in the browser unless it is cut at 1,000 bills).
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);
  const [dateFrom, setDateFrom] = useState<Date | undefined>();
  const [dateTo, setDateTo] = useState<Date | undefined>();
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<string>("all");

  const deliveryFilterSnapshot = useMemo(
    () => ({
      selectedStatus,
      searchQuery,
      dateFrom,
      dateTo,
      paymentStatusFilter,
    }),
    [selectedStatus, searchQuery, dateFrom, dateTo, paymentStatusFilter],
  );

  useDashboardFilterPersistence(
    "delivery-dashboard",
    currentOrganization?.id,
    deliveryFilterSnapshot,
    (saved) => {
      restoreDashboardFilters(saved, {
        strings: [
          ["searchQuery", setSearchQuery],
          ["paymentStatusFilter", setPaymentStatusFilter],
        ],
        nullableStrings: [["selectedStatus", setSelectedStatus]],
        optionalDates: [
          ["dateFrom", setDateFrom],
          ["dateTo", setDateTo],
        ],
      });
    },
  );

  const [showStatusDialog, setShowStatusDialog] = useState(false);
  const [selectedInvoiceForStatus, setSelectedInvoiceForStatus] = useState<any>(null);
  const [newDeliveryStatus, setNewDeliveryStatus] = useState<string>("");
  const [statusDate, setStatusDate] = useState<Date>(new Date());
  const [statusNarration, setStatusNarration] = useState("");
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<Set<string>>(new Set());
  const [isExporting, setIsExporting] = useState(false);
  const openCustomerAccount = useOpenCustomerAccount();
  // Tiles, status pie and 7-day trend: one database request (get_delivery_dashboard_summary).
  // These used to read every bill the shop ever made, twice, plus 7 trend requests; past
  // 1,000 bills the server cut the rows off and the numbers were wrong. Deleted, cancelled
  // and held bills are not counted.
  const { data: summary } = useQuery({
    queryKey: ["delivery-summary", currentOrganization?.id],
    queryFn: async (): Promise<DeliverySummary | null> => {
      if (!currentOrganization?.id) return null;
      const { data, error } = await supabase.rpc("get_delivery_dashboard_summary" as never, {
        p_org_id: currentOrganization.id,
        p_days: 7,
      } as never);
      if (!error) return deliverySummaryFromRpc(data);
      if (error.code !== "PGRST202" && error.code !== "42883") throw error;

      // Database update not applied yet: same sums in the browser, paged past the 1,000-row cap.
      const rows: DeliveryRow[] = [];
      const PAGE = 1000;
      for (let from = 0; from < 100_000; from += PAGE) {
        const { data: page, error: pageError } = await supabase
          .from("sales")
          .select("delivery_status, net_amount, sale_date")
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null)
          .eq("is_cancelled", false)
          .neq("payment_status", "hold")
          .order("id")
          .range(from, from + PAGE - 1);
        if (pageError) throw pageError;
        rows.push(...((page || []) as DeliveryRow[]));
        if (!page || page.length < PAGE) break;
      }
      return summarizeDeliveryRows(rows, 7);
    },
    enabled: !!currentOrganization?.id,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const deliveryStats = summary ?? null;
  const trendData = useMemo(() => (summary ? deliveryTrendChart(summary.trend) : []), [summary]);
  const statusData = useMemo(() => (summary ? deliveryStatusPie(summary) : []), [summary]);

  // The invoice list for the selected status, date range and payment status. The search box
  // filters these rows in the browser (no database search per typing pause). Only when the
  // list is cut at DELIVERY_LIST_ROW_CAP does the search ask the database, as before.
  const deliveryOrgId = currentOrganization?.id;
  const buildDeliveryListQuery = useCallback(() => {
    let query = supabase
      .from("sales")
      .select(DELIVERY_LIST_COLUMNS)
      .eq("organization_id", deliveryOrgId!)
      .eq("delivery_status", selectedStatus!)
      // Live bills only, the same set the tiles count.
      .is("deleted_at", null)
      .eq("is_cancelled", false)
      .neq("payment_status", "hold");
    if (paymentStatusFilter !== "all") {
      query = query.eq("payment_status", paymentStatusFilter);
    }
    if (dateFrom) {
      query = query.gte("sale_date", startOfDay(dateFrom).toISOString());
    }
    if (dateTo) {
      query = query.lte("sale_date", endOfDay(dateTo).toISOString());
    }
    return query;
  }, [deliveryOrgId, selectedStatus, paymentStatusFilter, dateFrom, dateTo]);

  const { data: statusInvoices } = useQuery({
    queryKey: ["filtered-invoices", currentOrganization?.id, selectedStatus, dateFrom, dateTo, paymentStatusFilter],
    queryFn: async () => {
      if (!currentOrganization?.id || !selectedStatus) return [];
      const { data, error } = await buildDeliveryListQuery()
        .order("sale_date", { ascending: false })
        .limit(DELIVERY_LIST_ROW_CAP);
      if (error) throw error;
      return data;
    },
    enabled: !!currentOrganization?.id && !!selectedStatus,
    staleTime: STALE_LIVE,
    refetchOnWindowFocus: false,
  });

  // Every bill of the status is loaded: search them here.
  const statusListComplete = !!statusInvoices && statusInvoices.length < DELIVERY_LIST_ROW_CAP;
  const needsServerSearch = !!debouncedSearch && !!statusInvoices && !statusListComplete;

  // Cut list (1,000+ bills): search invoice, customer name, phone and address in the database.
  const { data: serverSearchInvoices } = useQuery({
    queryKey: ["filtered-invoices", currentOrganization?.id, selectedStatus, dateFrom, dateTo, paymentStatusFilter, "search", debouncedSearch],
    queryFn: async () => {
      if (!currentOrganization?.id || !selectedStatus) return [];
      const like = pgFilterValue(`%${debouncedSearch}%`);
      const { data, error } = await buildDeliveryListQuery()
        .or(`sale_number.ilike.${like},customer_name.ilike.${like},customer_phone.ilike.${like},customer_address.ilike.${like}`)
        .order("sale_date", { ascending: false });
      if (error) throw error;
      return data;
    },
    enabled: needsServerSearch,
    staleTime: STALE_LIVE,
    refetchOnWindowFocus: false,
  });

  const filteredInvoices = useMemo(() => {
    if (!statusInvoices) return undefined;
    if (!debouncedSearch) return statusInvoices;
    if (statusListComplete) return filterDeliveryRowsByText(statusInvoices, debouncedSearch);
    return serverSearchInvoices;
  }, [statusInvoices, debouncedSearch, statusListComplete, serverSearchInvoices]);

  // Mutation to update delivery status
  const updateStatusMutation = useMutation({
    mutationFn: async ({ saleId, status, date, narration }: { saleId: string; status: string; date: Date; narration: string }) => {
      const { error: saleError } = await supabase
        .from("sales")
        .update({ delivery_status: status })
        .eq("id", saleId);

      if (saleError) throw saleError;

      const { error: trackingError } = await supabase
        .from("delivery_tracking")
        .insert({
          sale_id: saleId,
          organization_id: currentOrganization!.id,
          status,
          status_date: format(date, "yyyy-MM-dd"),
          narration: narration || null,
        });

      if (trackingError) throw trackingError;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["filtered-invoices"] });
      queryClient.invalidateQueries({ queryKey: ["delivery-summary"] });
      toast.success("Delivery status updated successfully");
      setShowStatusDialog(false);
      setSelectedInvoiceForStatus(null);
      setNewDeliveryStatus("");
      setStatusDate(new Date());
      setStatusNarration("");
    },
    onError: (error) => {
      console.error("Error updating delivery status:", error);
      toast.error("Failed to update delivery status");
    },
  });

  const openStatusDialog = (invoice: any) => {
    setSelectedInvoiceForStatus(invoice);
    setNewDeliveryStatus(invoice.delivery_status);
    setStatusDate(new Date());
    setStatusNarration("");
    setShowStatusDialog(true);
  };

  const handleUpdateDeliveryStatus = () => {
    if (!newDeliveryStatus) {
      toast.error("Please select a delivery status");
      return;
    }

    updateStatusMutation.mutate({
      saleId: selectedInvoiceForStatus.id,
      status: newDeliveryStatus,
      date: statusDate,
      narration: statusNarration,
    });
  };

  const getDeliveryBadgeVariant = (status: string) => {
    switch (status) {
      case "delivered": return "default";
      case "in_process": return "secondary";
      case "undelivered": return "destructive";
      default: return "outline";
    }
  };

  const getDeliveryLabel = (status: string) => {
    switch (status) {
      case "delivered": return "Delivered";
      case "in_process": return "In Process";
      case "undelivered": return "Undelivered";
      default: return status;
    }
  };

  const sendWhatsAppMessage = (invoice: any) => {
    const phone = invoice.customer_phone?.replace(/\D/g, "");
    if (!phone) {
      toast.error("Customer phone number not available");
      return;
    }

    const deliveryStatusText = getDeliveryLabel(invoice.delivery_status);
    
    // Use template if available
    const templateType = `delivery_${invoice.delivery_status}`;
    const message = formatMessage(templateType, {
      sale_number: invoice.sale_number,
      customer_name: invoice.customer_name,
      customer_phone: invoice.customer_phone,
      sale_date: invoice.sale_date,
      net_amount: invoice.net_amount,
      payment_status: invoice.payment_status,
      delivery_status: invoice.delivery_status,
    });

    const encodedMessage = encodeURIComponent(message);
    const whatsappUrl = `https://wa.me/${phone}?text=${encodedMessage}`;
    
    // Copy to clipboard as fallback with improved UX
    const isMac = navigator.platform?.toUpperCase().indexOf("MAC") >= 0;
    const shortcut = isMac ? "Cmd+V" : "Ctrl+V";
    
    navigator.clipboard.writeText(message).then(() => {
      toast.success(`✓ Message copied! Paste with ${shortcut} if it doesn't auto-fill`, { duration: 5000 });
    }).catch(() => {
      toast.warning("Couldn't copy to clipboard automatically");
    });
    
    setTimeout(() => {
      window.location.href = whatsappUrl;
    }, 300);
  };

  // Selection handlers
  const isAllSelected = useMemo(() => {
    if (!filteredInvoices || filteredInvoices.length === 0) return false;
    return filteredInvoices.every((inv) => selectedInvoiceIds.has(inv.id));
  }, [filteredInvoices, selectedInvoiceIds]);

  const handleSelectAll = useCallback(() => {
    if (!filteredInvoices) return;
    if (isAllSelected) {
      setSelectedInvoiceIds(new Set());
    } else {
      setSelectedInvoiceIds(new Set(filteredInvoices.map((inv) => inv.id)));
    }
  }, [filteredInvoices, isAllSelected]);

  const handleSelectRow = useCallback((invoiceId: string) => {
    setSelectedInvoiceIds((prev) => {
      const next = new Set(prev);
      if (next.has(invoiceId)) {
        next.delete(invoiceId);
      } else {
        next.add(invoiceId);
      }
      return next;
    });
  }, []);

  const exportToExcel = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isExporting) return;
    if (!filteredInvoices || filteredInvoices.length === 0) {
      toast.error("No data to export");
      return;
    }
    setIsExporting(true);

    try {
      // Determine which invoices to export
      const invoicesToExport = selectedInvoiceIds.size > 0
        ? filteredInvoices.filter((inv) => selectedInvoiceIds.has(inv.id))
        : filteredInvoices;

      if (invoicesToExport.length === 0) {
        toast.error("No invoices selected for export");
        setIsExporting(false);
        return;
      }

      // Fetch sale items for all exported invoices
      const saleIds = invoicesToExport.map((inv) => inv.id);
      // In batches of 200, every line: a large export's bill ids did not fit one request and
      // lines past 1,000 were dropped from the sheet.
      const saleItems = await fetchInIdBatches<any>(saleIds, (ids) =>
        supabase.from("sale_items").select("id, sale_id, product_name, size, color, quantity").in("sale_id", ids).order("id"),
      );

      // Group items by sale_id
      const itemsBySaleId = new Map<string, any[]>();
      (saleItems || []).forEach((item) => {
        if (!itemsBySaleId.has(item.sale_id)) {
          itemsBySaleId.set(item.sale_id, []);
        }
        itemsBySaleId.get(item.sale_id)!.push(item);
      });

      // Live Customer Master address — sales.customer_address is a bill-time snapshot
      // and does not update when the master address is edited after the invoice.
      const customerIds = [
        ...new Set(
          invoicesToExport
            .map((inv) => inv.customer_id)
            .filter((id): id is string => typeof id === "string" && id.length > 0),
        ),
      ];
      const liveAddressByCustomerId = new Map<string, string>();
      if (customerIds.length > 0 && currentOrganization?.id) {
        const customerRows = await fetchInIdBatches<{ id: string; address: string | null }>(customerIds, (ids) =>
          supabase
            .from("customers")
            .select("id, address")
            .eq("organization_id", currentOrganization.id)
            .in("id", ids)
            .order("id"),
        );
        (customerRows || []).forEach((row) => {
          if (row.id && row.address) {
            liveAddressByCustomerId.set(row.id, row.address);
          }
        });
      }

      // Get organization settings for header info
      const settings = currentOrganization?.settings as any;
      const businessName = settings?.business_name || currentOrganization?.name || "";
      
      // Create header row with date and business info
      const headerDate = format(new Date(), "do MMMM yyyy");
      const headerText = `${headerDate} ${businessName}`;
      
      // Column headers
      const headers = ["Sr No", "Name", "Contact", "Address", "Order ID", "Product Details", "Total Qty", "Amount", "Pending", "Sign", "Remarks"];
      
      // Prepare data rows
      const dataRows = invoicesToExport.map((invoice, index) => {
        const pendingAmount = invoice.payment_status === "completed" 
          ? 0 
          : Number(invoice.net_amount) - Number(invoice.paid_amount || 0);
        
        const items = itemsBySaleId.get(invoice.id) || [];
        const productDetails = items.map((item: any) => {
          const parts = [item.product_name];
          if (item.size) parts.push(item.size);
          if (item.color) parts.push(item.color);
          return `${parts.join(" / ")} x${item.quantity}`;
        }).join(", ");
        const totalQty = items.reduce((sum: number, item: any) => sum + Number(item.quantity || 0), 0);

        const shippingAddress =
          typeof (invoice as { shipping_address?: string | null }).shipping_address === "string"
            ? (invoice as { shipping_address?: string | null }).shipping_address?.trim()
            : "";
        const liveAddress = invoice.customer_id
          ? liveAddressByCustomerId.get(invoice.customer_id)?.trim()
          : "";
        const deliveryAddress =
          shippingAddress ||
          liveAddress ||
          (invoice.customer_address || "").trim() ||
          "";

        return [
          index + 1,
          invoice.customer_name || "",
          invoice.customer_phone || "",
          deliveryAddress,
          invoice.sale_number || "",
          productDetails,
          totalQty,
          Number(invoice.net_amount) || 0,
          pendingAmount,
          "",
          ""
        ];
      });

      // Create workbook
      const XLSX = await loadXlsx();
      const wb = XLSX.utils.book_new();
      
      // Build worksheet data as array of arrays
      const wsData = [
        [headerText], // Header row (will be merged)
        headers,      // Column headers row
        ...dataRows   // Data rows
      ];
      
      // Create worksheet from array
      const ws = XLSX.utils.aoa_to_sheet(wsData);
      
      // Set column widths
      ws["!cols"] = [
        { wch: 6 },   // Sr No
        { wch: 20 },  // Name
        { wch: 15 },  // Contact
        { wch: 50 },  // Address
        { wch: 20 },  // Order ID
        { wch: 45 },  // Product Details
        { wch: 10 },  // Total Qty
        { wch: 12 },  // Amount
        { wch: 12 },  // Pending
        { wch: 10 },  // Sign
        { wch: 15 }   // Remarks
      ];
      
      // Merge header cells (row 0, columns A to K)
      ws["!merges"] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: 10 } }
      ];

      // Set row heights
      ws["!rows"] = [
        { hpt: 25 },
        { hpt: 20 },
      ];
      
      XLSX.utils.book_append_sheet(wb, ws, "Delivery Report");
      
      // Generate filename with date
      const fileName = `Delivery_Report_${format(new Date(), "yyyy-MM-dd")}.xlsx`;
      
      XLSX.writeFile(wb, fileName, { bookType: 'xlsx' });
      toast.success(`Exported ${invoicesToExport.length} invoice(s) successfully!`);
    } catch (error: any) {
      console.error("Excel export error:", error);
      toast.error("Export failed");
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="w-full px-6 py-6 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-foreground">Delivery Dashboard</h1>
            <p className="text-muted-foreground">Track and manage delivery status</p>
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <Card 
            className="cursor-pointer hover:shadow-md transition-shadow"
            onClick={() => setSelectedStatus(null)}
          >
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Total Deliveries</CardTitle>
              <Package className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{deliveryStats?.total || 0}</div>
              <p className="text-sm text-muted-foreground">All time deliveries</p>
            </CardContent>
          </Card>

          <Card 
            className="cursor-pointer hover:shadow-md transition-shadow"
            onClick={() => setSelectedStatus("delivered")}
          >
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Delivered</CardTitle>
              <CheckCircle2 className="h-4 w-4 text-green-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-green-600">{deliveryStats?.delivered || 0}</div>
              <p className="text-sm text-muted-foreground">
                ₹{deliveryStats?.deliveredValue?.toLocaleString("en-IN") || 0}
              </p>
            </CardContent>
          </Card>

          <Card 
            className="cursor-pointer hover:shadow-md transition-shadow"
            onClick={() => setSelectedStatus("undelivered")}
          >
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Pending</CardTitle>
              <Clock className="h-4 w-4 text-red-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-red-600">{deliveryStats?.pending || 0}</div>
              <p className="text-sm text-muted-foreground">
                ₹{deliveryStats?.pendingValue?.toLocaleString("en-IN") || 0}
              </p>
            </CardContent>
          </Card>

          <Card 
            className="cursor-pointer hover:shadow-md transition-shadow"
            onClick={() => setSelectedStatus("in_process")}
          >
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">In Process</CardTitle>
              <TrendingUp className="h-4 w-4 text-yellow-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-yellow-600">{deliveryStats?.inProcess || 0}</div>
              <p className="text-sm text-muted-foreground">Currently processing</p>
            </CardContent>
          </Card>
        </div>

        {/* Filtered Invoices Table */}
        {selectedStatus && (
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>
                  {getDeliveryLabel(selectedStatus)} Invoices ({filteredInvoices?.length || 0})
                </CardTitle>
                <div className="flex items-center gap-2">
                  {/* Search Input */}
                  <div className="relative">
                    <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Search by invoice, customer, mobile, or area..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="pl-8 w-80"
                    />
                  </div>
                  
                  {/* Date From */}
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className={cn("w-36 justify-start text-left font-normal", !dateFrom && "text-muted-foreground")}>
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {dateFrom ? format(dateFrom, "dd MMM yyyy") : "From Date"}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={dateFrom}
                        onSelect={setDateFrom}
                        initialFocus
                        className="pointer-events-auto"
                      />
                    </PopoverContent>
                  </Popover>

                  {/* Date To */}
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className={cn("w-36 justify-start text-left font-normal", !dateTo && "text-muted-foreground")}>
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {dateTo ? format(dateTo, "dd MMM yyyy") : "To Date"}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={dateTo}
                        onSelect={setDateTo}
                        initialFocus
                        className="pointer-events-auto"
                      />
                    </PopoverContent>
                  </Popover>

                  {/* Payment Status Filter */}
                  <Select value={paymentStatusFilter} onValueChange={setPaymentStatusFilter}>
                    <SelectTrigger className="w-40">
                      <SelectValue placeholder="Payment Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Payments</SelectItem>
                      <SelectItem value="completed">Completed</SelectItem>
                      <SelectItem value="pending">Pending</SelectItem>
                      <SelectItem value="partial">Partial</SelectItem>
                    </SelectContent>
                  </Select>

                  {/* Clear Filters */}
                  {(searchQuery || dateFrom || dateTo || paymentStatusFilter !== "all") && (
                    <Button variant="ghost" size="sm" onClick={() => {
                      setSearchQuery("");
                      setDateFrom(undefined);
                      setDateTo(undefined);
                      setPaymentStatusFilter("all");
                    }}>
                      Clear
                    </Button>
                  )}

                  {/* Export to Excel */}
                  <Button 
                    variant="outline" 
                    size="sm" 
                    onClick={(e) => void exportToExcel(e)}
                    disabled={isExporting || !filteredInvoices || filteredInvoices.length === 0}
                  >
                    <Download className="mr-2 h-4 w-4" />
                    Export Excel {selectedInvoiceIds.size > 0 && `(${selectedInvoiceIds.size})`}
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <Checkbox
                        checked={isAllSelected}
                        onCheckedChange={handleSelectAll}
                        aria-label="Select all"
                      />
                    </TableHead>
                    <TableHead>Invoice No</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Payment</TableHead>
                    <TableHead>Delivery Status</TableHead>
                    <TableHead className="text-center">WhatsApp</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredInvoices?.map((invoice) => (
                    <TableRow
                      key={invoice.id}
                      data-state={selectedInvoiceIds.has(invoice.id) ? "selected" : undefined}
                      onContextMenu={(e) => handleRowContextMenu(e, invoice)}
                    >
                      <TableCell>
                        <Checkbox
                          checked={selectedInvoiceIds.has(invoice.id)}
                          onCheckedChange={() => handleSelectRow(invoice.id)}
                          aria-label={`Select ${invoice.sale_number}`}
                        />
                      </TableCell>
                      <TableCell className="font-medium">{invoice.sale_number}</TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          <button
                            className="text-primary hover:underline cursor-pointer bg-transparent border-none p-0 text-left font-medium"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (invoice.customer_id) {
                                openCustomerAccount(invoice.customer_id, invoice.customer_name);
                              }
                            }}
                          >
                            {invoice.customer_name}
                          </button>
                          {invoice.customer_phone && (
                            <span className="text-xs text-muted-foreground">{invoice.customer_phone}</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>{format(new Date(invoice.sale_date), "dd MMM yyyy")}</TableCell>
                      <TableCell>₹{Number(invoice.net_amount).toLocaleString("en-IN")}</TableCell>
                      <TableCell>
                        <Badge variant={invoice.payment_status === "completed" ? "default" : invoice.payment_status === "pending" ? "destructive" : "secondary"}>
                          {invoice.payment_status}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge 
                          variant={getDeliveryBadgeVariant(invoice.delivery_status)}
                          className="cursor-pointer hover:opacity-80"
                          onClick={() => openStatusDialog(invoice)}
                        >
                          {getDeliveryLabel(invoice.delivery_status)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-center">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => sendWhatsAppMessage(invoice)}
                          disabled={!invoice.customer_phone}
                          className="h-8 w-8 p-0"
                        >
                          <MessageCircle className="h-4 w-4 text-green-600" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                  {(!filteredInvoices || filteredInvoices.length === 0) && (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center text-muted-foreground">
                        No invoices found
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {/* Charts */}
        <div className="grid gap-4 md:grid-cols-2">
          <AnimatedChart
            title="Delivery Trend (Last 7 Days)"
            data={trendData || []}
            type="bar"
            dataKeys={[
              { key: "delivered", color: "#10b981", name: "Delivered" },
              { key: "pending", color: "#ef4444", name: "Pending" },
              { key: "inProcess", color: "#f59e0b", name: "In Process" }
            ]}
            height={300}
          />

          <AnimatedChart
            title="Status Distribution"
            data={statusData || []}
            type="area"
            dataKeys={[{ key: "value", color: "#3b82f6", name: "Count" }]}
            height={300}
          />
        </div>

        {/* Status Update Dialog */}
        <Dialog open={showStatusDialog} onOpenChange={setShowStatusDialog}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Update Delivery Status</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <label className="text-sm font-medium">Invoice Number</label>
                <p className="text-sm text-muted-foreground">{selectedInvoiceForStatus?.sale_number}</p>
              </div>
              
              <div>
                <label className="text-sm font-medium">Delivery Status</label>
                <Select value={newDeliveryStatus} onValueChange={setNewDeliveryStatus}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="delivered">Delivered</SelectItem>
                    <SelectItem value="in_process">In Process</SelectItem>
                    <SelectItem value="undelivered">Undelivered</SelectItem>
                    <SelectItem value="order_cancelled" className="text-destructive">Order Cancelled</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="text-sm font-medium">Status Date</label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className="w-full justify-start text-left font-normal">
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {statusDate ? format(statusDate, "dd MMM yyyy") : "Pick a date"}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={statusDate}
                      onSelect={(date) => date && setStatusDate(date)}
                      initialFocus
                      className="pointer-events-auto"
                    />
                  </PopoverContent>
                </Popover>
              </div>

              <div>
                <label className="text-sm font-medium">Narration (Optional)</label>
                <Textarea
                  placeholder="Add notes about this status update..."
                  value={statusNarration}
                  onChange={(e) => setStatusNarration(e.target.value)}
                  rows={3}
                />
              </div>

              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setShowStatusDialog(false)}>
                  Cancel
                </Button>
                <Button onClick={handleUpdateDeliveryStatus} disabled={updateStatusMutation.isPending}>
                  {updateStatusMutation.isPending ? "Updating..." : "Update Status"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {isDesktop && (
          <DesktopContextMenu
            isOpen={rowContextMenu.isOpen}
            position={rowContextMenu.position}
            items={rowContextMenu.contextData ? getDeliveryContextMenuItems(rowContextMenu.contextData) : []}
            onClose={rowContextMenu.closeMenu}
          />
        )}
      </div>
  );
};

export default DeliveryDashboard;
