import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, ChevronDown, Clock, ListOrdered, MessageCircle, Phone, Receipt, Share2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { DashboardStatTile, dashboardStatGridClass, type DashboardStatTone } from "@/components/dashboard/DashboardStatTile";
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
  INSIGHTS_BODY_CELL,
  INSIGHTS_BODY_ROW,
  INSIGHTS_TAB_SHELL,
  InsightsPanel,
  InsightsStaticTh,
  InsightsTableHeader,
} from "@/components/business-insights/insightsLayout";
import { supabase } from "@/integrations/supabase/client";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useOrganization } from "@/contexts/OrganizationContext";
import { STALE_LIVE } from "@/lib/queryStaleTimes";
import { whatsappShareUrl } from "@/lib/storefrontShare";
import {
  POS_WEBSITE_ENQUIRY_PARAM,
  SALE_BILL_WEBSITE_ORDER_STATE,
  readWebsiteBillScreen,
  writeWebsiteBillScreen,
  type WebsiteBillScreen,
} from "@/lib/websiteEnquiryBill";
import { WEBSITE_HELD_STOCK_QUERY_HEAD } from "@/lib/websiteHeldStock";
import { fetchWebsiteOrderPieces, type WebsiteOrderPieceInfo } from "@/lib/websiteOrderBookIo";
import {
  ORDER_STATUS_LABEL,
  STORE_ORDER_PREFIX,
  orderHoldsStock,
  orderNeedsApproval,
  orderReadyToBill,
  orderStockNote,
  parseWebsiteOrderMessage,
  websiteOrderCustomerPaymentText,
  websiteOrderPieceRefs,
  websiteOrderPaymentShareText,
} from "@/lib/websiteOrderBook";
import { formatDateTimeDMY } from "@/lib/dateDisplay";
import { cn } from "@/lib/utils";
import type { WebsiteEnquiry, WebsiteEnquiryStatus } from "@/lib/websiteTypes";

type OrderFilter = "new" | "contacted" | "converted" | "closed" | "all";

// Summary tiles that filter the list, like the Sale Order Dashboard (Tausif, 22 Dec 2026).
const FILTERS: Array<{ id: OrderFilter; label: string; hint: string; tone: DashboardStatTone; icon: typeof Clock }> = [
  { id: "new", label: "Approve payment", hint: "Booked: check the money, then approve", tone: "amber", icon: Clock },
  { id: "contacted", label: "Approved", hint: "Payment approved: ready to make the bill", tone: "blue", icon: BadgeCheck },
  { id: "converted", label: "Billed", hint: "Bill made: stock taken out", tone: "emerald", icon: Receipt },
  { id: "closed", label: "Cancelled", hint: "Cancelled: held pieces are free again", tone: "red", icon: XCircle },
  { id: "all", label: "All orders", hint: "Every website order", tone: "slate", icon: ListOrdered },
];

/** Soft status pill per order status (same style as the Sale Order stage badges). */
const STATUS_PILL: Record<WebsiteEnquiryStatus, string> = {
  new: "bg-amber-100 text-amber-800 ring-amber-200",
  contacted: "bg-blue-100 text-blue-800 ring-blue-200",
  converted: "bg-emerald-100 text-emerald-800 ring-emerald-200",
  closed: "bg-red-100 text-red-700 ring-red-200",
};

