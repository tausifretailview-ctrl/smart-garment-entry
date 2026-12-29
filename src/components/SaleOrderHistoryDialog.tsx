import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ArrowLeft, History } from "lucide-react";
import { ListSkeleton } from "@/components/ui/skeletons";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import {
  acceptanceWord,
  buildSaleOrderTimeline,
  fmtRupees,
  notesNameOrder,
  saleOrderStatusWord,
  type SaleOrderAuditRow,
  type SaleOrderBillRow,
  type SaleOrderHistoryOrder,
} from "@/lib/data/saleOrderHistory";

interface SaleOrderHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orderId: string | null | undefined;
  organizationId: string | null | undefined;
}

const fmtWhen = (ts: string) => {
  try {
    return format(new Date(ts), "dd-MMM hh:mm a");
  } catch {
    return ts;
  }
};

/** Sale Order history window (opened from the Order No on the Sale Order Dashboard). */
export function SaleOrderHistoryDialog({ open, onOpenChange, orderId, organizationId }: SaleOrderHistoryDialogProps) {
  const isMobile = useIsMobile();

  const { data, isLoading, isError } = useQuery({
    queryKey: ["sale-order-history", organizationId, orderId],
    enabled: open && !!orderId && !!organizationId,
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      const [orderRes, itemsRes, auditRes] = await Promise.all([
        supabase.from("sale_orders").select("*").eq("id", orderId!).eq("organization_id", organizationId!).maybeSingle(),
        supabase
          .from("sale_order_items")
          .select("id, product_name, size, color, order_qty, fulfilled_qty, pending_qty, unit_price, discount_percent, line_total")
          .eq("order_id", orderId!)
          .is("deleted_at", null)
          .order("created_at", { ascending: true }),
        supabase
          .from("audit_logs")
          .select("id, action, created_at, user_email, old_values, new_values")
          .eq("organization_id", organizationId!)
          .eq("entity_id", orderId!)
          .eq("entity_type", "sale_order")
          .order("created_at", { ascending: true })
          .limit(200),
      ]);
      if (orderRes.error) throw orderRes.error;
      if (itemsRes.error) throw itemsRes.error;
      const order = orderRes.data as (SaleOrderHistoryOrder & Record<string, unknown>) | null;
      if (!order) return null;

      // Bills made from this order: "Converted from Sale Order SO/…" in the bill notes, plus the linked bill.
      const orderNumber = String(order.order_number || "").trim();
      let bills: SaleOrderBillRow[] = [];
      if (orderNumber) {
        const { data: billRows } = await supabase
          .from("sales")
          .select("id, sale_number, net_amount, created_at, sale_date, notes, is_cancelled")
          .eq("organization_id", organizationId!)
          .is("deleted_at", null)
          .ilike("notes", /^\d+$/.test(orderNumber) ? `%Converted from Sale Order%${orderNumber}%` : `%${orderNumber}%`)
          .order("created_at", { ascending: true })
          .limit(50);
        bills = (billRows || []).filter((b) => notesNameOrder(b.notes, orderNumber));
      }
      const linkedId = (order as Record<string, unknown>).invoiced_sale_id as string | null | undefined;
      if (linkedId && !bills.some((b) => b.id === linkedId)) {
        const { data: linked } = await supabase
          .from("sales")
          .select("id, sale_number, net_amount, created_at, sale_date, is_cancelled")
          .eq("id", linkedId)
          .is("deleted_at", null)
          .maybeSingle();
        if (linked) bills.push(linked);
      }

      return {
        order,
        items: itemsRes.data || [],
        audit: (auditRes.error ? [] : auditRes.data || []) as SaleOrderAuditRow[],
        bills,
      };
    },
  });

  const timeline = useMemo(
    () => (data ? buildSaleOrderTimeline({ order: data.order, audit: data.audit, bills: data.bills }) : []),
    [data],
  );

  const order = data?.order as (SaleOrderHistoryOrder & Record<string, unknown>) | undefined;

  const renderBody = () => {
    if (isLoading) {
      return (
        <div className="space-y-4 py-2" aria-busy="true">
          <ListSkeleton items={1} showIcon={false} className="rounded-lg border bg-muted/30 p-3" />
          <ListSkeleton items={5} showIcon={false} />
        </div>
      );
    }
    if (isError || !order || !data) {
      return <p className="text-center text-muted-foreground py-12">Could not load order history.</p>;
    }
    const acceptance = order.acceptance_status as string | null | undefined;
    const totalQty = data.items.reduce((s, i) => s + (Number(i.order_qty) || 0), 0);
    const billedQty = data.items.reduce((s, i) => s + (Number(i.fulfilled_qty) || 0), 0);

    return (
      <div className="space-y-4">
        <div className="rounded-lg border bg-muted/30 p-3 text-sm space-y-1">
          <p>
            <span className="text-muted-foreground">Customer:</span>{" "}
            <span className="font-medium">{String(order.customer_name || "-")}</span>
          </p>
          <p>
            <span className="text-muted-foreground">Order time:</span>{" "}
            <span className="font-medium tabular-nums">{format(new Date(order.created_at), "dd/MM/yyyy hh:mm a")}</span>
            {order.updated_at && Math.abs(new Date(String(order.updated_at)).getTime() - new Date(order.created_at).getTime()) > 60_000 ? (
              <>
                <span className="text-muted-foreground mx-2">|</span>
                <span className="text-muted-foreground">Last change:</span>{" "}
                <span className="font-medium tabular-nums">{format(new Date(String(order.updated_at)), "dd/MM/yyyy hh:mm a")}</span>
              </>
            ) : null}
          </p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              <span className="text-muted-foreground">Amount:</span>{" "}
              <span className="font-semibold">{fmtRupees(order.net_amount)}</span>
            </span>
            <span className="text-muted-foreground">|</span>
            <span>
              <span className="text-muted-foreground">Billed:</span>{" "}
              <span className="font-medium tabular-nums">{billedQty} / {totalQty}</span>
            </span>
            <span className="text-muted-foreground">|</span>
            <Badge variant="secondary" className="text-xs h-5">{saleOrderStatusWord(order.status)}</Badge>
            {acceptance ? (
              <Badge
                variant="outline"
                className={cn(
                  "text-xs h-5",
                  acceptance === "accepted" && "border-green-300 text-green-700",
                  acceptance === "hold" && "border-amber-300 text-amber-700",
                  acceptance === "rejected" && "border-red-300 text-red-700",
                )}
              >
                {acceptanceWord(acceptance)}
              </Badge>
            ) : null}
          </p>
        </div>

        <Tabs defaultValue="history" className="w-full">
          <TabsList className="w-full grid grid-cols-2 h-9 mb-3">
            <TabsTrigger value="history" className="text-xs px-1">History</TabsTrigger>
            <TabsTrigger value="products" className="text-xs px-1">Products</TabsTrigger>
          </TabsList>

          <TabsContent value="history" className="mt-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-3">Timeline</p>
            {timeline.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">No events recorded.</p>
            ) : (
              <div data-testid="sale-order-history-timeline">
                {timeline.map((entry, idx) => (
                  <div key={entry.id} className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <span className="text-lg leading-none" aria-hidden>{entry.icon}</span>
                      {idx < timeline.length - 1 && <div className="w-px flex-1 bg-border min-h-[1.5rem] my-1" />}
                    </div>
                    <div className="pb-4 flex-1 min-w-0">
                      <p className="text-sm font-semibold text-foreground">
                        <span className="text-muted-foreground font-normal tabular-nums">{fmtWhen(entry.timestamp)}</span>{" "}
                        {entry.title}
                      </p>
                      {entry.lines.map((line, i) => (
                        <p key={i} className="text-xs text-muted-foreground mt-0.5 pl-0.5">{line}</p>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {data.audit.length === 0 ? (
              <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                Edits, Accept / Hold and status changes are recorded from the day the Sale Order history SQL was run.
              </p>
            ) : null}
          </TabsContent>

          <TabsContent value="products" className="mt-0">
            {data.items.length > 0 ? (
              <div className="border rounded-lg overflow-hidden overflow-x-auto">
                <table className="w-full text-xs min-w-[420px]">
                  <thead>
                    <tr className="bg-muted/50 border-b">
                      <th className="p-2 text-left font-medium">#</th>
                      <th className="p-2 text-left font-medium">Product</th>
                      <th className="p-2 text-left font-medium">Size</th>
                      <th className="p-2 text-right font-medium">Qty</th>
                      <th className="p-2 text-right font-medium">Billed</th>
                      <th className="p-2 text-right font-medium">Price</th>
                      <th className="p-2 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((item, i) => (
                      <tr key={item.id} className="border-b last:border-b-0">
                        <td className="p-2 text-muted-foreground">{i + 1}</td>
                        <td className="p-2">
                          <div className="font-medium">{item.product_name}</div>
                          {item.color ? <div className="text-[10px] text-muted-foreground">{item.color}</div> : null}
                        </td>
                        <td className="p-2">{item.size || "-"}</td>
                        <td className="p-2 text-right">{item.order_qty}</td>
                        <td className="p-2 text-right">{item.fulfilled_qty ?? 0}</td>
                        <td className="p-2 text-right">{fmtRupees(item.unit_price)}</td>
                        <td className="p-2 text-right font-medium">{fmtRupees(item.line_total)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-muted/30 font-medium">
                      <td colSpan={3} className="p-2 text-right">Total</td>
                      <td className="p-2 text-right">{totalQty}</td>
                      <td className="p-2 text-right">{billedQty}</td>
                      <td className="p-2" />
                      <td className="p-2 text-right">{fmtRupees(data.items.reduce((s, i) => s + (Number(i.line_total) || 0), 0))}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <p className="text-center text-muted-foreground py-8 text-sm">No products on this order</p>
            )}
          </TabsContent>
        </Tabs>
      </div>
    );
  };

  const titleText = order?.order_number ? `Order ${order.order_number} — History` : "Sale Order History";

  if (isMobile) {
    return (
      <div
        className={cn(
          "fixed inset-0 z-50 bg-background flex flex-col transition-transform duration-300 ease-in-out",
          open ? "translate-x-0" : "translate-x-full pointer-events-none",
        )}
      >
        <div className="sticky top-0 z-10 bg-background/95 backdrop-blur-md border-b px-3 py-3 flex items-center gap-3 flex-shrink-0">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="w-9 h-9 rounded-xl bg-muted flex items-center justify-center active:scale-90 transition-all touch-manipulation"
            aria-label="Back"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-semibold truncate">{titleText}</h2>
            <p className="text-[11px] text-muted-foreground">Every change with its time</p>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4">{open ? renderBody() : null}</div>
      </div>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg w-[95vw] h-[92vh] max-h-[92vh] overflow-hidden flex flex-col p-0" data-testid="sale-order-history-dialog">
        <div className="h-1 w-full bg-gradient-to-r from-primary via-blue-500 to-accent rounded-t-lg flex-shrink-0" />
        <div className="p-4 pb-0 flex-shrink-0">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2.5 text-lg font-bold tracking-tight">
              <div className="h-9 w-9 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                <History className="h-4 w-4 text-primary" />
              </div>
              <div className="min-w-0">
                <div className="truncate">{titleText}</div>
                <DialogDescription className="text-xs font-normal mt-0.5">
                  Created, edited, accepted, dispatched and billed, with time and user
                </DialogDescription>
              </div>
            </DialogTitle>
          </DialogHeader>
        </div>
        <ScrollArea className="flex-1 min-h-0 px-4 pb-4">
          <div className="pr-3">{renderBody()}</div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
