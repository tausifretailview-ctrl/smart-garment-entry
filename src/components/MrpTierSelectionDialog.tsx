import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Check, IndianRupee, Package, Plus } from "lucide-react";
import { posVariantDisplayMrp } from "@/utils/posScanPriceSelection";
import { createMrpPickKeyGuard, isMrpPickKey, MRP_DIGIT_PICK_DELAY_MS } from "@/utils/mrpPickKeyGuard";

export type MrpTierSelectionChoice = {
  id: string;
  productName: string;
  brand?: string | null;
  style?: string | null;
  size?: string | null;
  color?: string | null;
  mrp: number;
  salePrice: number;
  stockQty: number;
};

/** MRP shown on the card when the org uses MRP; falls back to sale price if MRP is unset. */
export function mrpTierDisplayMrp(choice: Pick<MrpTierSelectionChoice, "mrp" | "salePrice">): number {
  return choice.mrp > 0 ? choice.mrp : choice.salePrice;
}

/**
 * Big number on the picker card. When enableMrp is off this MUST be salePrice —
 * never the MRP-preferring fallback. A stale unused MRP (e.g. 200) must not
 * be labeled "Sale price" while the real 500/600 only appear in subtext.
 */
export function mrpTierPrimaryValue(
  choice: Pick<MrpTierSelectionChoice, "mrp" | "salePrice">,
  enableMrp: boolean,
): number {
  return enableMrp ? mrpTierDisplayMrp(choice) : choice.salePrice;
}

export function sortMrpTierChoices(
  choices: MrpTierSelectionChoice[],
  enableMrp: boolean,
): MrpTierSelectionChoice[] {
  const sortValue = (c: MrpTierSelectionChoice) => (enableMrp ? c.mrp : c.salePrice);
  return [...choices].sort(
    (a, b) => sortValue(b) - sortValue(a) || a.productName.localeCompare(b.productName),
  );
}

interface MrpTierSelectionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  barcode: string;
  choices: MrpTierSelectionChoice[];
  onSelect: (choiceId: string) => void;
  /** When org MRP feature is off, label the picker by sale price (549 vs 569). */
  enableMrp?: boolean;
  /**
   * Purchase only: the item arrived at a price that is not in the list. Called with
   * the card to copy (product / size / colour) and the new prices.
   */
  onAddNewPrice?: (baseChoiceId: string, salePrice: number, mrp: number | null) => void;
}

/** A new price that equals a listed one is that card, not a new price tier. */
export function findChoiceAtPrice(
  choices: MrpTierSelectionChoice[],
  baseChoiceId: string,
  salePrice: number,
  mrp: number | null,
): MrpTierSelectionChoice | null {
  const base = choices.find((c) => c.id === baseChoiceId);
  if (!base) return null;
  const sameItem = (c: MrpTierSelectionChoice) =>
    c.productName === base.productName &&
    (c.brand ?? "") === (base.brand ?? "") &&
    (c.style ?? "") === (base.style ?? "") &&
    (c.size ?? "") === (base.size ?? "") &&
    (c.color ?? "") === (base.color ?? "");
  return (
    choices.find(
      (c) =>
        sameItem(c) &&
        Math.abs(c.salePrice - salePrice) < 0.01 &&
        (mrp == null || mrp <= 0 || Math.abs(c.mrp - mrp) < 0.01),
    ) ?? null
  );
}

const choiceLabel = (c: MrpTierSelectionChoice) =>
  [c.productName, c.brand, c.style, [c.size, c.color].filter(Boolean).join(" · ")]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" · ");

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value);
}

