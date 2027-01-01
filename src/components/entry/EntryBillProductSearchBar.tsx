import { ArrowDown01, ArrowDown10, Loader2, Plus, Search } from "lucide-react";
import type { RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { cn, buildProductDisplayName } from "@/lib/utils";
import { entryPageSectionX } from "@/lib/entryPageLayout";
import { SEARCH_CHIP, SEARCH_COMMAND_PRICE, SEARCH_COMMAND_ROW, searchStockChip } from "@/lib/searchRowStyles";
import { formatSearchMrpShort } from "@/utils/saleBillWholesaleSearch";
import { CameraScanButton } from "@/components/CameraBarcodeScannerDialog";
import {
  buildSaleOrderProductGroupKey,
  type SaleOrderProductSearchGroup,
  type SaleOrderVariantSearchResult,
} from "@/utils/saleOrderProductSearch";

/** Colour names shown on a search row before "+N colours". */
const MAX_COLOUR_CHIPS = 5;

function formatRupees(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

/** Distinct MRPs of an article's sizes, lowest first; 0 / blank left out. */
function distinctSearchMrps(variants: readonly { mrp?: number | null }[]): number[] {
  const byPaise = new Map<number, number>();
  for (const v of variants) {
    const mrp = Number(v.mrp) || 0;
    if (mrp <= 0) continue;
    const paise = Math.round(mrp * 100);
    if (!byPaise.has(paise)) byPaise.set(paise, paise / 100);
  }
  return [...byPaise.values()].sort((a, b) => a - b);
}

export interface EntryBillProductSearchBarProps {
  entryMode: "grid" | "inline";
  onEntryModeChange: (mode: "grid" | "inline") => void;
  openProductSearch: boolean;
  onOpenProductSearchChange: (open: boolean) => void;
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  isProductSearching: boolean;
  displaySearchCount: number;
  displayLimit: number;
  onDisplayLimitIncrease: () => void;
  productSearchGroups: SaleOrderProductSearchGroup[];
  popoverSearchResults: SaleOrderVariantSearchResult[];
  onSelectGroup: (group: SaleOrderProductSearchGroup) => void;
  onSelectResult: (result: SaleOrderVariantSearchResult) => void;
  barcodeValue: string;
  onBarcodeValueChange: (value: string) => void;
  onBarcodeKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onBarcodeScanned: (barcode: string) => void;
  totalQty?: number;
  browsePlaceholder?: string;
  noStockRestriction?: boolean;
  barcodeInputRef?: RefObject<HTMLInputElement | null>;
  productSearchInputRef?: RefObject<HTMLInputElement | null>;
  /** When true (default), SCAN BARCODE gets browser autofocus. */
  barcodeAutoFocus?: boolean;
  /** Shows "+ Add Product" beside the search (and on "No products found"). */
  onAddNewProduct?: () => void;
  /** Line order shown in the table: true = newest line on top (5, 4, 3...), false = 1, 2, 3... */
  newestFirst?: boolean;
  /** Shows a sort icon on the search row that flips the line order. */
  onNewestFirstChange?: (newestFirst: boolean) => void;
  /** MRP shops: the search list shows MRP as the main price, sale price small beside it. */
  showMrp?: boolean;
  /** Sale Order with Settings → Sale "MRP wise rows" off: no MRP and no sale price in the list. */
  hideMrp?: boolean;
}

export function EntryBillProductSearchBar({
  entryMode,
  onEntryModeChange,
  openProductSearch,
  onOpenProductSearchChange,
  searchInput,
  onSearchInputChange,
  isProductSearching,
  displaySearchCount,
  displayLimit,
  onDisplayLimitIncrease,
  productSearchGroups,
  popoverSearchResults,
  onSelectGroup,
  onSelectResult,
  barcodeValue,
  onBarcodeValueChange,
  onBarcodeKeyDown,
  onBarcodeScanned,
  totalQty,
  browsePlaceholder = "Browse products by name, brand, category, size...",
  noStockRestriction = false,
  barcodeInputRef,
  productSearchInputRef,
  barcodeAutoFocus = true,
  onAddNewProduct,
  newestFirst = true,
  onNewestFirstChange,
  showMrp = false,
  hideMrp = false,
}: EntryBillProductSearchBarProps) {
  const visibleGroups = productSearchGroups.slice(0, displayLimit);
  const visibleResults = popoverSearchResults.slice(0, displayLimit);

  return (
    <section className={cn("entry-bill-search-bar bg-neutral-50 border-b border-black/10 py-3 shrink-0", entryPageSectionX)}>
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-2 shrink-0 rounded-lg border border-black/15 bg-white px-3 py-1.5">
          <span className={cn("text-sm font-bold", entryMode === "grid" ? "text-black" : "text-black/50")}>
            Color & Size Grid
          </span>
          <Switch
            checked={entryMode === "inline"}
            onCheckedChange={(checked) => onEntryModeChange(checked ? "inline" : "grid")}
            aria-label="Toggle between size grid and inline entry"
          />
          <span className={cn("text-sm font-bold", entryMode === "inline" ? "text-black" : "text-black/50")}>
            Inline
          </span>
        </div>

        <div className="text-black/30 text-lg font-light select-none">|</div>

        <div className="flex gap-1 min-w-[220px] shrink-0">
          <Input
            ref={barcodeInputRef}
            autoFocus={barcodeAutoFocus}
            placeholder="SCAN BARCODE..."
            value={barcodeValue}
            onChange={(e) => onBarcodeValueChange(e.target.value)}
            onKeyDown={onBarcodeKeyDown}
            className="h-10 bg-white border-black/20 text-sm font-semibold font-mono uppercase"
          />
          <CameraScanButton onBarcodeScanned={onBarcodeScanned} className="h-10 w-10 shrink-0" />
        </div>

        <div className="text-black/30 text-lg font-light select-none hidden sm:block">|</div>

        <Popover open={openProductSearch} onOpenChange={onOpenProductSearchChange}>
          <PopoverTrigger asChild>
            <div
              className="relative flex-1 min-w-[240px] cursor-text"
              onClick={(e) => {
                // Keep the list open. The trigger would otherwise toggle shut on a second click
                // and the caret would leave the search field.
                e.preventDefault();
                onOpenProductSearchChange(true);
              }}
            >
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-black/40" />
              <Input
                ref={productSearchInputRef}
                value={searchInput}
                placeholder={noStockRestriction ? "Search Products (No Stock Restriction)" : browsePlaceholder}
                className="pl-10 pr-4 h-10 bg-white border-black/20 cursor-text caret-current text-sm font-semibold"
                onChange={(e) => {
                  onSearchInputChange(e.target.value);
                  if (!openProductSearch) onOpenProductSearchChange(true);
                }}
                onFocus={() => {
                  if (!openProductSearch) onOpenProductSearchChange(true);
                }}
              />
            </div>
          </PopoverTrigger>
          <PopoverContent
            className="w-[700px] p-0"
            align="start"
            onOpenAutoFocus={(e) => e.preventDefault()}
            onCloseAutoFocus={(e) => e.preventDefault()}
          >
            <Command shouldFilter={false}>
              <CommandInput
                placeholder="Search by name, barcode, brand, color, size..."
                value={searchInput}
                onValueChange={onSearchInputChange}
              />
              <CommandList className="max-h-[320px]">
                <CommandEmpty>
                  {isProductSearching ? (
                    <span className="flex items-center justify-center gap-2 py-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Searching...
                    </span>
                  ) : searchInput.length < 1 ? (
                    "Type to search products..."
                  ) : onAddNewProduct ? (
                    <div className="flex flex-col items-center gap-2 py-1">
                      <span>No products found</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="gap-1.5"
                        onClick={() => {
                          onOpenProductSearchChange(false);
                          onAddNewProduct();
                        }}
                      >
                        <Plus className="h-4 w-4" />
                        Add New Product
                      </Button>
                    </div>
                  ) : (
                    "No products found"
                  )}
                </CommandEmpty>
                {displaySearchCount > displayLimit && (
                  <div className="px-3 py-2 text-sm text-muted-foreground bg-muted/50 border-b flex items-center justify-between">
                    <span>
                      Showing {Math.min(displayLimit, displaySearchCount)} of {displaySearchCount}{" "}
                      {entryMode === "grid" ? "products" : "results"}
                    </span>
                    <Button
                      variant="link"
                      size="sm"
                      className="h-auto p-0 text-primary"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onDisplayLimitIncrease();
                      }}
                    >
                      Load More
                    </Button>
                  </div>
                )}
                <CommandGroup>
                  {entryMode === "grid"
                    ? visibleGroups.map((group) => {
                        const mrps = distinctSearchMrps(group.variants);
                        const salePrice = Number(group.representative.sale_price) || 0;
                        const mainMrp = !hideMrp && showMrp && mrps.length > 0;
                        const colours = group.colors.filter((c) => c && c.trim() && c.trim() !== "-");
                        const shownColours = colours.slice(0, MAX_COLOUR_CHIPS);
                        return (
                        <CommandItem
                          key={`${buildSaleOrderProductGroupKey(group.representative, searchInput)}-${group.productIds.join("-")}`}
                          onSelect={() => {
                            onSelectGroup(group);
                            onOpenProductSearchChange(false);
                            onSearchInputChange("");
                          }}
                          className={cn(SEARCH_COMMAND_ROW, "px-4")}
                          data-testid="entry-search-group-row"
                        >
                          <div className="flex w-full flex-col gap-1">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex min-w-[45%] flex-1 flex-wrap items-center gap-1.5">
                                <span className="break-words text-[16px] font-bold">
                                  {buildProductDisplayName({
                                    product_name: group.productName,
                                    brand: group.brand,
                                    style: group.style,
                                    category: group.category,
                                  })}
                                </span>
                                {group.size_range && <span className={cn(SEARCH_CHIP.size, "whitespace-nowrap")}>{group.size_range}</span>}
                                <span className={cn(SEARCH_CHIP.size, "whitespace-nowrap")}>{group.sizeCount} sizes</span>
                              </div>
                              {/* MRP shops (Settings → Sale → MRP column on) price by MRP, so it is the big price
                                  (Tausif, 26 Dec 2026); the sale price only shows small when it differs. */}
                              {/* hideMrp (Sale Order, MRP wise rows off): no price at all on the row
                                  (Tausif, 1 Jan 2027: "remove sale price"). */}
                              {hideMrp ? null : (
                              <div className="flex max-w-[55%] shrink-0 flex-col items-end text-right leading-tight">
                                {mainMrp ? (
                                  <>
                                    <span
                                      className="text-xl font-black tabular-nums text-orange-800 dark:text-orange-300 group-data-[selected=true]:text-yellow-300"
                                      data-testid="entry-search-group-mrp"
                                    >
                                      {formatSearchMrpShort(mrps)}
                                    </span>
                                    {salePrice > 0 && !mrps.some((m) => Math.abs(m - salePrice) < 0.005) && (
                                      <span className="text-[13px] font-semibold tabular-nums text-green-800 dark:text-green-300 group-data-[selected=true]:text-green-300">
                                        Sale ₹{salePrice.toFixed(2)}
                                      </span>
                                    )}
                                  </>
                                ) : (
                                  <span className={cn("text-xl font-black tabular-nums", SEARCH_COMMAND_PRICE)}>
                                    ₹{salePrice.toFixed(2)}
                                  </span>
                                )}
                              </div>
                              )}
                            </div>
                            <div className="flex items-center justify-between gap-2 text-[13px] font-semibold">
                              <div className="flex flex-wrap gap-1">
                                {group.brand && <span className={SEARCH_CHIP.brand}>{group.brand}</span>}
                                {group.style && <span className={SEARCH_CHIP.style}>{group.style}</span>}
                                {shownColours.map((c) => (
                                  <span key={c} className={SEARCH_CHIP.color}>
                                    {c}
                                  </span>
                                ))}
                                {colours.length > shownColours.length && (
                                  <span className={SEARCH_CHIP.color}>+{colours.length - shownColours.length} colours</span>
                                )}
                              </div>
                              {!noStockRestriction && (
                                <span className={cn("whitespace-nowrap", searchStockChip(group.totalStock))}>
                                  Total Qty: {group.totalStock}
                                </span>
                              )}
                            </div>
                          </div>
                        </CommandItem>
                        );
                      })
                    : visibleResults.map((result) => {
                        const mrp = Number(result.mrp) || 0;
                        const sale = Number(result.sale_price) || 0;
                        const mainMrp = !hideMrp && showMrp && mrp > 0;
                        const colour = result.color && result.color.trim() !== "-" ? result.color : "";
                        return (
                          <CommandItem
                            key={result.id}
                            onSelect={() => {
                              onSelectResult(result);
                              onOpenProductSearchChange(false);
                              onSearchInputChange("");
                            }}
                            className={cn(SEARCH_COMMAND_ROW, "px-4")}
                            data-testid="entry-search-variant-row"
                          >
                            <div className="flex w-full flex-col gap-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-[16px] font-bold">
                                  {buildProductDisplayName({
                                    product_name: result.product_name,
                                    brand: result.brand,
                                    style: result.style,
                                    category: result.category,
                                  })}
                                </span>
                                {!hideMrp && (
                                <span
                                  className={cn(
                                    "shrink-0 text-xl font-black tabular-nums",
                                    mainMrp
                                      ? "text-orange-800 dark:text-orange-300 group-data-[selected=true]:text-yellow-300"
                                      : SEARCH_COMMAND_PRICE,
                                  )}
                                >
                                  {mainMrp ? `MRP ₹${formatRupees(mrp)}` : `₹${sale.toFixed(2)}`}
                                </span>
                                )}
                              </div>
                              <div className="flex items-center justify-between gap-2 text-[13px] font-semibold">
                                <div className="flex flex-wrap gap-1">
                                  {result.brand && <span className={SEARCH_CHIP.brand}>{result.brand}</span>}
                                  {colour && <span className={SEARCH_CHIP.color}>{colour}</span>}
                                  {result.size && <span className={SEARCH_CHIP.size}>Size: {result.size}</span>}
                                  {result.barcode && <span className={cn(SEARCH_CHIP.matched, "font-mono")}>{result.barcode}</span>}
                                </div>
                                <div className="flex items-center gap-2">
                                  {hideMrp
                                    ? null
                                    : mainMrp
                                    ? sale > 0 && Math.abs(sale - mrp) >= 0.005 && (
                                        <span className="tabular-nums text-green-800 dark:text-green-300 group-data-[selected=true]:text-green-300">
                                          Sale ₹{sale.toFixed(2)}
                                        </span>
                                      )
                                    : mrp > 0 && Math.abs(mrp - sale) >= 0.005 && (
                                        <span className="tabular-nums text-orange-800 dark:text-orange-300 group-data-[selected=true]:text-yellow-300">
                                          MRP ₹{formatRupees(mrp)}
                                        </span>
                                      )}
                                  {!noStockRestriction && (
                                    <span className={searchStockChip(result.stock_qty || 0)}>Stock: {result.stock_qty || 0}</span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </CommandItem>
                        );
                      })}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>

        {onNewestFirstChange && (
          <Button
            type="button"
            variant="outline"
            onClick={() => onNewestFirstChange(!newestFirst)}
            title={newestFirst ? "Newest line on top. Click for 1, 2, 3 order" : "Lines in 1, 2, 3 order. Click for newest on top"}
            aria-label={newestFirst ? "Sort lines ascending (1, 2, 3)" : "Sort lines newest first"}
            className={cn(
              "h-10 gap-1.5 shrink-0 bg-white text-sm font-bold",
              newestFirst ? "border-black/20" : "border-blue-500 bg-blue-50 text-blue-800 hover:bg-blue-100 hover:text-blue-800",
            )}
          >
            {newestFirst ? <ArrowDown10 className="h-4 w-4" /> : <ArrowDown01 className="h-4 w-4" />}
            {newestFirst ? "Newest" : "1→9"}
          </Button>
        )}

        {onAddNewProduct && (
          <Button
            type="button"
            variant="outline"
            onClick={onAddNewProduct}
            className="h-10 gap-1.5 shrink-0 border-black/20 bg-white text-sm font-bold"
          >
            <Plus className="h-4 w-4" />
            Add Product
          </Button>
        )}

        {totalQty !== undefined && (
          <div className="entry-bill-total-qty flex items-center gap-2 bg-black text-white px-4 py-2 rounded-lg ml-auto shrink-0">
            <span className="text-[12px] font-bold opacity-80">Total Qty</span>
            <span className="font-black tabular-nums text-[16px]">{totalQty}</span>
          </div>
        )}
      </div>
    </section>
  );
}
