import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatProductDescription } from "@/utils/purchaseProductDescription";
import { purchaseSearchRateLabels } from "@/utils/purchaseProductSearchGroup";

/*
 * Purchase Entry product search results: the phone list under the search box and the desktop
 * dropdown under the "add a line" search cell. Moved out of PurchaseEntry.tsx unchanged
 * (Plan Phase 4, S4); searching and picking stay in PurchaseEntry.
 */

export type PurchaseSearchRow = Parameters<typeof purchaseSearchRateLabels>[0] & {
  id: string;
  product_name: string;
  brand?: string | null;
  category?: string | null;
  style?: string | null;
  color?: string | null;
  size_range?: string | null;
  size_group_name?: string | null;
  size_group_names?: string[];
  colors?: string[];
  groupedVariantCount?: number;
  groupedMrpTierCount?: number;
  /** Rows for this product at different rates (same size bought at a new rate). */
  groupedRateTierCount?: number;
};

/** Every colour of the row (several when the row holds more than one), never "-". */
export function purchaseSearchRowColors(result: Pick<PurchaseSearchRow, "color" | "colors">): string[] {
  if (result.colors && result.colors.length > 0) return result.colors;
  const c = String(result.color ?? "").trim();
  return c && c !== "-" ? [c] : [];
}

/** Colour chips (up to 4, then "+N"). */
function ColorChips({ result, size }: { result: PurchaseSearchRow; size: "xs" | "sm" }) {
  const colors = purchaseSearchRowColors(result);
  if (colors.length === 0) return null;
  const shown = colors.slice(0, 4);
  const cls =
    size === "sm"
      ? "text-[11px] px-1.5 py-0.5 rounded border border-rose-200 bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300 dark:border-rose-800 font-medium"
      : "text-[10px] px-1 py-0.5 rounded border border-rose-200 bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300 dark:border-rose-800 font-medium";
  return (
    <>
      {shown.map((c) => (
        <span key={c} className={cls} data-testid="purchase-search-color">
          {c}
        </span>
      ))}
      {colors.length > shown.length && (
        <span className={cls} title={colors.slice(shown.length).join(", ")}>
          +{colors.length - shown.length}
        </span>
      )}
    </>
  );
}

/** "Size group: KIDS 1-13" chip(s): every size group the row's sizes come from. */
function SizeGroupChip({ result, size }: { result: PurchaseSearchRow; size: "xs" | "sm" }) {
  const groups =
    result.size_group_names && result.size_group_names.length > 0
      ? result.size_group_names
      : result.size_group_name
        ? [result.size_group_name]
        : [];
  if (groups.length === 0) return null;
  return (
    <span
      className={cn(
        "rounded border border-emerald-200 bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800 font-semibold",
        size === "sm" ? "text-[11px] px-1.5 py-0.5" : "text-[10px] px-1 py-0.5",
      )}
      data-testid="purchase-search-size-group"
      title={groups.length > 1 ? "Size groups: the size window shows each group separately" : "Size group"}
    >
      {groups.length > 1 ? "Size groups" : "Size group"}: {groups.join(", ")}
    </span>
  );
}

