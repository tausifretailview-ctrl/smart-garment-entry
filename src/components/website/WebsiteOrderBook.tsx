import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, ChevronDown, MessageCircle, Phone, Receipt, Share2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  INSIGHTS_SUB_TAB_LIST,
  INSIGHTS_SUB_TAB_TRIGGER,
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

const FILTERS: Array<{ id: OrderFilter; label: string }> = [
  { id: "new", label: "Approve payment" },
  { id: "contacted", label: "Approved" },
  { id: "converted", label: "Billed" },
  { id: "closed", label: "Cancelled" },
  { id: "all", label: "All" },
];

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

  const counts: Record<OrderFilter, number> = {
    new: all.filter((r) => r.status === "new").length,
    contacted: all.filter((r) => r.status === "contacted").length,
    converted: all.filter((r) => r.status === "converted").length,
    closed: all.filter((r) => r.status === "closed").length,
    all: all.length,
  };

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
    <div className={INSIGHTS_TAB_SHELL}>
      <Tabs value={filter} onValueChange={(v) => setFilter(v as OrderFilter)} className="flex flex-col flex-1 min-h-0 gap-2">
        <TabsList className={INSIGHTS_SUB_TAB_LIST}>
          {FILTERS.map(({ id, label }) => (
            <TabsTrigger key={id} value={id} className={INSIGHTS_SUB_TAB_TRIGGER}>
              {label} ({counts[id]})
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value={filter} className="mt-0 flex flex-1 min-h-0 flex-col focus-visible:outline-none">
          <InsightsPanel
            title="Website order book"
            subtitle="Orders placed on your website. Check the money in your bank, press Approve payment, then Make bill in POS or Sale Bill (the bill takes the stock out). Until then the pieces stay held on the website."
            className="flex-1 min-h-0"
            footer={
              <span className="text-xs text-muted-foreground">
                {rows.length} order{rows.length === 1 ? "" : "s"}
              </span>
            }
          >
            <Table className="w-full min-w-max">
              <InsightsTableHeader>
                <InsightsStaticTh label="Order date" />
                <InsightsStaticTh label="Customer" />
                <InsightsStaticTh label="Items" />
                <InsightsStaticTh label="Amount & payment" />
                <InsightsStaticTh label="Stock" />
                <InsightsStaticTh label="Status" />
                <InsightsStaticTh label="" />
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
                      <TableCell className={cn(INSIGHTS_BODY_CELL, "whitespace-nowrap text-xs text-slate-700")}>
                        {formatDateTimeDMY(row.created_at)}
                      </TableCell>
                      <TableCell className={cn(INSIGHTS_BODY_CELL, "max-w-[16rem]")}>
                        <div className="font-semibold text-slate-900">{row.customer_name}</div>
                        <div className="mt-0.5 flex flex-wrap gap-2">
                          <a className="inline-flex items-center text-xs text-primary" href={`tel:${row.customer_phone}`}>
                            <Phone className="mr-1 h-3 w-3" />
                            {row.customer_phone}
                          </a>
                          <a
                            className="inline-flex items-center text-xs text-emerald-700"
                            href={whatsappShareUrl(`Hi ${row.customer_name}`, row.customer_phone)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <MessageCircle className="mr-1 h-3 w-3" />
                            WhatsApp
                          </a>
                        </div>
                        {order.address ? (
                          <div className="mt-1 whitespace-normal text-xs text-slate-600">
                            {order.address}
                            {order.pincode ? ` · PIN ${order.pincode}` : ""}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className={cn(INSIGHTS_BODY_CELL, "text-xs text-slate-800")}>
                        {websiteOrderPieceRefs(row).length > 0 ? (
                          <div className="flex flex-col gap-1.5" data-testid="website-order-pieces">
                            {websiteOrderPieceRefs(row).map((ref, i) => {
                              const info = pieceInfo(ref);
                              const priceLine = order.lines[i];
                              const sizeColour = [info?.size && info.size !== "None" ? info.size : null, info?.color]
                                .filter(Boolean)
                                .join(" · ");
                              return (
                                <div key={`${ref.variantId ?? ref.barcode}-${i}`} className="flex items-start gap-2">
                                  {info?.imageUrl ? (
                                    <a href={info.imageUrl} target="_blank" rel="noreferrer" title="Open photo">
                                      <img
                                        src={info.imageUrl}
                                        alt={info.productName}
                                        loading="lazy"
                                        className="h-14 w-14 shrink-0 rounded border border-slate-200 bg-white object-cover"
                                      />
                                    </a>
                                  ) : (
                                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded border border-dashed border-slate-200 text-[10px] text-slate-400">
                                      {piecesQuery.isLoading ? "…" : "No photo"}
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <div className="font-medium text-slate-900">
                                      {info?.productName ?? priceLine?.text ?? "Product"}
                                      <span className="font-normal text-slate-500"> × {ref.qty}</span>
                                      {priceLine?.price && priceLine.qty === ref.qty ? (
                                        <span className="font-normal text-slate-500"> @ {priceLine.price}</span>
                                      ) : null}
                                    </div>
                                    {sizeColour ? <div className="text-slate-600">{sizeColour}</div> : null}
                                    <div className="font-mono text-[11px] text-slate-700">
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
                      <TableCell className={cn(INSIGHTS_BODY_CELL, "text-xs text-slate-700")}>
                        {order.total ? <div className="text-sm font-bold text-slate-900">{order.total}</div> : null}
                        {order.payment ? <div>{order.payment}</div> : null}
                        {order.paidNow ? <div className="text-emerald-700">Paid {order.paidNow}</div> : null}
                        {Number(row.online_paid_amount) > 0 ? (
                          <div className="font-semibold text-emerald-700">
                            Paid online ₹{Number(row.online_paid_amount).toLocaleString("en-IN")}
                            {row.online_payment_id ? (
                              <span className="ml-1 font-mono text-[10px] font-normal text-slate-500">{row.online_payment_id}</span>
                            ) : null}
                          </div>
                        ) : null}
                        {order.dueLater ? <div className="text-amber-700">Due {order.dueLater}</div> : null}
                        {order.utr ? <div className="font-mono">UTR {order.utr}</div> : null}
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
                              className="mt-1.5 h-7 border-emerald-200 px-2 text-[11px] text-emerald-700 hover:bg-emerald-50"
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
                      <TableCell className={INSIGHTS_BODY_CELL}>
                        <span className={cn("inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold", TONE[note.tone])}>
                          {note.text}
                        </span>
                      </TableCell>
                      <TableCell className={INSIGHTS_BODY_CELL}>
                        <select
                          aria-label="Order status"
                          className="h-9 rounded-md border border-slate-200 bg-white px-2 text-sm"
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
                      <TableCell className={INSIGHTS_BODY_CELL}>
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
                    <TableCell colSpan={7} className="px-3 py-10 text-center text-sm text-muted-foreground">
                      {ordersQuery.isLoading ? "Loading…" : "No website orders here."}
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </InsightsPanel>
        </TabsContent>
      </Tabs>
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
