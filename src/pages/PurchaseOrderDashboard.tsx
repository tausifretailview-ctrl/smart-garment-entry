import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { DashboardStatTile, dashboardStatGridClass } from "@/components/dashboard/DashboardStatTile";
import { Card, CardHeader, CardContent, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Search, Edit, ChevronDown, ChevronUp, Trash2, Loader2, ClipboardList, ArrowRight, Plus, CheckCircle, Clock, Package, IndianRupee, CalendarIcon, Printer } from "lucide-react";
import { PrintPurchaseOrderDialog } from "@/components/purchase-order/PrintPurchaseOrderDialog";
import { useContextMenu, useIsDesktop } from "@/hooks/useContextMenu";
import { DesktopContextMenu, ContextMenuItem } from "@/components/DesktopContextMenu";
import { ListTableSkeleton } from "@/components/skeletons/ListPageSkeleton";
import { format } from "date-fns";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { useDashboardFilterPersistence } from "@/hooks/useDashboardFilterPersistence";
import { restoreDashboardFilters } from "@/lib/dashboardFilterPersistence";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useSoftDelete } from "@/hooks/useSoftDelete";
import { BackToDashboard } from "@/components/BackToDashboard";
import { ResetPersistedFiltersButton } from "@/components/ResetPersistedFiltersButton";

interface ConversionItem {
  id: string;
  product_name: string;
  size: string;
  order_qty: number;
  pending_qty: number;
  convert_qty: number;
  selected: boolean;
  variant_id: string;
  product_id: string;
  unit_price: number;
  gst_percent: number;
  barcode: string;
  hsn_code?: string;
  color?: string;
}