/** Phone layout: up to 50 matches as cards (chips, size range, Buy / MRP / Sale). */
export function PurchaseMobileSearchResults<T extends PurchaseSearchRow>({
  results,
  onSelect,
}: {
  results: T[];
  onSelect: (result: T) => void;
}) {
  return (
    <div className="bg-popover border border-border rounded-xl shadow-lg max-h-72 overflow-auto -mx-0.5">
      {results.slice(0, 50).map((result, idx) => {
        const rates = purchaseSearchRateLabels(result);
        return (
          <button
            key={result.id + idx}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onSelect(result)}
            className="w-full text-left px-3.5 py-2.5 border-b border-border/30 last:border-0 active:bg-accent/70 transition-colors"
          >
            <div className="flex justify-between items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-foreground truncate">{result.product_name}</p>
                <div className="flex flex-wrap items-center gap-1 mt-0.5">
                  {result.brand && <span className="text-[11px] bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 border border-blue-200 dark:border-blue-800 px-1.5 py-0.5 rounded">{result.brand}</span>}
                  {result.category && <span className="text-[11px] bg-purple-50 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300 border border-purple-200 dark:border-purple-800 px-1.5 py-0.5 rounded">{result.category}</span>}
                  {result.style && <span className="text-[11px] bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300 border border-amber-200 dark:border-amber-800 px-1.5 py-0.5 rounded">{result.style}</span>}
                  <ColorChips result={result} size="sm" />
                </div>
                <div className="flex flex-wrap items-center gap-1 mt-0.5">
                  {result.size_range && <span className="text-[11px] px-1.5 py-0.5 rounded bg-primary/10 text-primary font-semibold">{result.size_range}</span>}
                  <SizeGroupChip result={result} size="sm" />
                  {result.groupedVariantCount && result.groupedVariantCount > 1 && (
                    <span className="text-[11px] text-muted-foreground">{result.groupedVariantCount} sizes</span>
                  )}
                  {result.groupedMrpTierCount && result.groupedMrpTierCount > 1 && (
                    <span className="text-[11px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-semibold">
                      {result.groupedMrpTierCount} MRP
                    </span>
                  )}
                  {result.groupedRateTierCount && result.groupedRateTierCount > 1 && (
                    <span
                      className="text-[11px] px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200 font-semibold"
                      data-testid="purchase-search-rate-tiers"
                    >
                      {result.groupedRateTierCount} rates
                    </span>
                  )}
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-sm font-bold text-primary">Buy: {rates.buy}</p>
                <p className="text-[12px] font-bold text-amber-600 dark:text-amber-400">MRP: {rates.mrp}</p>
                <p className="text-[11px] text-muted-foreground">Sale: {rates.sale}</p>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Desktop: dropdown under the inline search box (portal to <body>, positioned from the box so
 * the table's overflow does not clip it). "Load More" in steps; Add New Product at the end.
 */
export function PurchaseInlineSearchMenu<T extends PurchaseSearchRow>({
  anchor,
  query,
  results,
  displayLimit,
  onLoadMore,
  selectedIndex,
  onHoverIndex,
  onSelect,
  onAddNew,
  nameOnly = false,
  hideCategoryStyleBrand = false,
}: {
  /** Wholesale: each row shows the product name (and MRP) only. */
  nameOnly?: boolean;
  /** Wholesale: no category / style / brand in the row. */
  hideCategoryStyleBrand?: boolean;
  anchor: HTMLElement;
  query: string;
  results: T[];
  displayLimit: number;
  onLoadMore: () => void;
  selectedIndex: number;
  onHoverIndex: (index: number) => void;
  onSelect: (result: T) => void;
  onAddNew: () => void;
}) {
  const rect = anchor.getBoundingClientRect();
  const addNewButton = (
    <button
      onClick={onAddNew}
      className="w-full text-left px-4 py-3 text-primary font-medium border-t border-border hover:bg-accent/50 transition-colors flex items-center gap-2"
    >
      <Plus className="h-4 w-4" />
      Add New Product
    </button>
  );
  return createPortal(
    <div
      className="bg-popover border border-border rounded-md shadow-xl max-h-80 overflow-auto"
      style={{
        position: "fixed",
        top: rect.bottom + 4,
        left: rect.left,
        width: Math.min(800, window.innerWidth - rect.left - 16),
        zIndex: 9999,
      }}
    >
      {results.length > 0 ? (
        <>
          {results.length > displayLimit && (
            <div className="px-3 py-2 text-sm text-muted-foreground bg-muted/50 border-b flex items-center justify-between">
              <span>
                Showing {displayLimit} of {results.length} results
              </span>
              <Button
                variant="link"
                size="sm"
                className="h-auto p-0 text-primary"
                onClick={(e) => {
                  e.stopPropagation();
                  onLoadMore();
                }}
              >
                Load More
              </Button>
            </div>
          )}
          {results.slice(0, displayLimit).map((result, idx) => {
            const rates = purchaseSearchRateLabels(result);
            if (nameOnly) {
              return (
                <NameOnlyRow
                  key={result.id + idx}
                  name={result.product_name}
                  mrp={rates.mrp}
                  selected={idx === selectedIndex}
                  onSelect={() => onSelect(result)}
                  onHover={() => onHoverIndex(idx)}
                />
              );
            }
            return (
              <button
                key={result.id + idx}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onSelect(result)}
                onMouseEnter={() => onHoverIndex(idx)}
                className={cn(
                  "w-full text-left px-4 py-3 border-b border-border last:border-0 transition-colors",
                  idx === selectedIndex
                    ? "bg-primary text-primary-foreground [&_*]:text-primary-foreground"
                    : "text-popover-foreground hover:bg-accent/50",
                )}
              >
                <div className="font-medium flex items-center gap-2">
                  <span>
                    {formatProductDescription({
                      product_name: result.product_name,
                      category: hideCategoryStyleBrand ? null : result.category,
                      brand: hideCategoryStyleBrand ? null : result.brand,
                      style: hideCategoryStyleBrand ? null : result.style,
                      color: purchaseSearchRowColors(result).join("/"),
                    })}
                  </span>
                  {result.size_range && (
                    <span className="text-xs px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 font-semibold">
                      {result.size_range}
                    </span>
                  )}
                  <SizeGroupChip result={result} size="xs" />
                </div>
                <div className="flex items-center gap-4 text-xs text-muted-foreground">
                  {result.groupedVariantCount && result.groupedVariantCount > 1 && <span>{result.groupedVariantCount} sizes</span>}
                  {result.groupedMrpTierCount && result.groupedMrpTierCount > 1 && (
                    <span className="text-amber-700 dark:text-amber-400 font-semibold">{result.groupedMrpTierCount} MRP</span>
                  )}
                  {result.groupedRateTierCount && result.groupedRateTierCount > 1 && (
                    <span className="text-sky-700 dark:text-sky-400 font-semibold" data-testid="purchase-search-rate-tiers">
                      {result.groupedRateTierCount} rates
                    </span>
                  )}
                  <span className="text-primary font-medium">Pur: {rates.buy}</span>
                  <span className="text-amber-600 dark:text-amber-400 font-bold">MRP: {rates.mrp}</span>
                  <span className="text-green-600 dark:text-green-400 font-medium">Sale: {rates.sale}</span>
                </div>
              </button>
            );
          })}
          {/* Add New Product button at bottom of results */}
          {addNewButton}
        </>
      ) : query.length >= 1 ? (
        <>
          <div className="px-4 py-3 text-sm text-muted-foreground">No products found for "{query}"</div>
          {/* Add New Product button when no results */}
          {addNewButton}
        </>
      ) : null}
    </div>,
    document.body,
  );
}

/**
 * Desktop toolbar search dropdown under "SEARCH BY NAME, BRAND, CATEGORY OR STYLE…": rows with
 * chips, size range, counts and MRP / Buy / Sale, plus "+ All variants" per product.
 */
export function PurchaseToolbarSearchDropdown<T extends PurchaseSearchRow & { product_id: string }>({
  results,
  selectedIndex,
  onHoverIndex,
  onSelect,
  onAddAllVariants,
  header,
  nameOnly = false,
  hideCategoryStyleBrand = false,
}: {
  /** Wholesale: each row shows the product name (and MRP) only; details come after the pick. */
  nameOnly?: boolean;
  /** Wholesale: no category / style / brand chips. */
  hideCategoryStyleBrand?: boolean;
  /** Shown above the results (Purchase: "Load & add" a barcode another group shop has). */
  header?: ReactNode;
  results: T[];
  selectedIndex: number;
  onHoverIndex: (index: number) => void;
  onSelect: (result: T) => void;
  /** "+ All variants": add every size of this product (each qty 1). */
  onAddAllVariants: (result: T) => void;
}) {
  return (
    <div className="purchase-search-dropdown absolute left-0 top-full mt-1 w-full min-w-[560px] bg-popover border border-border rounded-md shadow-lg z-[100] max-h-[420px] overflow-auto">
      {header ? <div className="p-2 border-b border-border">{header}</div> : null}
      {results.map((result, idx) => {
        const selected = idx === selectedIndex;
        const rates = purchaseSearchRateLabels(result);
        if (nameOnly) {
          return (
            <NameOnlyRow
              key={result.product_id + idx}
              name={result.product_name}
              mrp={rates.mrp}
              selected={selected}
              onSelect={() => onSelect(result)}
              onHover={() => onHoverIndex(idx)}
            />
          );
        }
        return (
          <div
            key={result.product_id + idx}
            onMouseEnter={() => onHoverIndex(idx)}
            className={cn(
              "w-full text-left px-4 py-3 border-b border-border last:border-0 transition-colors flex items-start gap-2",
              selected ? "bg-accent text-accent-foreground" : "text-popover-foreground hover:bg-accent/50",
            )}
          >
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onSelect(result)}
              className="flex-1 min-w-0 text-left"
            >
              <div className="flex justify-between items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-sm flex items-center gap-2">
                    <span>{result.product_name}</span>
                    {result.size_range && (
                      <span className="text-xs px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 font-semibold">
                        {result.size_range}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {!hideCategoryStyleBrand && result.brand && <span className="text-[10px] bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 border border-blue-200 dark:border-blue-800 px-1 py-0.5 rounded">{result.brand}</span>}
                    {!hideCategoryStyleBrand && result.category && <span className="text-[10px] bg-purple-50 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300 border border-purple-200 dark:border-purple-800 px-1 py-0.5 rounded">{result.category}</span>}
                    {!hideCategoryStyleBrand && result.style && <span className="text-[10px] bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300 border border-amber-200 dark:border-amber-800 px-1 py-0.5 rounded">{result.style}</span>}
                    <ColorChips result={result} size="xs" />
                    <SizeGroupChip result={result} size="xs" />
                  </div>
                  <div className="flex items-center gap-4 text-xs text-muted-foreground mt-1">
                    {result.groupedVariantCount && result.groupedVariantCount > 1 && <span>{result.groupedVariantCount} sizes</span>}
                    {result.groupedMrpTierCount && result.groupedMrpTierCount > 1 && (
                      <span className="text-amber-700 dark:text-amber-400 font-semibold">{result.groupedMrpTierCount} MRP</span>
                    )}
                    {result.groupedRateTierCount && result.groupedRateTierCount > 1 && (
                      <span className="text-sky-700 dark:text-sky-400 font-semibold" data-testid="purchase-search-rate-tiers">
                        {result.groupedRateTierCount} rates
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-right shrink-0 tabular-nums font-mono">
                  <div className={cn("font-bold text-[15px] leading-tight", selected ? "text-accent-foreground" : "text-amber-600 dark:text-amber-400")}>
                    MRP: {rates.mrp}
                  </div>
                  <div className={cn("text-[12px] font-semibold leading-tight", selected ? "text-accent-foreground/90" : "text-primary")}>
                    Buy: {rates.buy}
                  </div>
                  <div className={cn("text-[12px] leading-tight", selected ? "text-accent-foreground/80" : "text-muted-foreground")}>
                    Sale: {rates.sale}
                  </div>
                </div>
              </div>
            </button>
            <button
              type="button"
              title="Add all variants of this product (each qty 1)"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.stopPropagation();
                onAddAllVariants(result);
              }}
              className="shrink-0 self-center text-[11px] font-semibold px-2 py-1 rounded-md bg-primary/10 text-primary hover:bg-primary/20 border border-primary/30"
            >
              + All variants
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** Wholesale name-only search row: big product name, MRP on the right. */
function NameOnlyRow({
  name,
  mrp,
  selected,
  onSelect,
  onHover,
}: {
  name: string;
  mrp: string;
  selected: boolean;
  onSelect: () => void;
  onHover: () => void;
}) {
  return (
    <button
      type="button"
      data-testid="purchase-search-name-only"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onSelect}
      onMouseEnter={onHover}
      className={cn(
        "flex w-full items-center justify-between gap-3 border-b border-border px-4 py-2.5 text-left last:border-0",
        selected ? "bg-primary text-primary-foreground" : "text-popover-foreground hover:bg-accent/50",
      )}
    >
      <span className="truncate text-[16px] font-bold">{name}</span>
      {mrp && mrp !== "—" ? (
        <span className={cn("shrink-0 text-[12px] tabular-nums", selected ? "text-primary-foreground/90" : "text-muted-foreground")}>
          MRP {mrp}
        </span>
      ) : null}
    </button>
  );
}
