import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, Factory, Loader2, ShoppingCart, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { cn } from "@/lib/utils";
import {
  buildPoDrafts,
  buildPurchaseOrderState,
  draftTotals,
  moveToSupplier,
  saleOrderNote,
  type PoDraftSupplier,
  type ProductPendingGroup,
  type SupplierContact,
} from "@/lib/data/pendingOrderItems";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string | null | undefined;
  items: ProductPendingGroup[];
  orderDate: string;
  /** Opens Purchase Order Entry with this state (same path as the Reorder List). */
  onOpenPurchaseOrder: (orderData: ReturnType<typeof buildPurchaseOrderState>) => void;
};

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

function SupplierPicker({
  suppliers,
  label,
  warn,
  onPick,
  testId,
}: {
  suppliers: SupplierContact[];
  label: string;
  warn?: boolean;
  onPick: (s: SupplierContact) => void;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid={testId}
          className={cn(
            "h-8 px-2.5 text-[13px] font-semibold",
            warn ? "border-orange-400 bg-white text-orange-800 hover:bg-orange-50" : "border-slate-300 text-slate-700",
          )}
        >
          {label} ▾
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-0" align="end">
        <Command>
          <CommandInput placeholder="Search supplier…" />
          <CommandList>
            <CommandEmpty>No supplier found. Add it in Supplier Master.</CommandEmpty>
            <CommandGroup>
              {suppliers.map((s) => (
                <CommandItem
                  key={s.id}
                  value={`${s.supplier_name} ${s.phone ?? ""} ${s.id}`}
                  onSelect={() => {
                    onPick(s);
                    setOpen(false);
                  }}
                >
                  <span className="truncate font-medium">{s.supplier_name}</span>
                  {s.phone ? <span className="ml-auto pl-2 text-xs text-muted-foreground">{s.phone}</span> : null}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Pending Order Items → Make Purchase Order: ticked items in one card per supplier (last purchase
 * bill of the item). PO qty can be changed, items or whole cards moved to another supplier, and
 * each card opens Purchase Order Entry already filled; the user checks and saves it there.
 */
export function MakePurchaseOrderDialog({ open, onOpenChange, organizationId, items, orderDate, onOpenPurchaseOrder }: Props) {
  const [drafts, setDrafts] = useState<PoDraftSupplier[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierContact[]>([]);
  const [loadingSuppliers, setLoadingSuppliers] = useState(false);

  useEffect(() => {
    if (open) setDrafts(buildPoDrafts(items));
  }, [open, items]);

  useEffect(() => {
    if (!open || !organizationId) return;
    let cancelled = false;
    setLoadingSuppliers(true);
    void (async () => {
      const { data, error } = await supabase
        .from("suppliers")
        .select("id, supplier_name, phone, email, address, gst_number")
        .eq("organization_id", organizationId)
        .is("deleted_at", null)
        .order("supplier_name")
        .limit(2000);
      if (cancelled) return;
      setLoadingSuppliers(false);
      if (error) {
        toast.error("Could not load suppliers");
        return;
      }
      setSuppliers((data ?? []) as SupplierContact[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, organizationId]);

  const supplierById = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers]);
  const all = useMemo(() => {
    let qty = 0;
    let amount = 0;
    const orders: string[] = [];
    for (const d of drafts) {
      const t = draftTotals(d);
      qty += t.qty;
      amount += t.amount;
      for (const l of d.lines) orders.push(...l.orderNumbers);
    }
    return { qty, amount, note: saleOrderNote(orders) };
  }, [drafts]);

  const setQty = (draftKey: string, itemKey: string, value: string) => {
    const n = Math.max(0, Number(value.replace(/[^0-9.]/g, "")) || 0);
    setDrafts((prev) =>
      prev.map((d) => (d.key !== draftKey ? d : { ...d, lines: d.lines.map((l) => (l.itemKey === itemKey ? { ...l, qty: n } : l)) })),
    );
  };

  const removeLine = (draftKey: string, itemKey: string) => {
    setDrafts((prev) =>
      prev
        .map((d) => (d.key !== draftKey ? d : { ...d, lines: d.lines.filter((l) => l.itemKey !== itemKey) }))
        .filter((d) => d.lines.length > 0),
    );
  };

  const openDraft = (d: PoDraftSupplier) => {
    if (!d.supplierId) {
      toast.error("Pick a supplier for these items first");
      return;
    }
    if (draftTotals(d).items === 0) {
      toast.error("Set a PO qty above 0 first");
      return;
    }
    onOpenPurchaseOrder(buildPurchaseOrderState(d, supplierById.get(d.supplierId) ?? null, orderDate));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[90vh] w-[min(1380px,96vw)] max-w-none flex-col gap-0 p-0 sm:p-0"
        data-testid="make-po-dialog"
      >
        <DialogHeader className="flex-row items-center gap-3 space-y-0 border-b border-slate-200 px-5 py-3.5 text-left">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
            <ShoppingCart className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <DialogTitle className="text-[19px] font-bold text-slate-900">Make Purchase Order</DialogTitle>
            <DialogDescription className="text-[14px] text-slate-600">
              One Purchase Order per supplier · supplier = last purchase bill of the item
            </DialogDescription>
          </div>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 grid-cols-1 content-start gap-3.5 overflow-y-auto bg-slate-50 px-5 py-4 xl:grid-cols-2">
          {drafts.length === 0 ? (
            <p className="text-sm text-muted-foreground">No items ticked.</p>
          ) : null}
          {drafts.map((d) => {
            const t = draftTotals(d);
            const noSupplier = !d.supplierId;
            return (
              <section
                key={d.key}
                data-testid="make-po-card"
                className={cn(
                  "overflow-hidden rounded-xl border bg-white shadow-sm",
                  noSupplier ? "border-orange-300" : "border-slate-300",
                )}
              >
                <header
                  className={cn(
                    "flex items-center gap-2.5 border-b px-3 py-2.5",
                    noSupplier ? "border-orange-200 bg-orange-50" : "border-slate-200 bg-slate-100",
                  )}
                >
                  {noSupplier ? (
                    <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
                  ) : (
                    <Factory className="h-4 w-4 shrink-0 text-slate-600" />
                  )}
                  <span className="truncate text-[16px] font-bold text-slate-900">
                    {noSupplier ? (d.supplierName ? `${d.supplierName} (not in Supplier Master)` : "No supplier yet") : d.supplierName}
                  </span>
                  <span className="truncate text-[13px] text-slate-500">
                    {noSupplier ? (d.supplierName ? "" : "never purchased") : supplierById.get(d.supplierId!)?.phone ?? ""}
                  </span>
                  <div className="ml-auto shrink-0">
                    <SupplierPicker
                      suppliers={suppliers}
                      label={loadingSuppliers ? "Loading…" : noSupplier ? "Pick supplier" : "Change supplier"}
                      warn={noSupplier}
                      testId="make-po-change-supplier"
                      onPick={(s) => setDrafts((prev) => moveToSupplier(prev, d.key, null, { id: s.id, name: s.supplier_name }))}
                    />
                  </div>
                </header>
                <table className="w-full border-collapse text-[14px]">
                  <thead>
                    <tr className="bg-slate-800 text-left text-[12px] font-semibold uppercase tracking-wide text-white [&>th]:text-white">
                      <th className="border-r border-slate-700 px-2 py-1.5">Product</th>
                      <th className="border-r border-slate-700 px-2 py-1.5">Colour</th>
                      <th className="border-r border-slate-700 px-2 py-1.5 text-center">Size</th>
                      <th className="border-r border-slate-700 px-2 py-1.5 text-right">Need</th>
                      <th className="border-r border-slate-700 px-2 py-1.5 text-right">PO Qty</th>
                      <th className="border-r border-slate-700 px-2 py-1.5 text-right">Rate</th>
                      <th className="border-r border-slate-700 px-2 py-1.5 text-right">Amount</th>
                      <th className="w-8 px-1 py-1.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {d.lines.map((l) => (
                      <tr key={l.itemKey} className="border-b border-slate-200 last:border-b-0">
                        <td className="border-r border-slate-200 px-2 py-1.5 font-semibold text-slate-900">{l.productName}</td>
                        <td className="border-r border-slate-200 px-2 py-1.5">{l.color || "—"}</td>
                        <td className="border-r border-slate-200 px-2 py-1.5 text-center">{l.size || "—"}</td>
                        <td className="border-r border-slate-200 px-2 py-1.5 text-right tabular-nums">{l.needQty}</td>
                        <td className="border-r border-slate-200 px-1.5 py-1 text-right">
                          <input
                            aria-label={`PO qty ${l.productName} ${l.size}`}
                            inputMode="decimal"
                            value={String(l.qty)}
                            onChange={(e) => setQty(d.key, l.itemKey, e.target.value)}
                            onFocus={(e) => e.currentTarget.select()}
                            className="h-7 w-16 rounded border border-slate-400 bg-white px-1.5 text-right font-bold tabular-nums focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                          />
                        </td>
                        <td className="border-r border-slate-200 px-2 py-1.5 text-right tabular-nums">{l.rate ? inr(l.rate) : "—"}</td>
                        <td className="border-r border-slate-200 px-2 py-1.5 text-right font-bold tabular-nums">
                          {l.rate ? inr(l.qty * l.rate) : "—"}
                        </td>
                        <td className="px-1 py-1 text-center">
                          <button
                            type="button"
                            aria-label={`Remove ${l.productName} ${l.size}`}
                            onClick={() => removeLine(d.key, l.itemKey)}
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <footer className="flex items-center gap-3 border-t border-slate-200 px-3 py-2 text-[14px]">
                  <span className="text-slate-600">
                    {t.items} item{t.items === 1 ? "" : "s"} · <b className="text-slate-900">{t.qty} pcs</b>
                  </span>
                  {t.amount > 0 ? <b className="tabular-nums text-slate-900">{inr(t.amount)}</b> : null}
                  <Button
                    type="button"
                    size="sm"
                    data-testid="make-po-open"
                    disabled={noSupplier || t.items === 0}
                    onClick={() => openDraft(d)}
                    className="ml-auto h-8 gap-1.5 bg-blue-600 px-3 text-[14px] font-semibold text-white hover:bg-blue-700"
                  >
                    Open Purchase Order <ArrowRight className="h-4 w-4" />
                  </Button>
                </footer>
              </section>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 px-5 py-3 text-[14px]">
          <span className="text-slate-700">
            {drafts.length} supplier{drafts.length === 1 ? "" : "s"} · <b>{all.qty} pcs</b> · <b>{inr(all.amount)}</b>
          </span>
          {all.note ? <span className="truncate text-[13px] text-slate-500">PO note: "{all.note}"</span> : null}
          {loadingSuppliers ? <Loader2 className="h-4 w-4 animate-spin text-slate-400" /> : null}
          <Button type="button" variant="outline" className="ml-auto h-9" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