/** "₹3,300" → 3300 (0 when the text has no number). */
const rupees = (text: string | null | undefined): number => {
  const n = Number(String(text ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

const ORDER_STATUSES: WebsiteEnquiryStatus[] = ["new", "contacted", "converted", "closed"];

const TONE: Record<"amber" | "slate" | "emerald", string> = {
  amber: "bg-amber-50 text-amber-800",
  slate: "bg-slate-100 text-slate-600",
  emerald: "bg-emerald-50 text-emerald-800",
};

/**
 * Website → Order Book: orders the shopper placed and paid for on the website. Each open order
 * holds its stock on the website (SQL 190). The shop first checks the money in its bank and
 * presses Approve payment; only an approved order can be billed (Make bill → POS or Sale Bill), and the saved
 * bill takes the stock out and marks the order Billed. Cancel frees the held stock.
 */
export function WebsiteOrderBook({ orgId }: { orgId?: string }) {
  const queryClient = useQueryClient();
  const { orgNavigate } = useOrgNavigation();
  const { currentOrganization } = useOrganization();
  const shopName = currentOrganization?.name || null;
  const [filter, setFilter] = useState<OrderFilter>("new");
  const [toCancel, setToCancel] = useState<WebsiteEnquiry | null>(null);
  const [toApprove, setToApprove] = useState<WebsiteEnquiry | null>(null);
  const [saving, setSaving] = useState(false);

  const ordersQuery = useQuery({
    queryKey: ["website_enquiries", orgId, "order-book"],
    enabled: !!orgId,
    staleTime: STALE_LIVE,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("website_enquiries" as never)
        .select("*")
        .eq("organization_id", orgId!)
        .like("message", `${STORE_ORDER_PREFIX}%`)
        // "Place order & pay" not paid yet (SQL 230): not an order until the gateway confirms.
        .neq("status", "awaiting_payment")
        .order("created_at", { ascending: false })
        .limit(300);
      if (error) throw error;
      return (data || []) as unknown as WebsiteEnquiry[];
    },
  });

  const all = ordersQuery.data ?? [];
  const rows = all.filter((row) => (filter === "all" ? true : row.status === filter));
  // Photo + barcode of each ordered size, to check the piece before billing (21 Dec 2026).
  const pieceRefs = rows.flatMap((row) => websiteOrderPieceRefs(row));
  const pieceVariantIds = [...new Set(pieceRefs.map((p) => p.variantId).filter((v): v is string => !!v))].sort();
  const pieceBarcodes = [...new Set(pieceRefs.filter((p) => !p.variantId).map((p) => p.barcode).filter((b): b is string => !!b))].sort();
  const piecesQuery = useQuery({
    queryKey: ["website_enquiries", orgId, "order-book-pieces", pieceVariantIds.join(","), pieceBarcodes.join(",")],
    enabled: !!orgId && (pieceVariantIds.length > 0 || pieceBarcodes.length > 0),
    staleTime: 5 * 60_000,
    queryFn: () => fetchWebsiteOrderPieces(orgId!, pieceVariantIds, pieceBarcodes),
  });
  const pieceInfo = (ref: { variantId: string | null; barcode: string | null }): WebsiteOrderPieceInfo | null =>
    (ref.variantId ? piecesQuery.data?.byVariant.get(ref.variantId) : ref.barcode ? piecesQuery.data?.byBarcode.get(ref.barcode) : null) ??
    null;

  const inFilter = (id: OrderFilter) => (id === "all" ? all : all.filter((r) => r.status === id));
  const counts = Object.fromEntries(FILTERS.map(({ id }) => [id, inFilter(id).length])) as Record<OrderFilter, number>;
  const amounts = Object.fromEntries(
    FILTERS.map(({ id }) => [id, inFilter(id).reduce((sum, r) => sum + rupees(parseWebsiteOrderMessage(r.message).total), 0)]),
  ) as Record<OrderFilter, number>;

  const setStatus = async (row: WebsiteEnquiry, status: WebsiteEnquiryStatus) => {
    setSaving(true);
    const { data, error } = await supabase
      .from("website_enquiries" as never)
      .update({ status } as never)
      .eq("id", row.id)
      .eq("organization_id", orgId!)
      .select("id");
    setSaving(false);
    if (error || !data || (data as unknown[]).length === 0) {
      toast.error(error?.message || "Could not update. Only admin or manager logins can change orders.");
      return false;
    }
    toast.success(
      status === "closed"
        ? "Order cancelled. Its stock is free again."
        : status === "contacted"
          ? "Payment approved. Make the bill to take the stock out."
          : `Order set to ${ORDER_STATUS_LABEL[status]}`,
    );
    void queryClient.invalidateQueries({ queryKey: ["website_enquiries", orgId] });
    // Size Stock / Stock Report / POS warning: held pieces change with the order's status.
    void queryClient.invalidateQueries({ queryKey: [WEBSITE_HELD_STOCK_QUERY_HEAD, orgId] });
    return true;
  };

  // Make bill opens POS or Sale Bill (Tausif, 21 Dec 2026: wholesale shops bill in Sale Bill).
  // The last one used is remembered, so "Approve & make bill" opens the same screen.
  const [billScreen, setBillScreen] = useState<WebsiteBillScreen>(() => readWebsiteBillScreen(orgId));
  const makeBill = (row: WebsiteEnquiry, screen: WebsiteBillScreen = billScreen) => {
    setBillScreen(screen);
    writeWebsiteBillScreen(orgId, screen);
    if (screen === "sale-bill") orgNavigate("/sales-invoice", { state: { [SALE_BILL_WEBSITE_ORDER_STATE]: row.id } });
    else orgNavigate(`/pos-sales?${POS_WEBSITE_ENQUIRY_PARAM}=${row.id}`);
  };

  const approvePayment = async (row: WebsiteEnquiry, thenBill: boolean) => {
    const ok = await setStatus(row, "contacted");
    if (!ok) return;
    setToApprove(null);
    if (thenBill) makeBill(row);
  };

  const openWhatsApp = (text: string, phone?: string | null) => {
    window.open(whatsappShareUrl(text, phone), "_blank", "noopener,noreferrer");
  };

  const shareRow = (row: WebsiteEnquiry) => ({ ...row, orderDate: formatDateTimeDMY(row.created_at) });

  const approveText = (row: WebsiteEnquiry) => {
    const order = parseWebsiteOrderMessage(row.message);
    const amount = order.paidNow || order.total;
    return `${row.customer_name} (${row.customer_phone})${amount ? ` paid ${amount}` : ""}${
      order.payment ? ` · ${order.payment.replace(/\s*\(not checked[^)]*\)\s*$/i, "")}` : ""
    }${order.utr ? ` · UTR ${order.utr}` : ""}. Approve only after you see this money in your bank or UPI app. After approval you can make the bill, and the bill takes the pieces out of stock.`;
  };

  return (
    <div className={cn(INSIGHTS_TAB_SHELL, "gap-[6px]")}>
      <div className={dashboardStatGridClass(5)} role="tablist" aria-label="Order status">
        {FILTERS.map(({ id, label, hint, tone, icon }) => (
          <DashboardStatTile
            key={id}
            label={label}
            value={counts[id]}
            sub={amounts[id] > 0 ? inr(amounts[id]) : "₹0"}
            hint={hint}
            icon={icon}
            tone={tone}
            active={filter === id}
            onClick={() => setFilter(id)}
            data-testid={`website-order-filter-${id}`}
          />
        ))}
      </div>
      <div className="flex flex-1 min-h-0 flex-col">
          <InsightsPanel
            title={`Website order book · ${FILTERS.find((f) => f.id === filter)?.label ?? ""}`}
            subtitle="Orders placed on your website. Check the money in your bank, press Approve payment, then Make bill in POS or Sale Bill (the bill takes the stock out). Until then the pieces stay held on the website."
            className="flex-1 min-h-0"
            footer={
              <span className="text-[13px] text-slate-600">
                {rows.length} order{rows.length === 1 ? "" : "s"}
                {amounts[filter] > 0 ? <span className="font-semibold text-slate-800"> · {inr(amounts[filter])}</span> : null}
              </span>
            }
          >
            <Table className="w-full min-w-max erp-desktop-table">
              <InsightsTableHeader>
                <InsightsStaticTh label="Order date" className="w-[120px]" />
                <InsightsStaticTh label="Customer" />
                <InsightsStaticTh label="Items" />
                <InsightsStaticTh label="Amount & payment" />
                <InsightsStaticTh label="Status" />
                <InsightsStaticTh label="Actions" />
              </InsightsTableHeader>
              <TableBody>
                {rows.map((row) => {
                  const order = parseWebsiteOrderMessage(row.message);
                  const note = orderStockNote(row);
                  const open = orderHoldsStock(row.status);
                  const needsApproval = orderNeedsApproval(row.status);
                  const readyToBill = orderReadyToBill(row.status);
                  return (
                    <TableRow key={row.id} className={cn(INSIGHTS_BODY_ROW, "align-top")} data-testid="website-order-row">
                      <TableCell className={cn(INSIGHTS_BODY_CELL, "!align-top whitespace-nowrap text-slate-800")}>
                        {(() => {
                          const [day, ...time] = formatDateTimeDMY(row.created_at).split(" ");
                          return (
                            <>
                              <div className="text-[15px] font-semibold tabular-nums">{day}</div>
                              <div className="text-[13px] text-slate-500 tabular-nums">{time.join(" ")}</div>
                            </>
                          );
                        })()}
                      </TableCell>
                      <TableCell className={cn(INSIGHTS_BODY_CELL, "!align-top max-w-[18rem]")}>
                        <div className="text-[15px] font-bold text-slate-900">{row.customer_name}</div>
                        <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                          <a className="inline-flex items-center text-[13px] font-medium text-blue-700" href={`tel:${row.customer_phone}`}>
                            <Phone className="mr-1 h-3 w-3" />
                            {row.customer_phone}
                          </a>
                          <a
                            className="inline-flex items-center text-[13px] font-medium text-emerald-700"
                            href={whatsappShareUrl(`Hi ${row.customer_name}`, row.customer_phone)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <MessageCircle className="mr-1 h-3 w-3" />
                            WhatsApp
                          </a>
                        </div>
                        {order.address ? (
                          <div className="mt-1 whitespace-normal text-[13px] leading-snug text-slate-600">
                            {order.address}
                            {order.pincode ? ` · PIN ${order.pincode}` : ""}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className={cn(INSIGHTS_BODY_CELL, "!align-top text-[13px] text-slate-800")}>
                        {websiteOrderPieceRefs(row).length > 0 ? (
                          <div className="flex flex-col gap-2" data-testid="website-order-pieces">
                            {websiteOrderPieceRefs(row).map((ref, i) => {
                              const info = pieceInfo(ref);
                              const priceLine = order.lines[i];
                              const sizeColour = [info?.size && info.size !== "None" ? info.size : null, info?.color]
                                .filter(Boolean)
                                .join(" · ");
                              return (
                                <div key={`${ref.variantId ?? ref.barcode}-${i}`} className="flex items-start gap-2">
                                  <OrderPiecePhoto
                                    urls={info?.imageUrls ?? []}
                                    alt={info?.productName ?? "Product"}
                                    loading={piecesQuery.isLoading}
                                  />
                                  <div className="min-w-0">
                                    <div className="text-[15px] font-semibold text-slate-900">
                                      {info?.productName ?? priceLine?.text ?? "Product"}
                                      <span className="font-normal text-slate-500"> × {ref.qty}</span>
                                      {priceLine?.price && priceLine.qty === ref.qty ? (
                                        <span className="font-normal text-slate-500"> @ {priceLine.price}</span>
                                      ) : null}
                                    </div>
                                    {sizeColour ? <div className="font-medium text-slate-700">{sizeColour}</div> : null}
                                    <div className="font-mono text-[12px] text-slate-600">
                                      Barcode {info?.barcode || ref.barcode || "—"}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : order.lines.length > 0
                          ? order.lines.map((line, i) => (
                              <div key={i} className="whitespace-nowrap">
                                <span className="font-medium">{line.text}</span>
                                <span className="text-slate-500"> × {line.qty}</span>
                                {line.price ? <span className="text-slate-500"> @ {line.price}</span> : null}
                              </div>
                            ))
                          : "—"}
                      </TableCell>
                      <TableCell className={cn(INSIGHTS_BODY_CELL, "!align-top text-[13px] text-slate-700")}>
                        {order.total ? <div className="text-[17px] font-bold tabular-nums text-slate-900">{order.total}</div> : null}
                        {order.payment ? <div>{order.payment}</div> : null}
                        {order.paidNow ? <div className="font-semibold text-emerald-700">Paid {order.paidNow}</div> : null}
                        {Number(row.online_paid_amount) > 0 ? (
                          <div className="font-semibold text-emerald-700">
                            Paid online ₹{Number(row.online_paid_amount).toLocaleString("en-IN")}
                            {row.online_payment_id ? (
                              <span className="ml-1 font-mono text-[10px] font-normal text-slate-500">{row.online_payment_id}</span>
                            ) : null}
                          </div>
                        ) : null}
                        {order.dueLater ? <div className="text-amber-700">Due {order.dueLater}</div> : null}
                        {order.utr ? <div className="font-mono text-[12px]">UTR {order.utr}</div> : null}
                        {order.savings.map((s) => (
                          <div key={s} className="text-slate-500">
                            {s}
                          </div>
                        ))}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="mt-1.5 h-7 border-emerald-200 px-2 text-[12px] font-semibold text-emerald-700 hover:bg-emerald-50"
                              title="Share this order's payment details on WhatsApp"
                              data-testid="website-order-share-payment"
                            >
                              <Share2 className="mr-1 h-3 w-3" />
                              Share payment
                              <ChevronDown className="ml-1 h-3 w-3" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="start">
                            <DropdownMenuItem
                              onSelect={() => openWhatsApp(websiteOrderCustomerPaymentText(shareRow(row), shopName), row.customer_phone)}
                            >
                              <MessageCircle className="mr-2 h-4 w-4 text-emerald-600" />
                              Send to customer on WhatsApp
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => openWhatsApp(websiteOrderPaymentShareText(shareRow(row), shopName))}>
                              <Share2 className="mr-2 h-4 w-4 text-emerald-600" />
                              Share on WhatsApp (pick any chat)
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                      <TableCell className={cn(INSIGHTS_BODY_CELL, "!align-top w-[210px]")}>
                        <span
                          className={cn(
                            "inline-flex min-w-[96px] justify-center rounded-full px-2.5 py-0.5 text-[12px] font-bold ring-1 ring-inset",
                            STATUS_PILL[row.status] ?? STATUS_PILL.new,
                          )}
                          data-testid="website-order-status-pill"
                        >
                          {ORDER_STATUS_LABEL[row.status] ?? row.status}
                        </span>
                        <div className={cn("mt-1.5 w-fit max-w-[190px] rounded px-1.5 py-0.5 text-[12px] font-semibold leading-4", TONE[note.tone])}>
                          {note.text}
                        </div>
                        <select
                          aria-label="Order status"
                          title="Change status"
                          className="mt-1.5 h-8 w-full max-w-[190px] rounded-md border border-slate-200 bg-white px-2 text-[13px]"
                          value={row.status}
                          disabled={saving}
                          onChange={(e) => void setStatus(row, e.target.value as WebsiteEnquiryStatus)}
                        >
                          {ORDER_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {ORDER_STATUS_LABEL[s]}
                            </option>
                          ))}
                        </select>
                      </TableCell>
                      <TableCell className={cn(INSIGHTS_BODY_CELL, "!align-top")}>
                        {open ? (
                          <div className="flex flex-col gap-1.5">
                            {needsApproval ? (
                              <Button
                                type="button"
                                size="sm"
                                className="h-8 bg-emerald-600 px-2 text-xs text-white hover:bg-emerald-700"
                                title="Press after you see the money in your bank. Then you can make the bill."
                                disabled={saving}
                                onClick={() => setToApprove(row)}
                                data-testid="website-order-approve"
                              >
                                <BadgeCheck className="mr-1 h-3.5 w-3.5" />
                                Approve payment
                              </Button>
                            ) : null}
                            {readyToBill ? (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    type="button"
                                    size="sm"
                                    className="h-8 px-2 text-xs"
                                    title="Open POS or Sale Bill with this customer and the ordered pieces. Saving the bill takes the stock out and marks the order Billed."
                                    data-testid="website-order-make-bill"
                                  >
                                    <Receipt className="mr-1 h-3.5 w-3.5" />
                                    Make bill
                                    <ChevronDown className="ml-1 h-3.5 w-3.5" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem onSelect={() => makeBill(row, "pos")}>
                                    In POS{billScreen === "pos" ? " (last used)" : ""}
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => makeBill(row, "sale-bill")}>
                                    In Sale Bill{billScreen === "sale-bill" ? " (last used)" : ""}
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            ) : null}
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-8 px-2 text-xs text-destructive"
                              onClick={() => setToCancel(row)}
                            >
                              <XCircle className="mr-1 h-3.5 w-3.5" />
                              Cancel order
                            </Button>
                          </div>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  );
                })}
                {rows.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={6} className="text-center text-[15px] text-muted-foreground">
                      <div className="px-3 py-10">{ordersQuery.isLoading ? "Loading…" : "No website orders here."}</div>
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </InsightsPanel>
      </div>
      <AlertDialog open={!!toApprove} onOpenChange={(open) => (!open && !saving ? setToApprove(null) : undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Payment received for this order?</AlertDialogTitle>
            <AlertDialogDescription>{toApprove ? approveText(toApprove) : null}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Not yet</AlertDialogCancel>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => toApprove && void approvePayment(toApprove, false)}
            >
              Approve
            </Button>
            <AlertDialogAction
              className="bg-emerald-600 text-white hover:bg-emerald-700"
              disabled={saving}
              onClick={(e) => {
                e.preventDefault();
                if (toApprove) void approvePayment(toApprove, true);
              }}
            >
              Approve &amp; bill in {billScreen === "sale-bill" ? "Sale Bill" : "POS"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!toCancel} onOpenChange={(open) => (!open && !saving ? setToCancel(null) : undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel this website order?</AlertDialogTitle>
            <AlertDialogDescription>
              {toCancel
                ? `${toCancel.customer_name} (${toCancel.customer_phone}). The pieces held for this order go back on sale on the website. Refund any payment to the customer yourself.`
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Keep order</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={saving}
              onClick={(e) => {
                e.preventDefault();
                if (toCancel) void setStatus(toCancel, "closed").then((ok) => ok && setToCancel(null));
              }}
            >
              Cancel order
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/**
 * Photo of an ordered size. Tries each photo in turn (colour photo, website photo, main photo)
 * so one broken link does not leave "No photo" (Tausif, 22 Dec 2026). Click opens it full size.
 */
function OrderPiecePhoto({ urls, alt, loading }: { urls: string[]; alt: string; loading: boolean }) {
  const [failed, setFailed] = useState(0);
  const url = urls[failed];
  if (!url) {
    return (
      <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50 text-[11px] text-slate-400">
        {loading ? "…" : "No photo"}
      </div>
    );
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" title="Open photo" className="shrink-0">
      <img
        src={url}
        alt={alt}
        loading="lazy"
        onError={() => setFailed((n) => n + 1)}
        className="h-16 w-16 rounded-md border border-slate-200 bg-white object-cover"
        data-testid="website-order-piece-photo"
      />
    </a>
  );
}
