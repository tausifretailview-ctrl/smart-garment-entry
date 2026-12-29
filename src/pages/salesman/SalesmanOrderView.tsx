import { useEffect, useMemo, useState, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useFieldSalesBack } from "@/hooks/useFieldSalesBack";
import { useOrganization } from "@/contexts/OrganizationContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowLeft, Download, FileDown, Loader2, Share2, Printer, Pencil } from "lucide-react";
import { isNativeApp } from "@/lib/nativeFiles";
import { useAuth } from "@/contexts/AuthContext";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { FIELD_ORDER_STAGE, fieldOrderStage } from "@/lib/fieldOrderStatusAlerts";
import { FIELD_ORDERS_CHANGED_EVENT, fieldOrdersEventCovers } from "@/lib/fieldOrdersLive";
import { FieldOrderDispatchCard } from "@/components/salesman/FieldOrderDispatchCard";
import { SALESMAN_EDIT_ORDER_RIGHT, salesmanOrderEditBlock } from "@/lib/data/salesmanOrderEdit";
import { format } from "date-fns";
import { useWhatsAppSend } from "@/hooks/useWhatsAppSend";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useReactToPrint } from "@/hooks/useGuardedReactToPrint";
import { useSettings } from "@/hooks/useSettings";
import { FIELD_SALES_SAFE_BOTTOM, FIELD_SALES_SAFE_TOP } from "@/hooks/useFieldSalesShell";
import { OrderDetailsPrint } from "@/components/sale-order/OrderDetailsPrint";
import { buildOrderDetails } from "@/utils/orderDetailsPrint";
import { fetchProductSizeGroups } from "@/lib/data/orderSizeGroups";
import { captureElementToPdfBlob } from "@/utils/invoiceElementToPdf";
import { deliverPdfBlob } from "@/utils/mobileDocumentDelivery";

/** The order screen shows "Order details" (by article, colour and sizes) or the bill-style list. */
type OrderViewMode = "details" | "bill";

interface OrderItem {
  id: string;
  product_id?: string | null;
  product_name: string;
  size: string;
  color: string | null;
  order_qty: number;
  unit_price: number;
  line_total: number;
  fulfilled_qty?: number | null;
  brand?: string | null;
  style?: string | null;
}

interface Order {
  id: string;
  order_number: string;
  order_date: string;
  customer_name: string;
  customer_phone: string | null;
  customer_address: string | null;
  net_amount: number;
  status: string;
  salesman: string | null;
  notes: string | null;
  expected_delivery_date?: string | null;
  created_by?: string | null;
  acceptance_status?: string | null;
  customer_accepted?: boolean | null;
  deleted_at?: string | null;
}