export function MrpTierSelectionDialog({
  open,
  onOpenChange,
  barcode,
  choices,
  onSelect,
  enableMrp = true,
  onAddNewPrice,
}: MrpTierSelectionDialogProps) {
  const sortedChoices = sortMrpTierChoices(choices, enableMrp);
  const priceLabel = enableMrp ? "MRP" : "Sale price";
  const [baseId, setBaseId] = useState("");
  const [newSale, setNewSale] = useState("");
  const [newMrp, setNewMrp] = useState("");

  useEffect(() => {
    if (!open) return;
    setBaseId(sortedChoices[0]?.id ?? "");
    setNewSale("");
    setNewMrp("");
    // Reset only when the dialog opens for a barcode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, barcode]);

  // Keyboard: the first price is focused on open; ↑ / ↓ move between prices, Enter picks one.
  const listRef = useRef<HTMLDivElement>(null);
  // A scan of the next item, or the scanner's Enter, must not pick a price (mrpPickKeyGuard.ts).
  const keyGuard = useRef(createMrpPickKeyGuard()).current;
  const digitPickTimer = useRef(0);
  const [scanIgnored, setScanIgnored] = useState(false);
  useEffect(() => {
    if (!open) return;
    keyGuard.opened();
    setScanIgnored(false);
    const t = window.setTimeout(() => listRef.current?.querySelector<HTMLElement>("[data-mrp-choice]")?.focus(), 60);
    return () => {
      window.clearTimeout(t);
      window.clearTimeout(digitPickTimer.current);
    };
  }, [open, barcode, keyGuard]);
  /** Runs before the rows' own Enter / Space: drops the keys of a scan and keys pressed too soon. */
  const guardPickKeys = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const verdict = keyGuard.key(e.key);
    if (verdict === "pass") return;
    if (verdict === "scan") {
      // The first digit of the scan was waiting to pick a price: it is part of the scan.
      window.clearTimeout(digitPickTimer.current);
      if (isMrpPickKey(e.key) || e.key.length === 1) {
        setScanIgnored(true);
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };
  const moveFocus = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-mrp-choice]") ?? []);
    if (items.length === 0) return;
    // 1–9: pick that row (the number is shown on the row), unless more keys follow at once (a scan).
    if (/^[1-9]$/.test(e.key) && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const pick = sortedChoices[Number(e.key) - 1];
      if (pick) {
        e.preventDefault();
        window.clearTimeout(digitPickTimer.current);
        digitPickTimer.current = window.setTimeout(() => onSelect(pick.id), MRP_DIGIT_PICK_DELAY_MS);
      }
      return;
    }
    const at = items.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (e.key === "ArrowDown") next = Math.min(items.length - 1, at + 1);
    else if (e.key === "ArrowUp") next = Math.max(0, at - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    else if (e.key === "PageDown") next = Math.min(items.length - 1, at + 5);
    else if (e.key === "PageUp") next = Math.max(0, at - 5);
    if (next < 0) return;
    e.preventDefault();
    items[next]?.focus();
    // The list scrolls inside the window: keep the highlighted price on screen.
    items[next]?.scrollIntoView({ block: "nearest" });
  };

  /** Product line shared by every price (shown once in the header instead of on each row). */
  const commonName = (() => {
    const first = sortedChoices[0];
    if (!first) return "";
    const same = sortedChoices.every(
      (c) => c.productName === first.productName && (c.brand ?? "") === (first.brand ?? "") && (c.style ?? "") === (first.style ?? ""),
    );
    return same ? [first.productName, first.brand, first.style].map((x) => (x ?? "").trim()).filter(Boolean).join(" · ") : "";
  })();
  const sizeText = (c: MrpTierSelectionChoice) =>
    [c.size, c.color]
      .map((x) => (x ?? "").trim())
      .filter((x) => x && x.toLowerCase() !== "none" && x.toLowerCase() !== "free")
      .join(" · ");

  const salePriceValue = Number(newSale);
  const mrpValue = newMrp.trim() ? Number(newMrp) : null;
  const canAddNewPrice =
    !!baseId && salePriceValue > 0 && (mrpValue == null || mrpValue >= salePriceValue);

  const submitNewPrice = () => {
    if (!onAddNewPrice || !canAddNewPrice) return;
    const existing = findChoiceAtPrice(choices, baseId, salePriceValue, mrpValue);
    if (existing) {
      onSelect(existing.id);
      return;
    }
    onAddNewPrice(baseId, salePriceValue, mrpValue);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Fits the screen: header and footer stay, the price list scrolls (9+ prices ran off the
          screen at Patel R Choice, Nov 2026). */}
      <DialogContent className="flex max-h-[min(88vh,760px)] max-w-md flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 space-y-1 border-b px-5 pb-3 pt-4 pr-10 text-left">
          <DialogTitle className="flex items-center gap-2 text-base">
            <IndianRupee className="h-5 w-5 text-primary" />
            {enableMrp ? "Select MRP" : "Select sale price"}
            <span className="ml-auto rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
              {sortedChoices.length} prices
            </span>
          </DialogTitle>
          <DialogDescription className="text-sm">
            Barcode <span className="font-mono font-semibold text-foreground">{barcode}</span>
            {commonName ? (
              <>
                {" "}· <span className="font-semibold text-foreground" data-testid="mrp-tier-product">{commonName}</span>
              </>
            ) : null}
            . Pick the price printed on the item.
          </DialogDescription>
          <p className="text-[11px] text-muted-foreground">↑ ↓ move · Enter pick · 1–9 quick pick · Esc close</p>
        </DialogHeader>

        <div
          className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain px-3 py-2"
          ref={listRef}
          onKeyDownCapture={guardPickKeys}
          onKeyDown={moveFocus}
          data-testid="mrp-tier-choices"
        >
          {scanIgnored ? (
            <p
              className="rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800"
              role="alert"
              data-testid="mrp-tier-scan-ignored"
            >
              A scan was not added. Pick the price for this item first, then scan the next one.
            </p>
          ) : null}
          {sortedChoices.map((choice, index) => {
            const displayMrp = mrpTierDisplayMrp(choice);
            // When this org doesn't use the MRP field, the number shown and the
            // "Sale price" label must be the actual sale_price — not the MRP
            // fallback value. A stale, unused MRP (e.g. 200, never updated)
            // must never be what's shown here; it isn't what's printed on the
            // item or what the customer is being charged.
            const primaryValue = mrpTierPrimaryValue(choice, enableMrp);
            const size = sizeText(choice);
            const metaBadges = commonName ? [] : ([choice.brand?.trim(), choice.style?.trim()].filter(Boolean) as string[]);
            const noStock = choice.stockQty <= 0;

            return (
              <div
                key={choice.id}
                role="button"
                tabIndex={0}
                data-mrp-choice
                aria-label={`${choiceLabel(choice)} ${formatCurrency(primaryValue)}`}
                className={
                  "group flex cursor-pointer items-center gap-3 rounded-lg border bg-card px-3 py-1.5 transition-colors " +
                  "hover:border-primary/60 hover:bg-primary/5 focus:border-primary focus:bg-primary/10 focus:outline-none focus:ring-2 focus:ring-primary/40" +
                  (noStock ? " opacity-60" : "")
                }
                onClick={() => onSelect(choice.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    onSelect(choice.id);
                  }
                }}
              >
                <span
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-muted text-xs font-bold text-muted-foreground group-focus:bg-primary group-focus:text-primary-foreground"
                  aria-hidden
                >
                  {index < 9 ? index + 1 : ""}
                </span>
                <div className="w-28 shrink-0">
                  <div className="text-lg font-bold leading-tight text-primary tabular-nums">{formatCurrency(primaryValue)}</div>
                  <div className="text-[10px] leading-tight text-muted-foreground">
                    {priceLabel}
                    {enableMrp && choice.salePrice > 0 && choice.salePrice !== displayMrp ? (
                      <> · Sale {formatCurrency(choice.salePrice)}</>
                    ) : null}
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  {!commonName ? (
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Package className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <span className="truncate text-sm font-medium">{choice.productName}</span>
                    </div>
                  ) : null}
                  {metaBadges.length > 0 || size ? (
                    <div className="mt-0.5 flex flex-wrap gap-1">
                      {metaBadges.map((label) => (
                        <Badge key={label} variant="secondary" className="px-1.5 py-0 text-[11px]">
                          {label}
                        </Badge>
                      ))}
                      {size ? (
                        <Badge variant="outline" className="px-1.5 py-0 text-[11px]">
                          {size}
                        </Badge>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <span
                  className={
                    "shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums " +
                    (noStock ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700")
                  }
                  data-testid="mrp-tier-stock"
                >
                  {noStock ? "No stock" : `Stock ${choice.stockQty.toLocaleString("en-IN")}`}
                </span>
                <Check className="h-4 w-4 shrink-0 text-primary opacity-0 group-focus:opacity-100" aria-hidden />
              </div>
            );
          })}
        </div>

        {onAddNewPrice ? (
          <div className="mx-3 mb-3 mt-1 shrink-0 space-y-2 rounded-lg border border-dashed p-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Plus className="h-4 w-4 text-primary" />
              New price (same barcode)
            </div>
            {sortedChoices.length > 1 ? (
              <select
                aria-label="Item for the new price"
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                value={baseId}
                onChange={(e) => setBaseId(e.target.value)}
              >
                {sortedChoices.map((c) => (
                  <option key={c.id} value={c.id}>
                    {choiceLabel(c)} — now {formatCurrency(c.salePrice)}
                  </option>
                ))}
              </select>
            ) : null}
            <div className="flex items-end gap-2">
              <div className="flex-1 space-y-1">
                <Label htmlFor="mrp-tier-new-sale" className="text-xs">
                  Sale price
                </Label>
                <Input
                  id="mrp-tier-new-sale"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={newSale}
                  onChange={(e) => setNewSale(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") submitNewPrice();
                  }}
                />
              </div>
              {enableMrp ? (
                <div className="flex-1 space-y-1">
                  <Label htmlFor="mrp-tier-new-mrp" className="text-xs">
                    MRP
                  </Label>
                  <Input
                    id="mrp-tier-new-mrp"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    value={newMrp}
                    onChange={(e) => setNewMrp(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") submitNewPrice();
                    }}
                  />
                </div>
              ) : null}
              <Button type="button" disabled={!canAddNewPrice} onClick={submitNewPrice}>
                Add
              </Button>
            </div>
            {mrpValue != null && salePriceValue > 0 && mrpValue < salePriceValue ? (
              <p className="text-xs text-destructive">MRP cannot be below the sale price.</p>
            ) : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** Map product/variant match rows into dialog choices. */
export function toMrpTierSelectionChoices(
  matches: Array<{
    product: {
      product_name?: string | null;
      brand?: string | null;
      style?: string | null;
      default_sale_price?: number | string | null;
    };
    variant: {
      id: string;
      size?: string | null;
      color?: string | null;
      mrp?: number | string | null;
      sale_price?: number | string | null;
      stock_qty?: number | string | null;
    };
  }>,
): MrpTierSelectionChoice[] {
  return matches.map((m) => ({
    id: m.variant.id,
    productName: m.product.product_name?.trim() || "Product",
    brand: m.product.brand,
    style: m.product.style,
    size: m.variant.size,
    color: m.variant.color,
    mrp: posVariantDisplayMrp(m.variant, m.product),
    salePrice: parseFloat(String(m.variant.sale_price ?? 0)) || 0,
    stockQty: Math.round(Number(m.variant.stock_qty ?? 0)),
  }));
}