export default function PurchaseOrderDashboard() {
  const { toast } = useToast();
  const { orgNavigate: navigate } = useOrgNavigation();
  const { currentOrganization } = useOrganization();

  const isDesktop = useIsDesktop();
  const rowContextMenu = useContextMenu<any>();

  const getOrderContextMenuItems = (order: any): ContextMenuItem[] => [
    {
      label: "Edit",
      icon: Edit,
      onClick: () => navigate("/purchase-order-entry", { state: { orderData: order } }),
    },
    {
      label: "Print / Send to Supplier",
      icon: Printer,
      onClick: () => setOrderToPrint(order),
    },
    {
      label: "Convert to Purchase Bill",
      icon: ArrowRight,
      onClick: () => handleOpenConversion(order),
      hidden: order.status === "confirmed",
    },
    { label: "", separator: true, onClick: () => {} },
    {
      label: "Delete",
      icon: Trash2,
      onClick: () => setOrderToDelete(order),
      destructive: true,
    },
  ];

  const handleRowContextMenu = (e: React.MouseEvent, order: any) => {
    if (!isDesktop) return;
    rowContextMenu.openMenu(e, order);
  };

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [supplierFilter, setSupplierFilter] = useState<string>("all");
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [orderToDelete, setOrderToDelete] = useState<any>(null);
  const [orderToPrint, setOrderToPrint] = useState<any>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage] = useState(50);
  
  // Conversion dialog state
  const [showConversionDialog, setShowConversionDialog] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<any>(null);
  const [conversionItems, setConversionItems] = useState<ConversionItem[]>([]);
  const [isConverting, setIsConverting] = useState(false);
  const [fromDate, setFromDate] = useState<Date | undefined>(undefined);
  const [toDate, setToDate] = useState<Date | undefined>(undefined);

  const purchaseOrderFilterSnapshot = useMemo(
    () => ({
      searchQuery,
      statusFilter,
      supplierFilter,
      fromDate,
      toDate,
      currentPage,
    }),
    [searchQuery, statusFilter, supplierFilter, fromDate, toDate, currentPage],
  );

  const { clearPersistedFilters } = useDashboardFilterPersistence(
    "purchase-orders",
    currentOrganization?.id,
    purchaseOrderFilterSnapshot,
    (saved) => {
      restoreDashboardFilters(saved, {
        strings: [
          ["searchQuery", setSearchQuery],
          ["statusFilter", setStatusFilter],
          ["supplierFilter", setSupplierFilter],
        ],
        optionalDates: [
          ["fromDate", setFromDate],
          ["toDate", setToDate],
        ],
        numbers: [["currentPage", setCurrentPage]],
      });
    },
  );

  const purchaseOrderFiltersDirty =
    searchQuery !== "" ||
    statusFilter !== "all" ||
    supplierFilter !== "all" ||
    fromDate !== undefined ||
    toDate !== undefined ||
    currentPage !== 1;

  const resetPurchaseOrderFilters = () => {
    setSearchQuery("");
    setStatusFilter("all");
    setSupplierFilter("all");
    setFromDate(undefined);
    setToDate(undefined);
    setCurrentPage(1);
    clearPersistedFilters();
  };

  const { data: ordersData, isLoading, refetch } = useQuery({
    queryKey: ['purchase-orders', currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization?.id) return [];
      
      const { data, error } = await supabase
        .from('purchase_orders')
        .select(`*, purchase_order_items (*)`)
        .eq('organization_id', currentOrganization.id)
        .is('deleted_at', null)
        .order('created_at', { ascending: false });

      if (error) throw error;
      return data || [];
    },
    enabled: !!currentOrganization?.id,
  });

  const handleOpenConversion = async (order: any) => {
    const items: ConversionItem[] = order.purchase_order_items
      .filter((item: any) => item.pending_qty > 0)
      .map((item: any) => ({
        id: item.id,
        product_name: item.product_name,
        size: item.size,
        order_qty: item.order_qty,
        pending_qty: item.pending_qty,
        convert_qty: item.pending_qty,
        selected: true,
        variant_id: item.variant_id,
        product_id: item.product_id,
        unit_price: item.unit_price,
        gst_percent: item.gst_percent,
        barcode: item.barcode,
        hsn_code: item.hsn_code,
        color: item.color,
      }));

    setConversionItems(items);
    setSelectedOrder(order);
    setShowConversionDialog(true);
  };

  const handleConvertToPurchaseBill = async () => {
    if (!selectedOrder) return;

    const itemsToConvert = conversionItems.filter(item => item.selected && item.convert_qty > 0);
    if (itemsToConvert.length === 0) {
      toast({ title: "Error", description: "No items selected for conversion", variant: "destructive" });
      return;
    }

    setIsConverting(true);
    try {
      // Navigate to purchase entry with pre-filled data
      navigate('/purchase-entry', {
        state: {
          fromPurchaseOrder: true,
          purchaseOrderData: selectedOrder,
          itemsToConvert: itemsToConvert,
        }
      });
      
      setShowConversionDialog(false);
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsConverting(false);
    }
  };

  const { softDelete } = useSoftDelete();

  const handleDeleteOrder = async () => {
    if (!orderToDelete) return;

    setIsDeleting(true);
    try {
      const success = await softDelete("purchase_orders", orderToDelete.id);
      if (!success) throw new Error("Failed to delete purchase order");

      toast({ title: "Success", description: `Purchase Order ${orderToDelete.order_number} moved to recycle bin` });
      refetch();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setIsDeleting(false);
      setOrderToDelete(null);
    }
  };

  const toggleExpanded = (id: string) => {
    const newExpanded = new Set(expandedRows);
    if (newExpanded.has(id)) {
      newExpanded.delete(id);
    } else {
      newExpanded.add(id);
    }
    setExpandedRows(newExpanded);
  };

  // Get unique suppliers for dropdown
  const uniqueSuppliers = Array.from(
    new Map((ordersData || []).map((o: any) => [o.supplier_id || o.supplier_name, { id: o.supplier_id, name: o.supplier_name }]))
  ).map(([_, supplier]) => supplier).filter((s: any) => s.name);

  const filteredOrders = (ordersData || []).filter((o: any) => {
    if (statusFilter !== 'all' && o.status !== statusFilter) return false;
    if (supplierFilter !== 'all') {
      if (o.supplier_id && o.supplier_id !== supplierFilter) return false;
      if (!o.supplier_id && o.supplier_name !== supplierFilter) return false;
    }
    if (fromDate) {
      const oDate = new Date(o.order_date);
      if (oDate < fromDate) return false;
    }
    if (toDate) {
      const oDate = new Date(o.order_date);
      const endOfDay = new Date(toDate);
      endOfDay.setHours(23, 59, 59, 999);
      if (oDate > endOfDay) return false;
    }
    if (!searchQuery) return true;
    const searchLower = searchQuery.toLowerCase();
    return o.order_number?.toLowerCase().includes(searchLower) ||
      o.supplier_name?.toLowerCase().includes(searchLower);
  });

  const totalPages = Math.ceil(filteredOrders.length / itemsPerPage);
  const paginatedOrders = filteredOrders.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  const getStatusBadge = (status: string) => {
    const variants: Record<string, { className: string, label: string }> = {
      pending: { className: "min-w-[84px] justify-center rounded-md px-2 py-0.5 text-[13px] font-semibold border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-50", label: "Pending" },
      partial: { className: "min-w-[84px] justify-center rounded-md px-2 py-0.5 text-[13px] font-semibold border border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-50", label: "Partial" },
      confirmed: { className: "min-w-[84px] justify-center rounded-md px-2 py-0.5 text-[13px] font-semibold border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-50", label: "Completed" },
      cancelled: { className: "min-w-[84px] justify-center rounded-md px-2 py-0.5 text-[13px] font-semibold border border-red-300 bg-red-50 text-red-700 hover:bg-red-50", label: "Cancelled" },
    };
    const config = variants[status] || { className: "min-w-[80px] justify-center bg-gray-400 text-white", label: status };
    return <Badge className={config.className}>{config.label}</Badge>;
  };

  // Calculate statistics
  const allOrders = ordersData || [];
  const stats = {
    total: allOrders.length,
    totalValue: allOrders.reduce((sum: number, o: any) => sum + (o.net_amount || 0), 0),
    pending: allOrders.filter((o: any) => o.status === 'pending').length,
    partial: allOrders.filter((o: any) => o.status === 'partial').length,
    confirmed: allOrders.filter((o: any) => o.status === 'confirmed').length,
    pendingItems: allOrders.reduce((sum: number, o: any) => {
      return sum + (o.purchase_order_items?.reduce((s: number, i: any) => s + (i.pending_qty || 0), 0) || 0);
    }, 0),
    pendingValue: allOrders
      .filter((o: any) => o.status === 'pending' || o.status === 'partial')
      .reduce((sum: number, o: any) => sum + (o.net_amount || 0), 0),
  };

  const handleCardClick = (status: string) => {
    setStatusFilter(status);
    setCurrentPage(1);
  };

  return (
    <div className="erp-grid-dashboard erp-scroll-workspace bg-slate-100 pl-[18px] pr-[8px] py-[6px] pb-24 lg:pb-[6px] space-y-[6px]">
      <div className="erp-dashboard-readable flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <BackToDashboard />
          <h1 className="text-[20px] font-bold leading-7 tracking-tight text-slate-900">
            Purchase Orders
          </h1>
          <p className="hidden truncate text-[14px] text-slate-600 md:block">{stats.total.toLocaleString("en-IN")} orders · orders placed with suppliers</p>
        </div>
        <Button onClick={() => navigate('/purchase-order-entry')} className="h-9 px-3.5 text-[14px] font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm gap-1.5">
          <Plus className="h-4 w-4" /> New Purchase Order
        </Button>
      </div>

      <div className={cn("erp-dashboard-readable", dashboardStatGridClass(6))}>
        <DashboardStatTile label="Total Orders" hint="All orders" value={stats.total} icon={ClipboardList} tone="blue" active={statusFilter === 'all'} onClick={() => handleCardClick('all')} />
        <DashboardStatTile label="Pending" hint="Not started" value={stats.pending} icon={Clock} tone="amber" active={statusFilter === 'pending'} onClick={() => handleCardClick('pending')} />
        <DashboardStatTile label="Partial" hint="In progress" value={stats.partial} icon={Package} tone="indigo" active={statusFilter === 'partial'} onClick={() => handleCardClick('partial')} />
        <DashboardStatTile label="Completed" hint="Fully received" value={stats.confirmed} icon={CheckCircle} tone="emerald" active={statusFilter === 'confirmed'} onClick={() => handleCardClick('confirmed')} />
        <DashboardStatTile label="Pending Items" hint="To be received" value={stats.pendingItems} icon={Package} tone="purple" />
        <DashboardStatTile label="Pending Value" hint="Outstanding" value={`₹${stats.pendingValue.toLocaleString("en-IN")}`} icon={IndianRupee} tone="pink" />
      </div>

      {/* Orders list: filters on top, then the table */}
      <Card className="erp-dashboard-readable rounded-lg border border-slate-300 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.06)] overflow-hidden p-0">
        <div className="flex flex-wrap items-center gap-2 px-[8px] py-[6px] border-b border-slate-200 bg-white">
          <div className="relative flex-1 min-w-[200px] max-w-full sm:max-w-md md:max-w-lg">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search by order number or supplier..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9 text-[14px] border-slate-300 bg-white no-uppercase"
            />
          </div>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" title="From date" className="h-9 w-[130px] justify-start px-2.5 text-left text-[14px] font-medium tabular-nums border-slate-300 bg-white hover:bg-slate-50">
                <CalendarIcon className="mr-1.5 h-4 w-4 text-slate-500" />
                {fromDate ? format(fromDate, "dd-MM-yyyy") : "From date"}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0">
              <Calendar mode="single" selected={fromDate} onSelect={setFromDate} />
            </PopoverContent>
          </Popover>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" title="To date" className="h-9 w-[130px] justify-start px-2.5 text-left text-[14px] font-medium tabular-nums border-slate-300 bg-white hover:bg-slate-50">
                <CalendarIcon className="mr-1.5 h-4 w-4 text-slate-500" />
                {toDate ? format(toDate, "dd-MM-yyyy") : "To date"}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0">
              <Calendar mode="single" selected={toDate} onSelect={setToDate} />
            </PopoverContent>
          </Popover>
          <Select value={supplierFilter} onValueChange={setSupplierFilter}>
            <SelectTrigger className="h-9 w-[180px] text-[14px] border-slate-300 bg-white hover:bg-slate-50">
              <SelectValue placeholder="All Suppliers" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Suppliers</SelectItem>
              {uniqueSuppliers.map((supplier: any) => (
                <SelectItem key={supplier.id || supplier.name} value={supplier.id || supplier.name}>
                  {supplier.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <ResetPersistedFiltersButton
            visible={purchaseOrderFiltersDirty}
            onReset={resetPurchaseOrderFilters}
          />
        </div>
        {isLoading ? (
          <div className="p-3">
            <ListTableSkeleton rows={8} columns={8} />
          </div>
        ) : (
          <div className="overflow-x-auto">
          <Table className="erp-desktop-table w-full">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-[40px]"></TableHead>
                <TableHead>Order No</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead>Items</TableHead>
                <TableHead>Pending</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Expected</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedOrders.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="text-center py-8 text-muted-foreground">
                    No purchase orders found
                  </TableCell>
                </TableRow>
              ) : (
                paginatedOrders.map((order: any) => (
                  <>
                    <TableRow
                      key={order.id}
                      className="cursor-pointer"
                      onContextMenu={(e) => handleRowContextMenu(e, order)}
                    >
                      <TableCell onClick={() => toggleExpanded(order.id)}>
                        {expandedRows.has(order.id) ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-semibold text-slate-900 tabular-nums">{order.order_number}</TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums text-slate-700">{format(new Date(order.order_date), "dd-MM-yyyy")}</TableCell>
                      <TableCell>{order.supplier_name}</TableCell>
                      <TableCell>
                        {order.purchase_order_items?.reduce((sum: number, i: any) => sum + i.order_qty, 0) || 0}
                      </TableCell>
                      <TableCell>
                        {order.purchase_order_items?.reduce((sum: number, i: any) => sum + (i.pending_qty || 0), 0) || 0}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums text-slate-900">
                        ₹{Number(order.net_amount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </TableCell>
                      <TableCell>{getStatusBadge(order.status)}</TableCell>
                      <TableCell>
                        {order.expected_delivery_date
                          ? format(new Date(order.expected_delivery_date), "dd-MM-yyyy")
                          : '-'}
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => navigate('/purchase-order-entry', { state: { orderData: order } })}
                            title="Edit"
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setOrderToPrint(order)}
                            title="Print / send to supplier"
                            aria-label={`Print ${order.order_number}`}
                          >
                            <Printer className="h-4 w-4 text-teal-700" />
                          </Button>
                          {order.status !== 'confirmed' && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleOpenConversion(order)}
                              title="Convert to Purchase Bill"
                            >
                              <ArrowRight className="h-4 w-4" />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setOrderToDelete(order)}
                            title="Delete"
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                    {expandedRows.has(order.id) && (
                      <TableRow>
                        <TableCell colSpan={10} className="bg-muted/30 p-4">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Product</TableHead>
                                <TableHead>Size</TableHead>
                                <TableHead>Barcode</TableHead>
                                <TableHead className="text-right">Ordered</TableHead>
                                <TableHead className="text-right">Received</TableHead>
                                <TableHead className="text-right">Pending</TableHead>
                                <TableHead className="text-right">Price</TableHead>
                                <TableHead className="text-right">Total</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {order.purchase_order_items?.map((item: any) => (
                                <TableRow key={item.id}>
                                  <TableCell>{item.product_name}</TableCell>
                                  <TableCell>{item.size}</TableCell>
                                  <TableCell>{item.barcode || '-'}</TableCell>
                                  <TableCell className="text-right">{item.order_qty}</TableCell>
                                  <TableCell className="text-right">{item.fulfilled_qty || 0}</TableCell>
                                  <TableCell className="text-right">{item.pending_qty || 0}</TableCell>
                                  <TableCell className="text-right">₹{item.unit_price}</TableCell>
                                  <TableCell className="text-right">₹{item.line_total?.toFixed(2)}</TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </TableCell>
                      </TableRow>
                    )}
                  </>
                ))
              )}
            </TableBody>
          </Table>
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between p-4 border-t">
            <p className="text-sm text-muted-foreground">
              Showing {(currentPage - 1) * itemsPerPage + 1} to {Math.min(currentPage * itemsPerPage, filteredOrders.length)} of {filteredOrders.length}
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage(p => p - 1)}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage(p => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={!!orderToDelete} onOpenChange={() => setOrderToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Purchase Order?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete order {orderToDelete?.order_number}? 
              This will move it to the recycle bin.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteOrder} disabled={isDeleting}>
              {isDeleting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Conversion Dialog */}
      <Dialog open={showConversionDialog} onOpenChange={setShowConversionDialog}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Convert to Purchase Bill</DialogTitle>
            <DialogDescription>
              Select items and quantities to convert from Purchase Order {selectedOrder?.order_number}
            </DialogDescription>
          </DialogHeader>
          
          <div className="max-h-[400px] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[50px]">Select</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead className="text-right">Ordered</TableHead>
                  <TableHead className="text-right">Pending</TableHead>
                  <TableHead className="text-right">Convert Qty</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {conversionItems.map((item, index) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <Checkbox
                        checked={item.selected}
                        onCheckedChange={(checked) => {
                          const newItems = [...conversionItems];
                          newItems[index].selected = !!checked;
                          setConversionItems(newItems);
                        }}
                      />
                    </TableCell>
                    <TableCell>{item.product_name}</TableCell>
                    <TableCell>{item.size}</TableCell>
                    <TableCell className="text-right">{item.order_qty}</TableCell>
                    <TableCell className="text-right">{item.pending_qty}</TableCell>
                    <TableCell className="text-right">
                      <Input
                        type="number"
                        min={0}
                        max={item.pending_qty}
                        value={item.convert_qty}
                        onChange={(e) => {
                          const newItems = [...conversionItems];
                          newItems[index].convert_qty = Math.min(parseInt(e.target.value) || 0, item.pending_qty);
                          setConversionItems(newItems);
                        }}
                        className="w-20 text-right"
                        disabled={!item.selected}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowConversionDialog(false)}>
              Cancel
            </Button>
            <Button onClick={handleConvertToPurchaseBill} disabled={isConverting}>
              {isConverting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Convert to Purchase Bill
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {isDesktop && (
        <DesktopContextMenu
          isOpen={rowContextMenu.isOpen}
          position={rowContextMenu.position}
          items={rowContextMenu.contextData ? getOrderContextMenuItems(rowContextMenu.contextData) : []}
          onClose={rowContextMenu.closeMenu}
        />
      )}
      {orderToPrint && <PrintPurchaseOrderDialog order={orderToPrint} onClose={() => setOrderToPrint(null)} />}
    </div>
  );
}