const SalesmanOrderView = () => {
  const { orderId } = useParams();
  const { navigate } = useOrgNavigation();
  const goBack = useFieldSalesBack("/salesman/orders");
  const { currentOrganization, organizationRole } = useOrganization();
  const { user } = useAuth();
  const { hasSpecialPermission } = useUserPermissions();
  const { sendWhatsApp } = useWhatsAppSend();
  const printRef = useRef<HTMLDivElement>(null);

  const [order, setOrder] = useState<Order | null>(null);
  const [items, setItems] = useState<OrderItem[]>([]);
  const { data: settings } = useSettings();
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [view, setView] = useState<OrderViewMode>("details");
  const [sizeGroups, setSizeGroups] = useState<Map<string, string[]>>(() => new Map());
  const [savingPdf, setSavingPdf] = useState(false);
  const nativeApp = isNativeApp();
  const queryClient = useQueryClient();

  const orderDetails = useMemo(
    () =>
      buildOrderDetails(
        items.map((i) => ({
          productId: i.product_id,
          productName: i.product_name,
          color: i.color,
          size: i.size,
          qty: i.order_qty,
          price: i.unit_price,
        })),
        (id) => sizeGroups.get(id),
      ),
    [items, sizeGroups],
  );

  /** "send" opens the share sheet (WhatsApp…); "save" downloads it (the Android app: Documents/EzzyERP). */
  const sharePdf = async (mode: "send" | "save" = "send") => {
    if (!order || !printRef.current || savingPdf) return;
    setSavingPdf(true);
    try {
      const blob = await captureElementToPdfBlob(printRef.current, { pageFormat: "a4", mobileOptimized: true });
      await deliverPdfBlob(blob, `Order-${order.order_number.replace(/[^\w-]+/g, "_")}.pdf`, {
        preferDownload: mode === "save",
      });
    } catch (error) {
      if ((error as Error)?.name !== "AbortError") toast.error("Could not make the order PDF");
    } finally {
      setSavingPdf(false);
    }
  };

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: order?.order_number || "Sale Order",
  });

  useEffect(() => {
    if (currentOrganization?.id && orderId) {
      fetchOrderDetails();
    }
  }, [currentOrganization?.id, orderId]);

  // The shop accepted / held / billed / dispatched this order, or the app came back to the front:
  // show the new status without Refresh (useFieldOrdersLive, useFieldSalesLiveRefresh).
  const fetchRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (!currentOrganization?.id || !orderId) return;
    const onChanged = (e: Event) => {
      if (fieldOrdersEventCovers(e, orderId)) fetchRef.current();
    };
    window.addEventListener(FIELD_ORDERS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(FIELD_ORDERS_CHANGED_EVENT, onChanged);
  }, [currentOrganization?.id, orderId]);

  const fetchOrderDetails = async () => {
    try {
      const { data: orderData, error: orderError } = await supabase
        .from("sale_orders")
        .select("*")
        .eq("id", orderId)
        .eq("organization_id", currentOrganization!.id)
        .is("deleted_at", null)
        .maybeSingle();

      if (orderError) throw orderError;
      setOrder(orderData);
      setLoadFailed(false);
      if (!orderData) return;

      const { data: itemsData, error: itemsError } = await supabase
        .from("sale_order_items")
        .select("id, product_id, product_name, size, color, order_qty, unit_price, line_total, fulfilled_qty, gst_percent")
        .eq("order_id", orderId)
        .is("deleted_at", null);

      if (itemsError) throw itemsError;

      // Fetch product details (brand, style) for each item
      const productIds = [...new Set(itemsData?.map(i => i.product_id).filter(Boolean) || [])];
      let productDetails: Record<string, { brand: string | null; style: string | null }> = {};
      
      if (productIds.length > 0) {
        const { data: products } = await supabase
          .from("products")
          .select("id, brand, style")
          .in("id", productIds);
        
        if (products) {
          productDetails = products.reduce((acc, p) => {
            acc[p.id] = { brand: p.brand, style: p.style };
            return acc;
          }, {} as Record<string, { brand: string | null; style: string | null }>);
        }
      }

      const enrichedItems = (itemsData || []).map(item => ({
        ...item,
        brand: item.product_id ? productDetails[item.product_id]?.brand : null,
        style: item.product_id ? productDetails[item.product_id]?.style : null,
      }));

      setItems(enrichedItems);

      if (currentOrganization?.id && productIds.length > 0) {
        fetchProductSizeGroups(supabase, queryClient, currentOrganization.id, productIds as string[])
          .then(setSizeGroups)
          .catch(() => {
            /* no size groups: the size range comes from the ordered sizes */
          });
      }
    } catch (error) {
      console.error("Error fetching order:", error);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };
  fetchRef.current = () => void fetchOrderDetails();

  const shareOrder = async () => {
    if (!order) return;

    const itemsList = items.map(i => {
      const colorPart = (i as any).color ? ` - ${(i as any).color}` : '';
      return `• ${i.product_name}${colorPart} (${i.size}) x ${i.order_qty} = ₹${i.line_total.toLocaleString("en-IN")}`;
    }).join("\n");

    const message = `🛒 *Sales Order*\n\n` +
      `Order No: ${order.order_number}\n` +
      `Date: ${format(new Date(order.order_date), "dd MMM yyyy")}\n` +
      `Customer: ${order.customer_name}\n\n` +
      `*Items:*\n${itemsList}\n\n` +
      `*Total: ₹${order.net_amount.toLocaleString("en-IN")}*\n\n` +
      `Thank you!`;

    try {
      if (navigator.share) {
        await navigator.share({ title: order.order_number, text: message });
      } else {
        // The Android app has no share sheet for text: WhatsApp to the customer, or pick a chat.
        await sendWhatsApp(order.customer_phone || "", message, true, { anyContact: true });
      }
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return;
      await sendWhatsApp(order.customer_phone || "", message, true, { anyContact: true });
    }
  };

  const stage = order ? fieldOrderStage(order) : "pending";
  const stageNote =
    stage === "on_hold"
      ? "The shop has put this order on hold."
      : stage === "rejected"
        ? "The shop has rejected this order."
        : stage === "cancelled"
          ? "This order was cancelled by the shop."
          : stage === "confirmed"
            ? "The shop has accepted this order. It is pending in dispatch."
            : null;

  const totalQty = items.reduce((sum, item) => sum + item.order_qty, 0);
  const editBlock = salesmanOrderEditBlock(order, items, {
    userId: user?.id,
    isManager: organizationRole === "admin" || organizationRole === "manager",
    hasRight: hasSpecialPermission(SALESMAN_EDIT_ORDER_RIGHT),
  });

  if (loading) {
    return (
      <div className="space-y-4 p-4" style={{ paddingTop: `calc(${FIELD_SALES_SAFE_TOP} + 16px)` }}>
        <div className="flex items-center gap-3">
          <Skeleton className="h-10 w-10" />
          <Skeleton className="h-8 w-48" />
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="p-4 text-center" style={{ paddingTop: `calc(${FIELD_SALES_SAFE_TOP} + 48px)` }}>
        <p className="text-[15px] font-semibold text-slate-800">
          {loadFailed ? "Couldn't load this order" : "Order not found"}
        </p>
        {loadFailed && <p className="mt-1 text-sm text-slate-600">Check the internet and try again.</p>}
        <div className="mt-4 flex justify-center gap-2">
          <Button variant="outline" onClick={goBack}>
            Back to Orders
          </Button>
          {loadFailed && (
            <Button
              className="bg-orange-700 text-white hover:bg-orange-800"
              onClick={() => {
                setLoading(true);
                void fetchOrderDetails();
              }}
            >
              Retry
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-col bg-slate-50" data-testid="fs-order-view">
      {/* App bar */}
      <div
        className="sticky top-0 z-20 bg-gradient-to-r from-orange-700 to-orange-600 text-white shadow-sm"
        style={{ paddingTop: FIELD_SALES_SAFE_TOP }}
      >
        <div className="flex h-14 items-center gap-1 px-1.5">
          <button
            type="button"
            onClick={goBack}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full active:bg-white/20"
            aria-label="Back"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[17px] font-semibold leading-tight">{order.customer_name}</h1>
            <p className="truncate text-xs leading-tight text-white/80">
              {order.order_number} · {format(new Date(order.order_date), "dd MMM yyyy")}
              {order.status === "invoiced" && (order as { invoiced_sale_number?: string | null }).invoiced_sale_number
                ? ` · Bill ${(order as { invoiced_sale_number?: string | null }).invoiced_sale_number}`
                : ""}
            </p>
          </div>
          <span
            className={cn("mr-2 shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide", FIELD_ORDER_STAGE[stage].chip)}
            data-testid="fs-order-view-status"
          >
            {FIELD_ORDER_STAGE[stage].label}
          </span>
        </div>
      </div>

      {/* Order details (by article / colour / sizes) or the bill-style list; Print and PDF use the one on show. */}
      <div className="flex-1 p-3">
        {stageNote && (
          <div
            className={cn(
              "mb-2 rounded-xl px-3 py-2 text-[13px] font-semibold",
              stage === "confirmed" ? "bg-emerald-50 text-emerald-800" : stage === "on_hold" ? "bg-slate-100 text-slate-800" : "bg-red-50 text-red-700",
            )}
            data-testid="fs-order-stage-note"
          >
            {FIELD_ORDER_STAGE[stage].emoji} {stageNote}
          </div>
        )}
        <FieldOrderDispatchCard order={order} />
        <div className="mb-2 grid grid-cols-2 gap-1 rounded-xl bg-slate-200/70 p-1 text-[13px] font-semibold" role="tablist">
          {([
            ["details", "Order details"],
            ["bill", "Bill view"],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={view === key}
              onClick={() => setView(key)}
              className={cn(
                "h-9 rounded-lg",
                view === key ? "bg-white text-orange-700 shadow-sm" : "text-slate-600 active:bg-white/60",
              )}
              data-testid={`fs-order-view-${key}`}
            >
              {label}
            </button>
          ))}
        </div>
        {view === "details" ? (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <OrderDetailsPrint
              ref={printRef}
              compact
              companyName={settings?.business_name || currentOrganization?.name || ""}
              orderNumber={order.order_number}
              orderDate={new Date(order.order_date)}
              customerId={order.customer_phone}
              customerName={order.customer_name}
              deliveryDate={order.expected_delivery_date ? new Date(order.expected_delivery_date) : null}
              salesman={order.salesman}
              narration={order.notes}
              details={orderDetails}
            />
          </div>
        ) : (
        <div 
          ref={printRef} 
          className="overflow-hidden rounded-2xl border border-slate-200 bg-white text-black shadow-sm"
          style={{ fontSize: '10pt' }}
        >
          {/* Print Header */}
          <div className="text-center border-b border-gray-300 py-2 px-3">
            <p className="font-bold text-sm uppercase">{settings?.business_name || currentOrganization?.name}</p>
            <p className="text-xs text-gray-600">{settings?.address}</p>
          </div>

          {/* Order Info Row */}
          <div className="flex justify-between px-3 py-2 border-b border-gray-200 text-xs">
            <div>
              <p><strong>Customer:</strong> {order.customer_name}</p>
              {order.customer_address && <p className="text-gray-600 text-xs">{order.customer_address}</p>}
            </div>
            <div className="text-right">
              <p><strong>Date:</strong> {format(new Date(order.order_date), "dd/MM/yyyy")}</p>
              <p><strong>Order:</strong> {order.order_number}</p>
              {order.salesman && <p><strong>Salesman:</strong> {order.salesman}</p>}
            </div>
          </div>

          {/* Items Table - Compact, scroll-safe */}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-gray-100">
                  <th className="border border-gray-300 px-1 py-1 text-left w-6">#</th>
                  <th className="border border-gray-300 px-1 py-1 text-left">Item / Size</th>
                  <th className="border border-gray-300 px-1 py-1 text-center w-8">Qty</th>
                  <th className="border border-gray-300 px-1 py-1 text-right w-16">Amount</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, idx) => (
                  <tr key={item.id}>
                    <td className="border border-gray-300 px-1 py-0.5 text-center">{idx + 1}</td>
                    <td className="border border-gray-300 px-1 py-0.5">
                      <p className="font-medium">{item.product_name}</p>
                      <p className="text-gray-500 text-[9px]">Size: {item.size}{item.color ? ` | ${item.color}` : ""} | ₹{item.unit_price}</p>
                    </td>
                    <td className="border border-gray-300 px-1 py-0.5 text-center font-bold">{item.order_qty}</td>
                    <td className="border border-gray-300 px-1 py-0.5 text-right font-medium">₹{item.line_total.toLocaleString("en-IN")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Footer Totals with GST breakdown */}
          {(() => {
            const totalGST = items.reduce((sum, item) => {
              const gstPer = (item as any).gst_percent || 0;
              const taxable = item.line_total / (1 + gstPer / 100);
              return sum + (item.line_total - taxable);
            }, 0);
            return (
              <div className="px-3 py-2 border-t border-gray-300 text-xs">
                <div className="flex justify-between"><span>Total Qty:</span><span className="font-semibold">{totalQty} pcs</span></div>
                <div className="flex justify-between text-gray-500"><span>Taxable Value:</span><span>₹{(order.net_amount - totalGST).toFixed(2)}</span></div>
                <div className="flex justify-between text-gray-500"><span>GST (incl.):</span><span>₹{totalGST.toFixed(2)}</span></div>
                <div className="flex justify-between font-bold text-sm border-t border-gray-300 mt-1 pt-1">
                  <span>Grand Total</span><span>₹{order.net_amount.toLocaleString("en-IN")}</span>
                </div>
              </div>
            );
          })()}

          {/* Notes */}
          {order.notes && (
            <div className="px-3 py-1 border-t border-gray-200 text-xs">
              <strong>Notes:</strong> {order.notes}
            </div>
          )}
        </div>
        )}
        {view === "details" && Math.abs(orderDetails.totalAmount - order.net_amount) >= 1 ? (
          <p className="mt-2 px-1 text-xs text-slate-500" data-testid="fs-order-net-note">
            Order total with GST / discount: ₹{order.net_amount.toLocaleString("en-IN")} (Bill view shows the breakup).
          </p>
        ) : null}
      </div>

      {/* Edit: until the shop accepts or bills the order (SQL 110 checks the same). */}
      {editBlock === null ? (
        <div className="px-3 pb-2">
          <button
            type="button"
            onClick={() => navigate(`/salesman/order/${order.id}/edit`)}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-orange-300 bg-orange-50 text-[15px] font-semibold text-orange-800 active:bg-orange-100"
            data-testid="fs-order-edit"
          >
            <Pencil className="h-4 w-4" />
            Edit order (add / remove products)
          </button>
        </div>
      ) : null}

      {/* Actions, always on screen */}
      <div
        className="sticky bottom-0 z-20 flex gap-2 border-t border-slate-200 bg-white px-3 pt-2.5 shadow-[0_-4px_12px_rgba(15,23,42,0.06)]"
        style={{ paddingBottom: `calc(${FIELD_SALES_SAFE_BOTTOM} + 10px)` }}
      >
        {/* The Android app cannot print from the WebView: it saves the PDF instead. */}
        <button
          type="button"
          onClick={() => (nativeApp ? void sharePdf("save") : handlePrint())}
          disabled={nativeApp && savingPdf}
          className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white text-[15px] font-semibold text-slate-800 active:bg-slate-50 disabled:opacity-60"
          data-testid="fs-order-print"
        >
          {nativeApp ? <Download className="h-4 w-4" /> : <Printer className="h-4 w-4" />}
          {nativeApp ? "Save" : "Print"}
        </button>
        <button
          type="button"
          onClick={() => void sharePdf()}
          disabled={savingPdf}
          className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white text-[15px] font-semibold text-slate-800 active:bg-slate-50 disabled:opacity-60"
          data-testid="fs-order-pdf"
        >
          {savingPdf ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
          PDF
        </button>
        <button
          type="button"
          onClick={shareOrder}
          className="flex h-12 flex-[1.4] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-600 to-orange-700 text-[15px] font-bold text-white shadow-md shadow-orange-500/30 active:scale-[0.99]"
        >
          <Share2 className="h-4 w-4" />
          WhatsApp
        </button>
      </div>
    </div>
  );
};

export default SalesmanOrderView;
