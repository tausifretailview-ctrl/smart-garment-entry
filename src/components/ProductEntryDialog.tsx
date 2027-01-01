import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { NO_BARCODE_SOURCE } from "@/lib/noBarcodeMode";
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { fetchProductAttributeLists, type AttributeListsDb } from "@/lib/data/productAttributeLists";
import { cleanProductName } from "@/utils/productNameMerge";
import { useQueryClient } from "@tanstack/react-query";
import { IMEIScanDialog } from "@/components/IMEIScanDialog";
import { createPortal } from "react-dom";
import { PurchaseToolbarSearchDropdown } from "@/components/purchase/PurchaseSearchResults";
import { searchCopyFromProducts, type CopyFromSearchRow } from "@/lib/data/copyFromProductSearch";
import { readWholesalePurchaseOptions } from "@/utils/wholesalePurchaseOptions";
import { filterVariantsToTier, purchaseGroupTierFilter, variantFreshness, type PurchaseTierFilter } from "@/utils/purchaseProductSearchGroup";
import { cn } from "@/lib/utils";
import { canonicalizeProductBrand } from "@/utils/productBrandUtils";
import {
  getRequiresImeiFormDefault,
  hasRequiresImeiStoredPreference,
  rememberRequiresImeiFormChoice,
} from "@/utils/productRequiresImei";
import { supabase } from "@/integrations/supabase/client";
import { insertProductsPreferringPurchaseFlag } from "@/utils/productCreatedInPurchaseColumn";
import {
  isMissingPricingSaleDiscPercentColumn,
  omitPricingSaleDiscPercentField,
} from "@/utils/pricingSaleDiscPercentColumn";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { BrandMarkdownDialog } from "@/components/BrandMarkdownDialog";
import { normalizeBrandKey, parseProductMarkdownInput } from "@/lib/markdown";
import {
  brandMarkdownMap,
  invalidateMarkdownQueries,
  saveProductMarkdown,
  useBrandMarkdowns,
} from "@/lib/data/markdowns";
import { ToastAction } from "@/components/ui/toast";
import { invalidateProductDashboardQueries } from "@/utils/invalidateDashboardQueries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalculatorInput } from "@/components/ui/calculator-input";
import { Label } from "@/components/ui/label";
import {
  applyPurchaseMarkupPricing,
  calcSaleFromMrp,
  normalizePricingSaleDiscPercent,
  pricingSaleDiscPercentInputValue,
  saleDiscPercentFromMrp,
  variantSaleForNewMrp,
} from "@/utils/productPricingCalc";
import {
  resolveGarmentGstForLine,
  isGarmentGstAutoBumped,
  getGarmentGstThreshold,
  hasConfiguredDefaultTaxRate,
  normalizeGstPercent,
  readConfiguredDefaultTaxRate,
  type GarmentGstRuleSettings,
} from "@/utils/gstRules";
import { NO_SIZE_GROUP_ID, resolveDefaultSizeGroupId } from "@/utils/defaultSizeGroup";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Switch } from "@/components/ui/switch";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Loader2, Package, Barcode, Plus, Edit, Trash2, ImagePlus, X, Search, Copy, ChevronUp, Check, Smartphone } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { validateProduct } from "@/lib/validations";
import { UOM_OPTIONS, DEFAULT_UOM, isDecimalUOM } from "@/constants/uom";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { useProductFieldSettings, type ProductFieldKey } from "@/hooks/useSettings";
import {
  findBarcodeConflictsInOrg,
  formatBarcodeConflictMessage,
} from "@/utils/barcodeValidation";
import {
  findSameNameProductsInOrg,
  pickPreferredSameNameProduct,
  filterSameProductIdentity,
  pickUnusedSameNameProduct,
  normalizeProductNameKey,
  findProductNameMatch,
  productNameMatchKey,
  type SameNameProductMatch,
} from "@/utils/productNameDedupe";
import {
  ensureFreshGeneratedBarcode,
  ensureFreshGeneratedBarcodes,
  isBarcodeCollisionError,
} from "@/utils/barcodeCollisionGuard";
import { buildMasterOnlySaleOrderVariants } from "@/utils/saleOrderMasterProductVariants";
import { accessoryVariantCollapseKey } from "@/utils/purchaseImportBarcodeTier";
import type {
  UseExistingProductPayload,
  UseExistingProductSizesPayload,
} from "@/utils/purchaseUseExistingProduct";
import {
  clearProductEntryUnsavedDraft,
  productEntryDraftIsMeaningful,
  readProductEntryUnsavedDraft,
  restoredProductVariantLockMatches,
  writeProductEntryUnsavedDraft,
  type ProductEntryUnsavedDraft,
} from "@/utils/productEntryUnsavedDraft";
import { expandRowsIntoPieces, isPerPieceBarcodeEnabled, isPerPieceMeasuredUom } from "@/utils/purchasePerPieceBarcode";
import { generateNextBarcodes } from "@/lib/data/barcodeSeries";
import { nextServiceBarcode } from "@/lib/data/serviceBarcodeSeries";
import {
  fetchGroupBarcodeForProductName,
  fillBlankBarcodesWithGroupBarcode,
  type OrgGroupBarcodesDb,
} from "@/lib/data/orgGroupBarcodes";
import { colorSuggestEnterOrTab } from "@/utils/colorSuggestKeys";
import { getOrgSettingsRow } from "@/hooks/useSettings";
import { readSizeGroups, refreshSizeGroupsCache } from "@/lib/data/sizeGroups";
import { bestEffortWrite } from "@/lib/rollbackStep";

type ProductType = 'goods' | 'service' | 'combo';

interface SizeGroup {
  id: string;
  group_name: string;
  sizes: string[];
}

interface ProductVariant {
  id?: string;
  color: string;
  size: string;
  pur_price: number;
  sale_price: number;
  mrp: number | null;
  barcode: string;
  /** Set when barcode is assigned — user scan/type vs the shop's barcode series (generateNextBarcodes). */
  barcode_source?: "external" | "generated";
  active: boolean;
  opening_qty: number;
  purchase_qty?: number;
}

type VariantBarcodeSource = NonNullable<ProductVariant["barcode_source"]>;

/** User scanned or typed into a barcode / shared-EAN / IMEI field. */
function variantWithExternalBarcode<T extends ProductVariant>(variant: T, barcode: string): T {
  const trimmed = barcode.trim();
  if (!trimmed) {
    const { barcode_source: _drop, ...rest } = variant;
    return { ...(rest as object), barcode: "" } as T;
  }
  return { ...variant, barcode: trimmed, barcode_source: "external" };
}

/** Value from the shop's barcode series (generateNextBarcodes). */
function variantWithGeneratedBarcode<T extends ProductVariant>(variant: T, barcode: string): T {
  return { ...variant, barcode, barcode_source: "generated" };
}

/** Sentinel size_group_id for "no sizes" products (single "None" variant). */
const NO_SIZE_GROUP = NO_SIZE_GROUP_ID;

interface ProductForm {
  product_type: ProductType;
  product_name: string;
  category: string;
  brand: string;
  style: string;
  colors: string[];
  size_group_id: string;
  hsn_code: string;
  gst_per: number;
  purchase_gst_percent: number;
  sale_gst_percent: number;
  uom: string; // Unit of Measurement
  default_pur_price: number | undefined;
  default_sale_price: number | undefined;
  default_mrp: number | undefined;
  default_pur_discount: number | undefined;
  default_sale_discount: number | undefined;
  status: string;
  /** Mobile ERP only — unique IMEI/serial per unit. Column default true; form may remember last/category. */
  requires_imei: boolean;
}

interface MobileERPModeConfig {
  enabled: boolean;
  imei_scan_enforcement: boolean;
  locked_size_qty: boolean;
  imei_min_length: number;
  imei_max_length: number;
}

interface ProductEntryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onProductCreated: (product: {
    id: string;
    product_name: string;
    brand: string | null;
    category: string | null;
    gst_per: number;
    purchase_gst_percent?: number;
    sale_gst_percent?: number;
    hsn_code: string | null;
    color: string | null;
    style?: string | null;
    uom?: string | null;
    purchase_discount_type?: string | null;
    purchase_discount_value?: number | null;
    requires_imei?: boolean;
    variants: any[];
  }) => void;
  hideOpeningQty?: boolean;
  isDcPurchase?: boolean;
  isAutoBarcode?: boolean;
  /** Wholesale, no barcode (src/lib/noBarcodeMode.ts): never ask for or make a barcode. */
  noBarcode?: boolean;
  mobileERPMode?: MobileERPModeConfig;
  /** Prefill barcode / shared EAN when opened from a purchase search-bar miss. */
  initialBarcode?: string;
  /** Close dialog and add the existing master product to the bill (PurchaseEntry). */
  onUseExistingProduct?: (payload: UseExistingProductPayload) => void;
  /**
   * "Product already exists?" → "Use existing instead": close the form and put the
   * typed size rows (qty + rates) on the bill against the existing product (PurchaseEntry).
   */
  onUseExistingProductSizes?: (payload: UseExistingProductSizesPayload) => void;
  /** Tag the new master so purchase-bill delete can recycle it when it has no other history. */
  createdInPurchase?: boolean;
  /**
   * Sale Order: create the product master only — every size/colour with 0 stock,
   * no opening qty and purchase price optional. Stock arrives later from the
   * Purchase Bill, which picks this same product from search.
   */
  masterOnly?: boolean;
  /**
   * Heading of the master-only form when it is not opened from a Sale Order (Manufacturing:
   * stock arrives from the lot's ready pieces, never from a purchase bill).
   */
  masterOnlyNote?: { title: string; description: string; saveLabel?: string };
}

export type { UseExistingProductPayload, UseExistingProductSizesPayload };

/** Move focus to the next visible field in the product entry form (Enter-as-Tab). */
function focusNextFieldInProductForm(currentEl: HTMLElement) {
  const form = currentEl.closest("[data-product-form]");
  if (!form) return;
  const focusable = Array.from(
    form.querySelectorAll<HTMLElement>(
      'input:not([type="hidden"]):not([type="file"]):not(:disabled):not([tabindex="-1"]), select:not(:disabled), textarea:not(:disabled), [role="combobox"]:not(:disabled)',
    ),
  ).filter(
    (el) => el.offsetParent !== null && !el.closest(".hidden") && el.tabIndex !== -1,
  );
  const idx = focusable.indexOf(currentEl);
  if (idx >= 0 && idx < focusable.length - 1) {
    focusable[idx + 1].focus();
  }
}

type ProductSuggestionCache = {
  productNames: string[];
  categories: string[];
  brands: string[];
  hsnCodes: string[];
  styles: string[];
  colors: string[];
};

const EMPTY_SUGGESTION_CACHE: ProductSuggestionCache = {
  productNames: [],
  categories: [],
  brands: [],
  hsnCodes: [],
  styles: [],
  colors: [],
};

function productSuggestionCacheKey(orgId: string) {
  return `product_entry_suggestions_${orgId}`;
}

function loadProductSuggestionCache(orgId: string): ProductSuggestionCache {
  try {
    const raw = localStorage.getItem(productSuggestionCacheKey(orgId));
    if (!raw) return { ...EMPTY_SUGGESTION_CACHE };
    const parsed = JSON.parse(raw) as Partial<ProductSuggestionCache>;
    return {
      productNames: parsed.productNames ?? [],
      categories: parsed.categories ?? [],
      brands: parsed.brands ?? [],
      hsnCodes: parsed.hsnCodes ?? [],
      styles: parsed.styles ?? [],
      colors: parsed.colors ?? [],
    };
  } catch {
    return { ...EMPTY_SUGGESTION_CACHE };
  }
}

function saveProductSuggestionCache(orgId: string, cache: ProductSuggestionCache) {
  try {
    localStorage.setItem(productSuggestionCacheKey(orgId), JSON.stringify(cache));
  } catch {
    // non-blocking
  }
}

/**
 * Last suggestion refresh per shop for this app session. Opening Add Product
 * again within the window reuses the saved list (new entries are appended on
 * save) instead of re-reading products + up to 5,000 variant rows.
 */
const SUGGESTION_REFRESH_MS = 10 * 60 * 1000;
const suggestionsRefreshedAt = new Map<string, number>();

function appendUniqueSorted(list: string[], value: string | null | undefined): string[] {
  const trimmed = value?.trim();
  if (!trimmed) return list;
  if (list.some((item) => item.toLowerCase() === trimmed.toLowerCase())) return list;
  return [...list, trimmed].sort((a, b) => a.localeCompare(b));
}

function mergeSortedUnique(...lists: string[][]): string[] {
  return [...new Set(lists.flat().map((v) => v.trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  );
}

/** Searchable suggestions with free-text entry (not restricted to list values). */
function FreeTextFieldCombobox({
  id,
  value,
  onChange,
  options,
  placeholder,
  onKeyDown,
  onValueCommitted,
  onOptionPicked,
  inputRef: externalInputRef,
  className,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: string[];
  placeholder?: string;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onValueCommitted?: (value: string) => void;
  /** Fired when the value set is one of the listed options (click, or Enter on a highlighted/typed exact match). */
  onOptionPicked?: (value: string) => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(0);
  const internalInputRef = useRef<HTMLInputElement>(null);
  const inputRef = externalInputRef ?? internalInputRef;
  const listRef = useRef<HTMLDivElement>(null);
  // Skip the next focus-triggered open (set right after a click-select so the
  // refocus below doesn't immediately reopen the just-dismissed list).
  const suppressOpenRef = useRef(false);

  const filteredOptions = useMemo(() => {
    const query = value.trim().toLowerCase();
    const list = query
      ? options.filter((opt) => opt.toLowerCase().includes(query))
      : options;
    return list.slice(0, 50);
  }, [options, value]);

  const typedTrimmed = value.trim();
  const exactMatch = typedTrimmed
    ? options.some((opt) => opt.toLowerCase() === typedTrimmed.toLowerCase())
    : false;

  const displayItems = useMemo(() => {
    const items: { value: string; label: string }[] = [];
    if (typedTrimmed && !exactMatch) {
      items.push({ value: typedTrimmed, label: `Use "${typedTrimmed}"` });
    }
    for (const opt of filteredOptions) {
      items.push({ value: opt, label: opt });
    }
    return items;
  }, [typedTrimmed, exactMatch, filteredOptions]);

  useEffect(() => {
    setHighlightIndex(0);
  }, [value, open, displayItems.length]);

  useEffect(() => {
    if (!open || displayItems.length === 0) return;
    const el = listRef.current?.querySelector(`[data-combobox-item="${highlightIndex}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [highlightIndex, open, displayItems.length]);

  const findListedOption = (val: string) => {
    const key = val.trim().toLowerCase();
    if (!key) return undefined;
    return options.find((opt) => opt.trim().toLowerCase() === key);
  };

  const handleSelect = (selected: string) => {
    onChange(selected);
    onValueCommitted?.(selected);
    const listed = findListedOption(selected);
    if (listed) onOptionPicked?.(listed);
    setOpen(false);
    suppressOpenRef.current = true;
    inputRef.current?.focus();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setOpen(false);
      e.stopPropagation();
      return;
    }

    if (open && displayItems.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        setHighlightIndex((i) => Math.min(i + 1, displayItems.length - 1));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        setHighlightIndex((i) => Math.max(i - 1, 0));
        return;
      }
    }

    if (e.key === "ArrowDown" && !open && displayItems.length > 0) {
      e.preventDefault();
      setOpen(true);
      return;
    }

    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      // Accept an explicitly arrow-highlighted suggestion that differs from the
      // typed text, then close the list and advance to the next field in one Enter.
      let accepted = value;
      if (open && displayItems.length > 0) {
        const item = displayItems[highlightIndex];
        if (
          highlightIndex > 0 &&
          item &&
          value.trim().toLowerCase() !== item.value.trim().toLowerCase()
        ) {
          onChange(item.value);
          accepted = item.value;
        }
      }
      const listed = findListedOption(accepted);
      if (listed) onOptionPicked?.(listed);
      setOpen(false);
      suppressOpenRef.current = true;
      onKeyDown?.(e);
      return;
    }

    onKeyDown?.(e);
  };

  return (
    <div data-combobox-root>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverAnchor asChild>
          <Input
            ref={inputRef}
            id={id}
            value={value}
            data-combobox-open={open ? "true" : "false"}
            onChange={(e) => {
              onChange(e.target.value);
              setOpen(true);
            }}
            onFocus={() => {
              if (suppressOpenRef.current) {
                suppressOpenRef.current = false;
                return;
              }
              setOpen(true);
            }}
            onKeyDown={handleInputKeyDown}
            onBlur={() => {
              const trimmed = value.trim();
              if (trimmed) onValueCommitted?.(trimmed);
            }}
            placeholder={placeholder}
            autoComplete="off"
            className={className}
          />
        </PopoverAnchor>
        <PopoverContent
          className="z-[200] w-[var(--radix-popover-trigger-width)] p-0"
          align="start"
          onOpenAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => {
            if (inputRef.current?.contains(e.target as Node)) {
              e.preventDefault();
            }
          }}
        >
          <Command shouldFilter={false}>
            <CommandList ref={listRef} className="max-h-48">
              {displayItems.length > 0 ? (
                <CommandGroup>
                  {displayItems.map((item, idx) => (
                    <CommandItem
                      key={`${item.value}-${idx}`}
                      value={item.value}
                      data-combobox-item={idx}
                      className={cn(idx === highlightIndex && "bg-accent text-accent-foreground")}
                      onSelect={() => handleSelect(item.value)}
                      onMouseEnter={() => setHighlightIndex(idx)}
                    >
                      {item.label}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : (
                !typedTrimmed && <CommandEmpty>No previous values</CommandEmpty>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}

/**
 * Colour entry with a dropdown of the shop's saved colours. Opens on focus, filters as
 * the user types, and a click / Enter on a suggestion adds it as a chip. A brand-new
 * colour can still be typed and added; comma-separated typing keeps working.
 */
function ColorSuggestInput({
  value,
  onChange,
  options,
  selected,
  onAdd,
  onRemoveLast,
  onEnterEmpty,
  placeholder,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  options: string[];
  selected: string[];
  onAdd: (raw: string) => void;
  onRemoveLast: () => void;
  onEnterEmpty: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  placeholder?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const suppressOpenRef = useRef(false);
  // Arrow keys used in the open list since it opened / the text changed (Enter then picks).
  const navigatedRef = useRef(false);

  // Only the text after the last comma is being typed right now.
  const query = (value.split(",").pop() ?? "").trim();

  const available = useMemo(() => {
    const taken = new Set(selected.map((c) => c.toLowerCase()));
    return options.filter((opt) => !taken.has(opt.toLowerCase()));
  }, [options, selected]);

  const displayItems = useMemo(() => {
    const q = query.toLowerCase();
    const matches = q ? available.filter((opt) => opt.toLowerCase().includes(q)) : available;
    // Colours that start with the typed text first.
    const sorted = q
      ? [...matches].sort((a, b) => Number(!a.toLowerCase().startsWith(q)) - Number(!b.toLowerCase().startsWith(q)))
      : matches;
    const items: { value: string; label: string; isNew?: boolean }[] = [];
    const exact = q ? options.some((opt) => opt.toLowerCase() === q) : false;
    if (query && !exact) items.push({ value: query, label: `Add new colour "${query}"`, isNew: true });
    for (const opt of sorted.slice(0, 100)) items.push({ value: opt, label: opt });
    return items;
  }, [available, options, query]);

  useEffect(() => {
    setHighlightIndex(0);
  }, [value, open, displayItems.length]);

  useEffect(() => {
    navigatedRef.current = false;
  }, [value]);

  useEffect(() => {
    if (!open) navigatedRef.current = false;
  }, [open]);

  useEffect(() => {
    if (!open || displayItems.length === 0) return;
    const el = listRef.current?.querySelector(`[data-combobox-item="${highlightIndex}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [highlightIndex, open, displayItems.length]);

  const pick = (picked: string) => {
    const head = value.includes(",") ? value.slice(0, value.lastIndexOf(",") + 1) : "";
    // A colour was just added: the next Enter / Tab (without arrowing again) closes the list
    // and moves to the next field, instead of adding whatever is highlighted now.
    navigatedRef.current = false;
    onAdd(`${head}${picked}`);
    // Refocusing after a mouse pick must not reopen the list (onFocus skips once).
    if (document.activeElement !== inputRef.current) suppressOpenRef.current = true;
    inputRef.current?.focus();
    // Close the list after a pick so the chosen colour chip below the box is visible.
    // Click, type or Arrow Down in the box opens the list again for the next colour.
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" && open) {
      setOpen(false);
      e.stopPropagation();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      navigatedRef.current = true;
      if (!open) setOpen(true);
      else setHighlightIndex((i) => Math.min(i + 1, displayItems.length - 1));
      return;
    }
    if (e.key === "ArrowUp" && open) {
      e.preventDefault();
      e.stopPropagation();
      navigatedRef.current = true;
      setHighlightIndex((i) => Math.max(i - 1, 0));
      return;
    }
    if (e.key === "Enter" || e.key === "Tab") {
      const action = colorSuggestEnterOrTab({
        key: e.key,
        value,
        open,
        navigated: navigatedRef.current,
        items: displayItems,
        highlightIndex,
      });
      if (action.kind === "pick" || action.kind === "add-typed") {
        e.preventDefault();
        e.stopPropagation();
        if (action.kind === "pick") pick(action.value);
        else {
          onAdd(value);
          setOpen(false);
        }
        return;
      }
      setOpen(false);
      if (action.kind === "enter-empty") {
        e.preventDefault();
        e.stopPropagation();
        onEnterEmpty(e);
      }
      return;
    }
    if (e.key === "Backspace" && !value && selected.length > 0) {
      onRemoveLast();
    }
  };

  return (
    <div data-combobox-root className="flex-1 min-w-0">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverAnchor asChild>
          <Input
            ref={inputRef}
            value={value}
            data-combobox-open={open ? "true" : "false"}
            onChange={(e) => {
              const val = e.target.value;
              setOpen(true);
              // Typing a comma finishes the colours before it.
              if (val.endsWith(",") || val.endsWith(", ")) {
                onAdd(val);
                return;
              }
              onChange(val);
            }}
            onFocus={() => {
              if (suppressOpenRef.current) {
                suppressOpenRef.current = false;
                return;
              }
              setOpen(true);
            }}
            onClick={() => setOpen(true)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            autoComplete="off"
            className={className}
          />
        </PopoverAnchor>
        <PopoverContent
          className="z-[200] w-[var(--radix-popover-trigger-width)] min-w-[12rem] p-0"
          align="start"
          onOpenAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => {
            if (inputRef.current?.contains(e.target as Node)) {
              e.preventDefault();
            }
          }}
        >
          <Command shouldFilter={false}>
            <CommandList ref={listRef} className="max-h-56">
              {displayItems.length > 0 ? (
                <CommandGroup heading={query ? undefined : "Saved colours"}>
                  {displayItems.map((item, idx) => (
                    <CommandItem
                      key={`${item.value}-${idx}`}
                      value={`${item.value}-${idx}`}
                      data-combobox-item={idx}
                      className={cn(
                        idx === highlightIndex && "bg-accent text-accent-foreground",
                        item.isNew && "font-medium text-primary",
                      )}
                      onSelect={() => pick(item.value)}
                      onMouseEnter={() => setHighlightIndex(idx)}
                    >
                      {item.label}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : (
                <CommandEmpty>{options.length ? "All saved colours added" : "No saved colours yet"}</CommandEmpty>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}

export const ProductEntryDialog = ({
  open,
  onOpenChange,
  onProductCreated,
  hideOpeningQty,
  isDcPurchase,
  isAutoBarcode = true,
  noBarcode = false,
  mobileERPMode,
  initialBarcode = "",
  onUseExistingProduct,
  onUseExistingProductSizes,
  createdInPurchase = false,
  masterOnly = false,
  masterOnlyNote,
}: ProductEntryDialogProps) => {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganization();
  const { loading: authLoading, session } = useAuth();
  const { isColumnVisible } = useUserPermissions();
  const [loading, setLoading] = useState(false);
  /** Set synchronously on the first click so a second click (or Enter) while the
   *  name / barcode checks are still running can't create the product twice. */
  const saveInFlightRef = useRef(false);
  const [sizeGroups, setSizeGroups] = useState<SizeGroup[]>([]);
  const [loadingSizeGroups, setLoadingSizeGroups] = useState(false);
  const [sizeGroupsError, setSizeGroupsError] = useState<string | null>(null);
  const [previousValuesError, setPreviousValuesError] = useState<string | null>(null);
  const [variants, setVariants] = useState<ProductVariant[]>([]);
  const [showVariants, setShowVariants] = useState(false);
  /** Live duplicate check against product master (debounced). */
  const [barcodeConflict, setBarcodeConflict] = useState<{
    barcode: string;
    productName: string;
  } | null>(null);
  const barcodeConflictTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Name-dupe gate: same normalized name + category already in the org. Bypass is an explicit second click. */
  const [showNameDupeDialog, setShowNameDupeDialog] = useState(false);
  const [nameDupeMatches, setNameDupeMatches] = useState<SameNameProductMatch[]>([]);
  // Purchase: the name box still holds the last product's name (pre-filled on open) and
  // Save would add a new colour to that product. Ask before doing it (JINDAL, 21 Dec 2026:
  // FLINT Beige barcodes went silently onto TIGER).
  const [prefilledNameReuse, setPrefilledNameReuse] = useState<
    { productId: string; productName: string; newColours: string[] } | null
  >(null);
  /** True once the user typed or picked the Product Name in this opening of the window. */
  const productNameTouchedRef = useRef(false);
  /** Name put in the box from the last product when the window opened ("" = none). */
  const prefilledProductNameRef = useRef("");
  /** Reuse already confirmed for this product id in this opening. */
  const prefilledReuseConfirmedRef = useRef<string | null>(null);
  // Ref, not state: "Create anyway" re-runs handleSave in the same render, and
  // state would still hold the old key there, so the warning reopened forever.
  const nameDupeConfirmedKeyRef = useRef<string | null>(null);
  const initialBarcodeAppliedRef = useRef(false);
  const productFieldSettings = useProductFieldSettings();
  const [showMrp, setShowMrp] = useState(false);
  /**
   * True only once settings have loaded and the shop's MRP setting is OFF. The MRP box is
   * hidden then, yet "last product" pre-fill can still carry an old MRP into the new item
   * unseen, which POS later shows as MRP total + discount. Save strips MRP in that case.
   * Stays false while settings are unknown so a failed load never wipes a real MRP.
   */
  const mrpSettingOffRef = useRef(false);
  /** Ephemeral Sale Disc % for MRP→Sale pricing only — never persisted to sale_discount_*. */
  const [pricingDiscPercent, setPricingDiscPercent] = useState("");
  /**
   * Sale Disc % typed on a Variant Details row (key colour|size), kept with the MRP / Sale Price it
   * gave so the box shows what was typed (not 12.99 for 13); ignored once either price changes.
   */
  const [variantDiscTyped, setVariantDiscTyped] = useState<
    Record<string, { text: string; mrp: number | null | undefined; sale: number }>
  >({});
  const [showDiscountFields, setShowDiscountFields] = useState(false);
  /** Markdown % for the Sale Bill ("" = follow the brand's markdown). Saved to products.markdown_percent. */
  const [markdownInput, setMarkdownInput] = useState("");
  const [showBrandMarkdown, setShowBrandMarkdown] = useState(false);
  /** Settings → Purchase → "Markdown % on products". Off: the field is hidden (saved values stay). */
  const [markdownFieldEnabled, setMarkdownFieldEnabled] = useState(false);
  const { data: brandMarkdownRows = [] } = useBrandMarkdowns({ enabled: open });
  const [garmentGstSettings, setGarmentGstSettings] = useState<GarmentGstRuleSettings>({});
 const [cursorAfterStyle, setCursorAfterStyle] = useState<'pur_price' | 'hsn'>('pur_price');
  /** Settings → Purchase → "Cursor after last size qty": Add to Bill (default) or 1st size Pur Price. */
  const [cursorAfterSizeQty, setCursorAfterSizeQty] = useState<'add_to_bill' | 'pur_price'>('add_to_bill');
  const purGstRef = useRef<HTMLButtonElement>(null);
  const saleGstRef = useRef<HTMLButtonElement>(null);
  const productNameInputRef = useRef<HTMLInputElement>(null);
  const variantsSectionRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const [showCreateSizeGroup, setShowCreateSizeGroup] = useState(false);
  const [newSizeGroup, setNewSizeGroup] = useState({ group_name: "", sizes: "" });
  const [productImage, setProductImage] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [creatingSizeGroup, setCreatingSizeGroup] = useState(false);
  const [selectedSizes, setSelectedSizes] = useState<string[]>([]);
  const [rollWiseMtrEnabled, setRollWiseMtrEnabled] = useState(false);
  /** Settings > Purchase: every piece of a size row gets its own barcode (purchase only). */
  const [perPieceBarcodeEnabled, setPerPieceBarcodeEnabled] = useState(false);
  const [colorRollLengths, setColorRollLengths] = useState<Record<string, string>>({});
  const [disabledSizes, setDisabledSizes] = useState<Set<string>>(new Set());
  const [customSizes, setCustomSizes] = useState<string[]>([]);
  const [customSizeInput, setCustomSizeInput] = useState("");
  /** Purchase Add New Product: more size groups picked after the first one (their sizes live in customSizes). */
  const [extraSizeGroupIds, setExtraSizeGroupIds] = useState<string[]>([]);
  const autoBarcodePending = useRef(false);
  const prevPurchaseQtyTotalRef = useRef(0);
  const restoredVariantLockRef = useRef<{
    sizeGroupId: string;
    colorsKey: string;
    customSizesKey: string;
    mobileERPQty: number;
  } | null>(null);
  const skipUnsavedDraftPersistRef = useRef(false);
  /** True when this open restored an unsaved draft: shop defaults must not overwrite it. */
  const restoredUnsavedDraftRef = useRef(false);

  // Purchase bill: after first qty entry, scroll variant details into view
  useEffect(() => {
    if (!open || !hideOpeningQty) return;
    const totalQty = variants.reduce((s, v) => s + (v.purchase_qty || 0), 0);
    if (prevPurchaseQtyTotalRef.current === 0 && totalQty > 0) {
      requestAnimationFrame(() => {
        variantsSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    }
    prevPurchaseQtyTotalRef.current = totalQty;
  }, [open, hideOpeningQty, variants]);
  
  // Mobile ERP: qty input & IMEI scan
  const [mobileERPQty, setMobileERPQty] = useState<number>(1);
  // Mobile ERP "Normal product": a local item with no maker barcode (accessories etc.). Saved like
  // an accessory (IMEI off, one SKU), and its barcode is generated automatically on save.
  const [mobileLocalItem, setMobileLocalItem] = useState(false);
  const [imeiScanOpen, setImeiScanOpen] = useState(false);
  const [imeiScanColor, setImeiScanColor] = useState<string>("");
  
  // Service products: show the next number of the shop's own service series (1, 2, 3 ...) in the
  // barcode box right away; the user can overwrite it. Goods keep the normal series.
  const serviceBarcodeReqRef = useRef(0);
  /** Bumped when Service → Goods, so the size grid rows are made again for the picked size group. */
  const [variantRebuildTick, setVariantRebuildTick] = useState(0);
  const prefillServiceBarcode = () => {
    if (noBarcode || !currentOrganization?.id) {
      if (isAutoBarcode) autoBarcodePending.current = true;
      return;
    }
    const req = ++serviceBarcodeReqRef.current;
    void nextServiceBarcode(currentOrganization.id)
      .catch((e) => {
        console.error("Service barcode lookup failed:", e);
        return "";
      })
      .then((code) => {
        if (req !== serviceBarcodeReqRef.current) return;
        if (!code) {
          // No service number: fall back to the normal series (now, or on save in purchase).
          if (isAutoBarcode) {
            autoBarcodePending.current = true;
            setVariants((prev) => [...prev]);
          }
          return;
        }
        setVariants((prev) =>
          prev.length === 1 && prev[0].size === "None" && !String(prev[0].barcode || "").trim()
            ? [variantWithGeneratedBarcode(prev[0], code)]
            : prev,
        );
      });
  };

  // Auto-generate barcodes when variants are created with empty barcodes (only in auto mode)
  // In purchase context (hideOpeningQty), defer barcode generation to save time — only for sizes with qty > 0
  useEffect(() => {
    if (!isAutoBarcode) return; // Skip auto-generation in scan/manual mode
    if (hideOpeningQty) return; // In purchase context, barcodes generated at save time
    if (autoBarcodePending.current && variants.length > 0 && variants.some(v => !v.barcode)) {
      autoBarcodePending.current = false;
      // Trigger auto barcode generation
      (async () => {
        try {
          const updated = [...variants];
          const blankAt = updated.flatMap((v, i) => (v.barcode ? [] : [i]));
          const codes = currentOrganization?.id
            ? await generateNextBarcodes(currentOrganization.id, blankAt.length)
            : [];
          blankAt.forEach((at, k) => {
            if (codes[k]) updated[at] = variantWithGeneratedBarcode(updated[at], codes[k]);
          });
          setVariants(updated);
        } catch (e) {
          console.error('Auto barcode generation failed:', e);
        }
      })();
    }
  }, [variants, isAutoBarcode, hideOpeningQty]);

  // Copy from existing product
  const [copySearch, setCopySearch] = useState("");
  const [copyResults, setCopyResults] = useState<CopyFromSearchRow[]>([]);
  // Same rows as the Purchase Bill search: Settings → Purchase "search shows product name only",
  // "hide category / style / brand" and "show MRP" (Tausif, 29 Dec 2026).
  const [copySearchOpts, setCopySearchOpts] = useState({ nameOnly: false, hideCategoryStyleBrand: false, showMrp: false });
  const [showCopyDropdown, setShowCopyDropdown] = useState(false);
  const [copyLoading, setCopyLoading] = useState(false);
  const [copySelectedIndex, setCopySelectedIndex] = useState(-1);
  const copyInputRef = useRef<HTMLInputElement>(null);
  const copyDropdownRef = useRef<HTMLDivElement>(null);
  const [copyDropdownPos, setCopyDropdownPos] = useState({ top: 0, left: 0, width: 0 });

  // Previous values for dropdowns
  const [productNames, setProductNames] = useState<string[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [brands, setBrands] = useState<string[]>([]);
  const [hsnCodes, setHsnCodes] = useState<string[]>([]);
  const [styles, setStyles] = useState<string[]>([]);
  const [existingColors, setExistingColors] = useState<string[]>([]);

  const applySuggestionCache = useCallback((cache: ProductSuggestionCache) => {
    setProductNames(cache.productNames);
    setCategories(cache.categories);
    setBrands(cache.brands);
    setHsnCodes(cache.hsnCodes);
    setStyles(cache.styles);
    setExistingColors(cache.colors);
  }, []);

  const commitPreviousValue = useCallback(
    (field: keyof ProductSuggestionCache, value: string | null | undefined) => {
      if (!currentOrganization?.id) return;
      const trimmed = value?.trim();
      if (!trimmed) return;

      const orgId = currentOrganization.id;
      const cache = loadProductSuggestionCache(orgId);
      const next: ProductSuggestionCache = {
        ...cache,
        [field]: appendUniqueSorted(cache[field], trimmed),
      };
      saveProductSuggestionCache(orgId, next);

      switch (field) {
        case "productNames":
          setProductNames(next.productNames);
          break;
        case "categories":
          setCategories(next.categories);
          break;
        case "brands":
          setBrands(next.brands);
          break;
        case "hsnCodes":
          setHsnCodes(next.hsnCodes);
          break;
        case "styles":
          setStyles(next.styles);
          break;
        case "colors":
          setExistingColors(next.colors);
          break;
      }
    },
    [currentOrganization?.id],
  );

  const commitProductFormSuggestions = useCallback(
    (data: Pick<ProductForm, "product_name" | "category" | "brand" | "style" | "hsn_code" | "colors">) => {
      if (!currentOrganization?.id) return;
      const orgId = currentOrganization.id;
      const cache = loadProductSuggestionCache(orgId);
      const next: ProductSuggestionCache = {
        productNames: appendUniqueSorted(cache.productNames, data.product_name),
        categories: appendUniqueSorted(cache.categories, data.category),
        brands: appendUniqueSorted(cache.brands, data.brand),
        styles: appendUniqueSorted(cache.styles, data.style),
        hsnCodes: appendUniqueSorted(cache.hsnCodes, data.hsn_code),
        colors: data.colors.reduce(
          (list, color) => appendUniqueSorted(list, color),
          cache.colors,
        ),
      };
      saveProductSuggestionCache(orgId, next);
      applySuggestionCache(next);
    },
    [currentOrganization?.id, applySuggestionCache],
  );
  
  const [formData, setFormData] = useState<ProductForm>({
    product_type: "goods",
    product_name: "",
    category: "",
    brand: "",
    style: "",
    colors: [],
    size_group_id: "",
    hsn_code: "",
    gst_per: 18,
    purchase_gst_percent: 18,
    sale_gst_percent: 18,
    uom: DEFAULT_UOM,
    default_pur_price: undefined,
    default_sale_price: undefined,
    default_mrp: undefined,
    default_pur_discount: undefined,
    default_sale_discount: undefined,
    status: "active",
    requires_imei: getRequiresImeiFormDefault(""),
  });
  const [colorInput, setColorInput] = useState("");
  const [markupPercent, setMarkupPercent] = useState("");

  const buildUseExistingProductPayload = useCallback(
    (barcode: string, variantRows: ProductVariant[] = variants): UseExistingProductPayload => {
      const trimmed = barcode.trim();
      const row =
        variantRows.find((v) => String(v.barcode || "").trim() === trimmed) ??
        variantRows[0];
      const mrpValue =
        row?.mrp != null && Number(row.mrp) > 0
          ? Number(row.mrp)
          : formData.default_mrp;
      return {
        barcode: trimmed,
        pur_price: Number(row?.pur_price ?? formData.default_pur_price) || 0,
        sale_price: Number(row?.sale_price ?? formData.default_sale_price) || 0,
        ...(mrpValue != null && Number(mrpValue) > 0 ? { mrp: Number(mrpValue) } : {}),
        brand: formData.brand,
        style: formData.style,
      };
    },
    [
      variants,
      formData.brand,
      formData.style,
      formData.default_pur_price,
      formData.default_sale_price,
      formData.default_mrp,
    ],
  );

  // Name-dupe "Use existing instead": hand the typed size rows to the bill
  // against the existing product instead of just closing the warning.
  const useExistingProductForTypedSizes = (productId: string) => {
    setShowNameDupeDialog(false);
    if (!onUseExistingProductSizes) return;
    const rows = variants
      .filter(
        (v) =>
          (Number(v.purchase_qty) || 0) > 0 &&
          !disabledSizes.has(v.size) &&
          (formData.colors.length === 0 || !v.color || formData.colors.includes(v.color)),
      )
      .map((v) => ({
        size: v.size,
        color: v.color || "",
        qty: Number(v.purchase_qty) || 0,
        pur_price: Number(v.pur_price ?? formData.default_pur_price) || 0,
        sale_price: Number(v.sale_price ?? formData.default_sale_price) || 0,
        mrp:
          v.mrp != null && Number(v.mrp) > 0
            ? Number(v.mrp)
            : formData.default_mrp != null && Number(formData.default_mrp) > 0
              ? Number(formData.default_mrp)
              : null,
        // Keep the scanned IMEI / barcode: each serialised unit must stay its own item.
        barcode: String(v.barcode || "").trim(),
        barcode_source: v.barcode_source,
      }));
    // Reuse does not insert a product, so the new-master save never runs.
    // Still remember this form: press 1 opens the next window from it.
    rememberAddedProductForNextEntry();
    onUseExistingProductSizes({ productId, rows });
  };

  /** Colours on the typed qty rows that the product has no live size in (case-insensitive). */
  const coloursMissingOnProduct = async (productId: string): Promise<string[]> => {
    const typed = [
      ...new Set(
        variants
          .filter(
            (v) =>
              (Number(v.purchase_qty) || 0) > 0 &&
              !disabledSizes.has(v.size) &&
              (formData.colors.length === 0 || !v.color || formData.colors.includes(v.color)),
          )
          .map((v) => String(v.color || "").trim())
          .filter(Boolean),
      ),
    ];
    if (typed.length === 0) return [];
    const { data, error } = await supabase
      .from("product_variants")
      .select("color")
      .eq("product_id", productId)
      .is("deleted_at", null);
    if (error || !data) return [];
    const have = new Set(
      (data as Array<{ color: string | null }>).map((r) => String(r.color || "").trim().toLowerCase()),
    );
    return typed.filter((c) => !have.has(c.toLowerCase()));
  };

  // Resolve a size group by id. The "none" sentinel represents a product with no
  // sizes (sweet shops, supermarkets, etc.) — stored as a single "None" variant.
  const resolveSizeGroup = (id: string): SizeGroup | undefined =>
    id === NO_SIZE_GROUP
      ? { id: NO_SIZE_GROUP, group_name: "None", sizes: ["None"] }
      : sizeGroups.find((g) => g.id === id);

  // Reset form when dialog opens — restore unsaved accidental-close draft, else last saved product.
  useEffect(() => {
    if (open) {
      if (currentOrganization?.id) {
        applySuggestionCache(loadProductSuggestionCache(currentOrganization.id));
      }
      const skipRestore = Boolean((initialBarcode || "").trim());
      skipUnsavedDraftPersistRef.current = false;
      const draft =
        !skipRestore && currentOrganization?.id
          ? readProductEntryUnsavedDraft(currentOrganization.id)
          : null;
      restoredUnsavedDraftRef.current = Boolean(draft);
      if (draft) {
        applyUnsavedProductDraft(draft);
        toast({
          title: "Restored unsaved product",
          description: "The last Add Product details were kept after the window closed.",
          duration: 4000,
        });
      } else {
        resetForm();
      }
      productNameTouchedRef.current = Boolean(draft);
      prefilledReuseConfirmedRef.current = null;
      setPrefilledNameReuse(null);
      setCopySearch("");
      setCopyResults([]);
      setShowCopyDropdown(false);
      prevPurchaseQtyTotalRef.current = 0;
      // Auto-focus product name field. A name carried over from the last product is
      // selected, so typing a new name replaces it instead of being added to it.
      setTimeout(() => {
        const input = productNameInputRef.current;
        input?.focus();
        if (!draft && input?.value) input.select();
      }, 150);
    }
  }, [open, currentOrganization?.id, applySuggestionCache, initialBarcode]);

  // Gate network fetches on AuthContext.loading=false so they don't race a cold-start getSession.
  useEffect(() => {
    if (!open || authLoading || !session || !currentOrganization?.id) return;
    void retrySizeGroupSetup();
    void fetchPreviousValues();
    // Depend on the signed-in user, not the session object: the session object changes on every
    // token refresh (e.g. coming back to the tab/window), and re-running this rebuilt the Variant
    // Details rows and wiped barcodes typed by hand, and reset size group / GST to shop defaults.
  }, [open, currentOrganization?.id, authLoading, session?.user?.id]);

  // Name-dupe gate: fresh confirmation state each time the dialog opens.
  useEffect(() => {
    if (open) {
      nameDupeConfirmedKeyRef.current = null;
      setShowNameDupeDialog(false);
      setNameDupeMatches([]);
    }
  }, [open]);

  // Re-apply garment GST rule when settings load or sale price changes
  useEffect(() => {
    if (!open || !garmentGstSettings.garment_gst_rule_enabled) return;
    setFormData((prev) => {
      if (!prev.default_sale_price) return prev;
      const saleGst = resolveGarmentGstForLine(
        prev.default_sale_price,
        prev.purchase_gst_percent,
        prev.sale_gst_percent,
        garmentGstSettings,
      );
      if (saleGst === prev.sale_gst_percent) return prev;
      return { ...prev, sale_gst_percent: saleGst };
    });
  }, [open, garmentGstSettings, formData.default_sale_price, formData.purchase_gst_percent]);

  const holdRestoredProductVariants = restoredProductVariantLockMatches(
    restoredVariantLockRef.current,
    {
      sizeGroupId: formData.size_group_id,
      colors: formData.colors,
      customSizes,
      mobileERPQty,
    },
  );

  // Mobile ERP mode: auto-generate variants without needing a size group
  useEffect(() => {
    if (holdRestoredProductVariants) return;
    if (mobileERPMode?.locked_size_qty && hideOpeningQty && !formData.size_group_id) {
      const colorsToUse = formData.colors.length > 0 ? formData.colors : [""];
      const sharedBarcode = "";
      let newVariants: ProductVariant[];
      if (formData.requires_imei === false) {
        const qty = Math.max(1, mobileERPQty);
        newVariants = colorsToUse.flatMap((color) =>
          Array.from({ length: qty }, (_, i) => ({
            color,
            size: qty === 1 ? "None" : `Unit-${i + 1}`,
            pur_price: formData.default_pur_price ?? 0,
            sale_price: formData.default_sale_price ?? 0,
            mrp: formData.default_mrp ?? null,
            barcode: sharedBarcode,
            active: true,
            opening_qty: 0,
            purchase_qty: 1,
          })),
        );
      } else {
        newVariants = colorsToUse.map((color) => ({
          color,
          size: "None",
          pur_price: formData.default_pur_price ?? 0,
          sale_price: formData.default_sale_price ?? 0,
          mrp: formData.default_mrp ?? null,
          barcode: "",
          active: true,
          opening_qty: 0,
          purchase_qty: 1,
        }));
      }
      if (isAutoBarcode) autoBarcodePending.current = true;
      setVariants(newVariants);
      setShowVariants(true);
    }
    // intentionally omit mobileERPQty — accessories qty is synced in a dedicated effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mobileERPMode?.locked_size_qty, hideOpeningQty, formData.colors, formData.size_group_id, formData.requires_imei]);

  // Accessories (requires_imei off): one UI row per unit for shared EAN scan; save collapses to 1 SKU.
  useEffect(() => {
    if (holdRestoredProductVariants) return;
    if (!mobileERPMode?.locked_size_qty || !hideOpeningQty) return;
    if (formData.requires_imei !== false) return;
    const qty = Math.max(1, mobileERPQty);
    const prefill =
      !initialBarcodeAppliedRef.current && (initialBarcode || "").trim()
        ? (initialBarcode || "").trim().replace(/[^a-zA-Z0-9\-_.\/]/g, "").toUpperCase()
        : "";
    setVariants((prev) => {
      const colorsToUse = formData.colors.length > 0 ? formData.colors : [""];
      const barcodes = prev.map((v) => (v.barcode || "").trim()).filter(Boolean);
      const allSame = barcodes.length === 0 || barcodes.every((b) => b === barcodes[0]);
      // Keep shared EAN when resizing qty; clear when switching from unique IMEI rows
      const sharedBarcode = allSame ? barcodes[0] || prefill || "" : "";
      const sharedSource: VariantBarcodeSource | undefined = sharedBarcode
        ? allSame && prev[0]?.barcode_source
          ? prev[0].barcode_source
          : prefill
            ? "external"
            : undefined
        : undefined;
      const priceSrc = prev[0];
      const next: ProductVariant[] = colorsToUse.flatMap((color) =>
        Array.from({ length: qty }, (_, i) => ({
          color,
          size: qty === 1 ? "None" : `Unit-${i + 1}`,
          pur_price: priceSrc?.pur_price ?? formData.default_pur_price ?? 0,
          sale_price: priceSrc?.sale_price ?? formData.default_sale_price ?? 0,
          mrp: priceSrc?.mrp ?? formData.default_mrp ?? null,
          barcode: sharedBarcode,
          ...(sharedSource ? { barcode_source: sharedSource } : {}),
          active: true,
          opening_qty: 0,
          purchase_qty: 1,
        })),
      );
      const same =
        next.length === prev.length &&
        next.every(
          (v, i) =>
            v.color === prev[i]?.color &&
            v.size === prev[i]?.size &&
            v.purchase_qty === prev[i]?.purchase_qty &&
            v.barcode === prev[i]?.barcode &&
            v.pur_price === prev[i]?.pur_price &&
            v.sale_price === prev[i]?.sale_price,
        );
      return same ? prev : next;
    });
    if (prefill) {
      // Applied via row rebuild — don't re-apply in the dedicated prefill effect.
      initialBarcodeAppliedRef.current = true;
    }
    setShowVariants(true);
  }, [
    mobileERPMode?.locked_size_qty,
    hideOpeningQty,
    formData.requires_imei,
    formData.colors,
    mobileERPQty,
    formData.default_pur_price,
    formData.default_sale_price,
    formData.default_mrp,
    initialBarcode,
  ]);

  // Prefill barcode from purchase search-bar "not found" path once rows exist.
  useEffect(() => {
    if (!open) {
      initialBarcodeAppliedRef.current = false;
      setBarcodeConflict(null);
      return;
    }
    const code = (initialBarcode || "").trim();
    if (!code || initialBarcodeAppliedRef.current) return;
    if (variants.length === 0) return;
    initialBarcodeAppliedRef.current = true;
    const cleaned = code.replace(/[^a-zA-Z0-9\-_.\/]/g, "").toUpperCase();
    setVariants((prev) =>
      prev.map((v) => ({
        ...variantWithExternalBarcode(v, cleaned),
        purchase_qty: v.purchase_qty || 1,
      })),
    );
    setShowVariants(true);
  }, [open, initialBarcode, variants.length]);

  // Debounced master lookup while typing / scanning into barcode fields.
  useEffect(() => {
    if (barcodeConflictTimerRef.current) {
      clearTimeout(barcodeConflictTimerRef.current);
      barcodeConflictTimerRef.current = null;
    }
    if (!open || !currentOrganization?.id) {
      setBarcodeConflict(null);
      return;
    }
    const codes = [
      ...new Set(
        variants
          .map((v) => (v.barcode || "").trim())
          .filter((b) => b.length >= 4),
      ),
    ];
    if (codes.length === 0) {
      setBarcodeConflict(null);
      return;
    }
    barcodeConflictTimerRef.current = setTimeout(() => {
      void (async () => {
        try {
          const incomingByBarcode: Record<
            string,
            { salePrice: number; mrp: number | null; requiresImei: boolean }
          > = {};
          for (const v of variants) {
            const code = (v.barcode || "").trim();
            if (code.length < 4) continue;
            incomingByBarcode[code] = {
              salePrice: Number(v.sale_price) || Number(formData.default_sale_price) || 0,
              mrp: v.mrp ?? formData.default_mrp ?? null,
              requiresImei: formData.requires_imei === true,
            };
          }
          const codes = Object.keys(incomingByBarcode);
          if (codes.length === 0) {
            setBarcodeConflict(null);
            return;
          }
          const conflicts = await findBarcodeConflictsInOrg(
            codes,
            currentOrganization.id,
            { incomingByBarcode },
          );
          if (conflicts.length > 0) {
            const first = conflicts[0];
            setBarcodeConflict({
              barcode: first.barcode,
              productName: first.productName || "Unknown Product",
            });
            return;
          }
          setBarcodeConflict(null);
        } catch (err) {
          console.error("Barcode conflict check failed:", err);
        }
      })();
    }, 400);
    return () => {
      if (barcodeConflictTimerRef.current) {
        clearTimeout(barcodeConflictTimerRef.current);
        barcodeConflictTimerRef.current = null;
      }
    };
  }, [open, variants, currentOrganization?.id, formData.default_sale_price, formData.default_mrp, formData.requires_imei]);

  // Sync selectedSizes and auto-generate variants when size_group_id or colors change
  useEffect(() => {
    if (holdRestoredProductVariants) return;
    if (restoredVariantLockRef.current) restoredVariantLockRef.current = null;
    // Skip auto-generation for roll-wise MTR mode — variants are created via Generate button
    if (rollWiseMtrEnabled && formData.uom === 'MTR') return;
    if (formData.size_group_id && (formData.size_group_id === NO_SIZE_GROUP || sizeGroups.length > 0)) {
      const group = resolveSizeGroup(formData.size_group_id);
      if (group) {
        if (selectedSizes.length === 0) {
          setSelectedSizes([...(group.sizes ?? [])]);
        }
        // In purchase context: auto-generate variants for qty entry
        if (hideOpeningQty) {
          const colorsToUse = formData.colors.length > 0 ? formData.colors : [""];
          
          // Mobile ERP: one "None" size per color (serialized), or N unit rows (accessories).
          if (mobileERPMode?.locked_size_qty) {
            let newVariants: ProductVariant[];
            if (formData.requires_imei === false) {
              const qty = Math.max(1, mobileERPQty);
              newVariants = colorsToUse.flatMap((color) =>
                Array.from({ length: qty }, (_, i) => ({
                  color,
                  size: qty === 1 ? "None" : `Unit-${i + 1}`,
                  pur_price: formData.default_pur_price ?? 0,
                  sale_price: formData.default_sale_price ?? 0,
                  mrp: formData.default_mrp ?? null,
                  barcode: "",
                  active: true,
                  opening_qty: 0,
                  purchase_qty: 1,
                })),
              );
            } else {
              newVariants = colorsToUse.map((color) => ({
                color,
                size: "None",
                pur_price: formData.default_pur_price ?? 0,
                sale_price: formData.default_sale_price ?? 0,
                mrp: formData.default_mrp ?? null,
                barcode: "",
                active: true,
                opening_qty: 0,
                purchase_qty: 1,
              }));
            }
            if (isAutoBarcode) autoBarcodePending.current = true;
            setVariants(newVariants);
            setShowVariants(true);
          } else {
            // Preserve qty and per-cell prices when colors/sizes change. Pur price and
            // MRP were reset to the header value, so adding a colour or size wiped the
            // MRP typed on other cells (KS Footwear).
            const existingQtyMap = new Map<string, number>();
            const existingSalePriceMap = new Map<string, number>();
            const existingPurPriceMap = new Map<string, number>();
            const existingMrpMap = new Map<string, number>();
            // Keep barcodes already on a colour/size row (typed by hand or generated) when rows are rebuilt.
            const existingBarcodeMap = new Map<string, ProductVariant>();
            variants.forEach(v => {
              if (String(v.barcode || "").trim()) {
                existingBarcodeMap.set(`${v.color}||${v.size}`, v);
              }
              const key = `${v.color}||${v.size}`;
              if ((v.purchase_qty || 0) > 0) {
                existingQtyMap.set(key, v.purchase_qty || 0);
              }
              if ((v.sale_price || 0) > 0) {
                existingSalePriceMap.set(key, v.sale_price);
              }
              if ((v.pur_price || 0) > 0) {
                existingPurPriceMap.set(key, v.pur_price);
              }
              if (v.mrp != null && v.mrp > 0) {
                existingMrpMap.set(key, v.mrp);
              }
            });
            const newVariants: ProductVariant[] = [];
            const allSizesForGroup = [...(group.sizes ?? []), ...customSizes];
            for (const color of colorsToUse) {
              for (const size of allSizesForGroup) {
                const key = `${color}||${size}`;
                const keptBarcode = existingBarcodeMap.get(key);
                newVariants.push({
                  color,
                  size,
                  pur_price: existingPurPriceMap.get(key) ?? formData.default_pur_price ?? 0,
                  sale_price: existingSalePriceMap.get(key) ?? formData.default_sale_price ?? 0,
                  mrp: existingMrpMap.get(key) ?? formData.default_mrp ?? null,
                  barcode: keptBarcode ? String(keptBarcode.barcode).trim() : "",
                  ...(keptBarcode?.barcode_source ? { barcode_source: keptBarcode.barcode_source } : {}),
                  active: true,
                  opening_qty: 0,
                  purchase_qty: existingQtyMap.get(key) || 0,
                });
              }
            }
            if (isAutoBarcode) autoBarcodePending.current = true;
            setVariants(newVariants);
            setShowVariants(true);
          }
        }
      }
    }
  }, [formData.size_group_id, sizeGroups, formData.colors, customSizes, variantRebuildTick]);

  // Sync default prices to existing variants when user edits price fields
  useEffect(() => {
    if (variants.length > 0 && showVariants) {
      setVariants(prev => prev.map(v => ({
        ...v,
        pur_price: formData.default_pur_price ?? v.pur_price,
        sale_price: formData.default_sale_price ?? v.sale_price,
        mrp: formData.default_mrp ?? v.mrp,
      })));
    }
  }, [formData.default_pur_price, formData.default_sale_price, formData.default_mrp]);

  // Recent products state
  const [recentProducts, setRecentProducts] = useState<any[]>([]);

  // Auto-generate single variant for service products (size "None" — not a physical size)
  useEffect(() => {
    if (formData.product_type === 'service' && variants.length === 0 && open) {
      setVariants([{
        color: "",
        size: "None",
        pur_price: formData.default_pur_price ?? 1,
        sale_price: formData.default_sale_price ?? 1,
        mrp: null,
        barcode: "",
        active: true,
        opening_qty: 0,
        purchase_qty: 1,
      }]);
      setShowVariants(true);
      prefillServiceBarcode();
    }
  }, [formData.product_type]);

  // Fetch recent products when dialog opens
  useEffect(() => {
    if (open && currentOrganization?.id) {
      (async () => {
        const { data, error } = await supabase
          .from("products")
          .select("id, product_name, brand, category, default_sale_price, default_pur_price, size_group_id, size_groups(group_name)")
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(10);
        if (error) {
          console.error("Recent products fetch failed:", error);
          return;
        }
        setRecentProducts(data || []);
      })();
    }
  }, [open, currentOrganization?.id]);

  // Fetch unique categories, brands, HSN codes, and styles from existing products
  const fetchPreviousValues = async (force = false) => {
    if (!currentOrganization) return;
    const orgId = currentOrganization.id;
    const lastRefresh = suggestionsRefreshedAt.get(orgId);
    if (!force && lastRefresh !== undefined && Date.now() - lastRefresh < SUGGESTION_REFRESH_MS) return;
    const cached = loadProductSuggestionCache(orgId);
    let anyFailed = false;

    let uniqueProductNames = cached.productNames;
    let uniqueCategories = cached.categories;
    let uniqueBrands = cached.brands;
    let uniqueHsnCodes = cached.hsnCodes;
    let uniqueStyles = cached.styles;
    let uniqueColors = cached.colors;

    try {
      const { data, error } = await supabase
        .from("products")
        .select("product_name, category, brand, hsn_code, style")
        .eq("organization_id", orgId)
        .is("deleted_at", null)
        .limit(2000);

      if (error) {
        anyFailed = true;
      } else if (data) {
        uniqueProductNames = mergeSortedUnique(
          cached.productNames,
          data.map((p) => p.product_name).filter(Boolean) as string[],
        );
        uniqueCategories = mergeSortedUnique(
          cached.categories,
          data.map((p) => p.category).filter(Boolean) as string[],
        );
        uniqueBrands = mergeSortedUnique(
          cached.brands,
          data.map((p) => p.brand).filter(Boolean) as string[],
        );
        uniqueHsnCodes = mergeSortedUnique(
          cached.hsnCodes,
          data.map((p) => p.hsn_code).filter(Boolean) as string[],
        );
        uniqueStyles = mergeSortedUnique(
          cached.styles,
          data.map((p) => p.style).filter(Boolean) as string[],
        );
      }
    } catch {
      anyFailed = true;
    }

    // Fetch unique colors from product_variants (independent of products query).
    // Big catalogs repeat the same few colours across thousands of variants, so read
    // several pages instead of one 1000-row page.
    try {
      const PAGE = 1000;
      const MAX_PAGES = 5;
      const variantColors: string[] = [];
      for (let page = 0; page < MAX_PAGES; page++) {
        const { data: variantsData, error: variantsError } = await supabase
          .from("product_variants")
          .select("color")
          .eq("organization_id", orgId)
          .is("deleted_at", null)
          .not("color", "is", null)
          .range(page * PAGE, page * PAGE + PAGE - 1);

        if (variantsError) {
          anyFailed = true;
          break;
        }
        const rows = (variantsData ?? []) as { color: string | null }[];
        for (const v of rows) if (v.color) variantColors.push(v.color);
        if (rows.length < PAGE) break;
      }
      uniqueColors = mergeSortedUnique(uniqueColors, variantColors);
    } catch {
      anyFailed = true;
    }

    // Product Master lists (Master → Product Master): values set up before any item uses them.
    try {
      const lists = await fetchProductAttributeLists(supabase as unknown as AttributeListsDb, orgId);
      if (lists) {
        uniqueProductNames = mergeSortedUnique(uniqueProductNames, lists.product_name);
        uniqueCategories = mergeSortedUnique(uniqueCategories, lists.category);
        uniqueBrands = mergeSortedUnique(uniqueBrands, lists.brand);
        uniqueHsnCodes = mergeSortedUnique(uniqueHsnCodes, lists.hsn);
        uniqueStyles = mergeSortedUnique(uniqueStyles, lists.style);
        uniqueColors = mergeSortedUnique(uniqueColors, lists.color);
      }
    } catch {
      // Lists are extra suggestions; the values on items above still show.
    }

    setPreviousValuesError(anyFailed ? "Couldn't load suggestions" : null);
    if (anyFailed) suggestionsRefreshedAt.delete(orgId);
    else suggestionsRefreshedAt.set(orgId, Date.now());

    const merged: ProductSuggestionCache = {
      productNames: uniqueProductNames,
      categories: uniqueCategories,
      brands: uniqueBrands,
      hsnCodes: uniqueHsnCodes,
      styles: uniqueStyles,
      colors: uniqueColors,
    };
    saveProductSuggestionCache(orgId, merged);
    applySuggestionCache(merged);
  };

  const LAST_PRODUCT_KEY = `last_product_details_${currentOrganization?.id || ''}`;

  // Get last product name for placeholder hint
  const lastProductNameHint = useMemo(() => {
    try {
      const stored = localStorage.getItem(LAST_PRODUCT_KEY);
      if (stored) {
        const p = JSON.parse(stored);
        if (p.product_name) return `Last: ${p.product_name}`;
      }
    } catch {}
    return "Enter product name";
  }, [LAST_PRODUCT_KEY, open]);

  const resetForm = () => {
    setMobileLocalItem(false);
    // Try to load last saved product details for pre-fill
    let lastProduct: Partial<ProductForm> = {};
    try {
      const stored = localStorage.getItem(LAST_PRODUCT_KEY);
      if (stored) lastProduct = JSON.parse(stored);
    } catch {}
    prefilledProductNameRef.current = String(lastProduct.product_name || "").trim();

    setFormData({
      product_type: "goods",
      product_name: lastProduct.product_name || "",
      category: lastProduct.category || "",
      brand: lastProduct.brand || "",
      style: lastProduct.style || "",
      colors: [],
      size_group_id: lastProduct.size_group_id || "",
      hsn_code: lastProduct.hsn_code || "",
      gst_per: normalizeGstPercent(lastProduct.gst_per, 18),
      purchase_gst_percent: normalizeGstPercent(
        lastProduct.purchase_gst_percent ?? lastProduct.gst_per,
        18,
      ),
      sale_gst_percent: normalizeGstPercent(
        lastProduct.sale_gst_percent ?? lastProduct.gst_per,
        18,
      ),
      uom: lastProduct.uom || DEFAULT_UOM,
      default_pur_price: lastProduct.default_pur_price,
      default_sale_price: lastProduct.default_sale_price,
      default_mrp: lastProduct.default_mrp,
      default_pur_discount: undefined,
      default_sale_discount: undefined,
      status: "active",
      requires_imei: getRequiresImeiFormDefault(lastProduct.category || ""),
    });
    setColorInput("");
    setMarkupPercent("");
    setMarkdownInput("");
    setPricingDiscPercent(
      pricingSaleDiscPercentInputValue(
        (lastProduct as { pricing_sale_disc_percent?: number | null }).pricing_sale_disc_percent,
      ),
    );
    setSelectedSizes([]);
    setDisabledSizes(new Set());
    setCustomSizes([]);
    setCustomSizeInput("");
    setVariants([]);
    setShowVariants(false);
    setProductImage(null);
    setMobileERPQty(1);
    setImeiScanOpen(false);
    restoredVariantLockRef.current = null;
  };

  const applyUnsavedProductDraft = (draft: ProductEntryUnsavedDraft) => {
    const f = draft.formData;
    const colors = Array.isArray(f.colors) ? f.colors.map((c) => String(c ?? "")) : [];
    setFormData({
      product_type: f.product_type === "service" || f.product_type === "combo" ? f.product_type : "goods",
      product_name: String(f.product_name || ""),
      category: String(f.category || ""),
      brand: String(f.brand || ""),
      style: String(f.style || ""),
      colors,
      size_group_id: String(f.size_group_id || ""),
      hsn_code: String(f.hsn_code || ""),
      gst_per: normalizeGstPercent(f.gst_per, 18),
      purchase_gst_percent: normalizeGstPercent(f.purchase_gst_percent ?? f.gst_per, 18),
      sale_gst_percent: normalizeGstPercent(f.sale_gst_percent ?? f.gst_per, 18),
      uom: String(f.uom || DEFAULT_UOM),
      default_pur_price: f.default_pur_price as number | undefined,
      default_sale_price: f.default_sale_price as number | undefined,
      default_mrp: f.default_mrp as number | undefined,
      default_pur_discount: undefined,
      default_sale_discount: undefined,
      status: String(f.status || "active"),
      requires_imei: f.requires_imei === true,
    });
    setColorInput(draft.colorInput);
    setMarkupPercent(draft.markupPercent);
    setSelectedSizes(draft.selectedSizes);
    setDisabledSizes(new Set(draft.disabledSizes));
    setCustomSizes(draft.customSizes);
    setCustomSizeInput(draft.customSizeInput);
    setVariants(Array.isArray(draft.variants) ? (draft.variants as ProductVariant[]) : []);
    setShowVariants(draft.showVariants || draft.variants.length > 0);
    setMobileERPQty(draft.mobileERPQty);
    setColorRollLengths(draft.colorRollLengths || {});
    setRollWiseMtrEnabled(draft.rollWiseMtrEnabled);
    setImeiScanOpen(false);
    restoredVariantLockRef.current = {
      sizeGroupId: String(f.size_group_id || ""),
      colorsKey: JSON.stringify(colors),
      customSizesKey: JSON.stringify(draft.customSizes),
      mobileERPQty: draft.mobileERPQty,
    };
  };

  const persistUnsavedProductDraft = () => {
    if (skipUnsavedDraftPersistRef.current) return;
    const orgId = currentOrganization?.id;
    if (!orgId) return;
    const draft: ProductEntryUnsavedDraft = {
      v: 1,
      savedAt: Date.now(),
      formData: { ...formData },
      colorInput,
      markupPercent,
      selectedSizes,
      disabledSizes: [...disabledSizes],
      customSizes,
      customSizeInput,
      variants,
      showVariants,
      mobileERPQty,
      colorRollLengths,
      rollWiseMtrEnabled,
    };
    if (productEntryDraftIsMeaningful(draft)) {
      writeProductEntryUnsavedDraft(orgId, draft);
    }
  };

  const handleDialogOpenChange = (next: boolean) => {
    if (!next) persistUnsavedProductDraft();
    onOpenChange(next);
  };

  useEffect(() => {
    if (!open || !currentOrganization?.id) return;
    const timer = window.setTimeout(() => persistUnsavedProductDraft(), 400);
    return () => window.clearTimeout(timer);
  }, [
    open,
    currentOrganization?.id,
    formData,
    colorInput,
    markupPercent,
    selectedSizes,
    disabledSizes,
    customSizes,
    customSizeInput,
    variants,
    showVariants,
    mobileERPQty,
    colorRollLengths,
    rollWiseMtrEnabled,
  ]);

  // Save current product details to localStorage for next time
  const saveLastProductDetails = () => {
    try {
      const toStore: Partial<ProductForm> & { pricing_sale_disc_percent?: number | null } = {
        product_name: formData.product_name,
        category: formData.category,
        brand: formData.brand,
        style: formData.style,
        size_group_id: formData.size_group_id,
        hsn_code: formData.hsn_code,
        gst_per: formData.gst_per,
        purchase_gst_percent: formData.purchase_gst_percent,
        sale_gst_percent: formData.sale_gst_percent,
        uom: formData.uom,
        default_pur_price: formData.default_pur_price,
        default_sale_price: formData.default_sale_price,
        default_mrp: formData.default_mrp,
        requires_imei: formData.requires_imei,
        // Carried forward alongside MRP/Sale Price for consistent sequential
        // entry — previously reset to blank here while the priced fields it
        // derives from still carried over, which looked inconsistent.
        pricing_sale_disc_percent: normalizePricingSaleDiscPercent(pricingDiscPercent),
      };
      localStorage.setItem(LAST_PRODUCT_KEY, JSON.stringify(toStore));
      if (mobileERPMode?.enabled) {
        rememberRequiresImeiFormChoice(formData.requires_imei !== false, formData.category);
      }
    } catch {}
  };

  // Last-product memory for the next Add Product window (press 1).
  // Written for a new master and for Add to Bill against an existing master.
  // The unsaved draft is cleared so the next open uses this memory, not an older form.
  const rememberAddedProductForNextEntry = () => {
    saveLastProductDetails();
    skipUnsavedDraftPersistRef.current = true;
    if (currentOrganization?.id) {
      clearProductEntryUnsavedDraft(currentOrganization.id);
    }
  };

  // Debounced copy-from-existing search
  const updateCopyDropdownPos = useCallback(() => {
    if (copyInputRef.current) {
      const rect = copyInputRef.current.getBoundingClientRect();
      setCopyDropdownPos({ top: rect.bottom + 4, left: rect.left, width: rect.width });
    }
  }, []);

  useEffect(() => {
    if (!copySearch.trim() || copySearch.length < 2 || !currentOrganization?.id) {
      setCopyResults([]);
      setShowCopyDropdown(false);
      return;
    }
    let cancelled = false;
    const orgId = currentOrganization.id;
    const timer = setTimeout(async () => {
      setCopyLoading(true);
      try {
        const rows = await searchCopyFromProducts(queryClient, orgId, copySearch, {
          nameOnly: copySearchOpts.nameOnly,
          showMrp: copySearchOpts.showMrp,
        });
        if (cancelled) return;
        setCopyResults(rows);
        setShowCopyDropdown(rows.length > 0);
        setCopySelectedIndex(rows.length > 0 ? 0 : -1);
        updateCopyDropdownPos();
      } catch (e) {
        if (!cancelled) console.error("Copy search error:", e);
      } finally {
        if (!cancelled) setCopyLoading(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [copySearch, currentOrganization?.id, updateCopyDropdownPos, queryClient, copySearchOpts.nameOnly, copySearchOpts.showMrp]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        copyDropdownRef.current?.contains(target) ||
        copyInputRef.current?.contains(target)
      ) return;
      setShowCopyDropdown(false);
    };
    document.addEventListener("mousedown", handler, true);
    return () => document.removeEventListener("mousedown", handler, true);
  }, []);

  useEffect(() => {
    if (!showCopyDropdown) return;
    const update = () => updateCopyDropdownPos();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [showCopyDropdown, updateCopyDropdownPos]);

  // Product Name picked from the list → fill category, brand, HSN, GST, unit, size
  // group (and article no. / prices / markdown when still empty) from that product.
  const lastAutoFilledNameRef = useRef("");
  useEffect(() => {
    if (open) lastAutoFilledNameRef.current = "";
  }, [open]);
  const autoFillFromExistingProductName = useCallback(
    async (pickedName: string) => {
      const orgId = currentOrganization?.id;
      const name = pickedName.trim();
      if (!orgId || !name || formData.product_type === "service") return;
      const key = name.toLowerCase();
      if (lastAutoFilledNameRef.current === key) return;
      lastAutoFilledNameRef.current = key;
      try {
        const match = await findProductNameMatch(orgId, name);
        if (!match?.id) return;
        const { data: product, error } = await supabase
          .from("products")
          .select("*")
          .eq("id", match.id)
          .maybeSingle();
        if (error || !product) return;
        const p = product as any;
        let filledName = "";
        setFormData((prev) => {
          // Name changed again while loading → leave the form alone.
          if (prev.product_name.trim().toLowerCase() !== key) return prev;
          filledName = p.product_name || prev.product_name;
          const purGst = p.purchase_gst_percent ?? p.gst_per ?? prev.purchase_gst_percent;
          const salePrice = prev.default_sale_price || p.default_sale_price || 0;
          const isEmptyPrice = (v: number | undefined) => v === undefined || v === null || Number(v) === 0;
          return {
            ...prev,
            category: p.category || prev.category,
            brand: p.brand || prev.brand,
            style: prev.style || p.style || "",
            hsn_code: p.hsn_code || prev.hsn_code,
            gst_per: p.gst_per ?? prev.gst_per,
            purchase_gst_percent: purGst,
            sale_gst_percent: resolveGarmentGstForLine(
              salePrice,
              purGst,
              p.sale_gst_percent ?? p.gst_per ?? prev.sale_gst_percent,
              garmentGstSettings,
            ),
            uom: p.uom || prev.uom,
            size_group_id: p.size_group_id || prev.size_group_id,
            default_pur_price: isEmptyPrice(prev.default_pur_price)
              ? (p.default_pur_price ?? prev.default_pur_price)
              : prev.default_pur_price,
            default_sale_price: isEmptyPrice(prev.default_sale_price)
              ? (p.default_sale_price ?? prev.default_sale_price)
              : prev.default_sale_price,
            default_mrp: isEmptyPrice(prev.default_mrp)
              ? (p.default_mrp ?? prev.default_mrp)
              : prev.default_mrp,
          };
        });
        if (p.markdown_percent !== null && p.markdown_percent !== undefined) {
          setMarkdownInput((cur) => (cur.trim() ? cur : String(p.markdown_percent)));
        }
        if (p.pricing_sale_disc_percent !== null && p.pricing_sale_disc_percent !== undefined) {
          setPricingDiscPercent((cur) =>
            cur.trim() ? cur : pricingSaleDiscPercentInputValue(p.pricing_sale_disc_percent),
          );
        }
        if (filledName) {
          toast({
            title: "Details filled",
            description: `Category, brand, HSN and GST taken from "${filledName}".`,
          });
        }
      } catch (e) {
        console.error("Auto-fill from product name failed:", e);
      }
    },
    [currentOrganization?.id, formData.product_type, garmentGstSettings, toast],
  );

  const handleCopyFromProduct = async (productId: string, tier?: PurchaseTierFilter) => {
    setShowCopyDropdown(false);
    setCopySearch("");
    try {
      const { data: product, error } = await supabase
        .from("products")
        .select("*, product_variants(*)")
        .eq("id", productId)
        .single();
      if (error || !product) throw error;

      const copiedColors = [...new Set(
        (product.product_variants || [])
          .filter((v: any) => v.active !== false && !v.deleted_at && v.color)
          .map((v: any) => v.color)
      )] as string[];

      productNameTouchedRef.current = true;
      setFormData(prev => ({
        ...prev,
        product_name: product.product_name || "",
        category: product.category || "",
        brand: product.brand || "",
        style: product.style || "",
        hsn_code: product.hsn_code || "",
        gst_per: product.gst_per ?? 18,
        purchase_gst_percent: product.purchase_gst_percent ?? product.gst_per ?? 18,
        sale_gst_percent: resolveGarmentGstForLine(
          product.default_sale_price ?? 0,
          product.purchase_gst_percent ?? product.gst_per ?? 18,
          product.sale_gst_percent ?? product.gst_per ?? 18,
          garmentGstSettings,
        ),
        size_group_id: product.size_group_id || "",
        uom: product.uom || DEFAULT_UOM,
        default_pur_price: product.default_pur_price ?? undefined,
        default_sale_price: product.default_sale_price ?? undefined,
        default_mrp: undefined,
        colors: copiedColors,
      }));
      setPricingDiscPercent(
        pricingSaleDiscPercentInputValue((product as any).pricing_sale_disc_percent),
      );

      // Picked row = one MRP / rate of the product (as in Purchase): copy that MRP's sizes, one
      // line per colour + size (newest rate when a size was bought at several rates).
      const liveVariants = (product.product_variants || []).filter(
        (v: any) => v.active !== false && !v.deleted_at,
      );
      const tierVariants = [...filterVariantsToTier(liveVariants as any[], tier)].sort(
        (a: any, b: any) => variantFreshness(b) - variantFreshness(a),
      );
      const seenColourSize = new Set<string>();
      const copiedVariants = tierVariants
        .filter((v: any) => {
          const k = `${String(v.color || "").trim().toLowerCase()}|${String(v.size || "").trim().toLowerCase()}`;
          if (seenColourSize.has(k)) return false;
          seenColourSize.add(k);
          return true;
        })
        .map((v: any) => ({
          color: v.color || "",
          size: v.size || "",
          pur_price: v.pur_price ?? 0,
          sale_price: v.sale_price ?? 0,
          mrp: v.mrp ?? null,
          barcode: "",
          active: true,
          opening_qty: 0,
        }));
      setVariants(copiedVariants);
      setShowVariants(copiedVariants.length > 0);

      toast({ title: "Copied", description: `Details copied from "${product.product_name}". Enter a new name and generate barcodes.` });
      setTimeout(() => productNameInputRef.current?.focus(), 100);
    } catch (e: any) {
      toast({ title: "Error", description: "Failed to copy product details", variant: "destructive" });
    }
  };

  const handleCopySearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showCopyDropdown || copyResults.length === 0) {
      if (e.key === "Escape") setShowCopyDropdown(false);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setCopySelectedIndex((prev) =>
        prev < copyResults.length - 1 ? prev + 1 : 0,
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCopySelectedIndex((prev) =>
        prev > 0 ? prev - 1 : copyResults.length - 1,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      const idx = copySelectedIndex >= 0 ? copySelectedIndex : 0;
      const row = copyResults[idx];
      if (row) void handleCopyFromProduct(row.product_id, purchaseGroupTierFilter(row));
    } else if (e.key === "Escape") {
      e.preventDefault();
      setShowCopyDropdown(false);
      setCopySelectedIndex(-1);
    }
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setProductImage(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleRemoveImage = () => {
    setProductImage(null);
    if (imageInputRef.current) {
      imageInputRef.current.value = "";
    }
  };

  const isFieldEnabled = (fieldName: string) => {
    const key = fieldName as ProductFieldKey;
    if (key in productFieldSettings) {
      return productFieldSettings[key]?.enabled !== false;
    }
    return true;
  };

  const getFieldLabel = (fieldName: string, defaultLabel: string) => {
    const key = fieldName as ProductFieldKey;
    if (key in productFieldSettings) {
      return productFieldSettings[key]?.label || defaultLabel;
    }
    return defaultLabel;
  };

  const fetchDefaultSizeGroup = async () => {
    if (!currentOrganization) return;
    mrpSettingOffRef.current = false;

    try {
      let data: Awaited<ReturnType<typeof getOrgSettingsRow>> = null;
      let error: { message?: string } | null = null;
      try {
        data = await getOrgSettingsRow(queryClient, currentOrganization.id);
      } catch (e) {
        error = e as { message?: string };
      }

      if (error) {
        console.error("Default size group / product settings fetch failed:", error);
        setSizeGroupsError(error.message || "Couldn't load product settings");
        return;
      }

      mrpSettingOffRef.current =
        (data?.purchase_settings as { show_mrp?: boolean } | null | undefined)?.show_mrp !== true;
      {
        const wo = readWholesalePurchaseOptions(data?.purchase_settings);
        setCopySearchOpts({
          nameOnly: wo.searchNameOnly,
          hideCategoryStyleBrand: wo.hideCategoryStyleBrand,
          showMrp: !mrpSettingOffRef.current,
        });
      }

      if (data) {
        if (typeof data.product_settings === "object" && data.product_settings !== null) {
          const defaultSizeGroupId = resolveDefaultSizeGroupId(data.product_settings);
          if (defaultSizeGroupId && !restoredUnsavedDraftRef.current) {
            setFormData((prev) => ({ ...prev, size_group_id: defaultSizeGroupId }));
          }
        }

        if (typeof data.purchase_settings === "object" && data.purchase_settings !== null) {
          const purchaseSettings = data.purchase_settings as any;
          const loadedGarmentGstSettings: GarmentGstRuleSettings = {
            garment_gst_rule_enabled: purchaseSettings.garment_gst_rule_enabled === true,
            garment_gst_threshold: purchaseSettings.garment_gst_threshold,
            garment_gst_below_rate: purchaseSettings.garment_gst_below_rate,
          };
          setGarmentGstSettings(loadedGarmentGstSettings);
          // A restored unsaved draft keeps the GST the user had picked.
          const applyDefaultGst =
            hasConfiguredDefaultTaxRate(purchaseSettings) && !restoredUnsavedDraftRef.current;
          setFormData((prev) => {
            const prevPurchaseGst = normalizeGstPercent(prev.purchase_gst_percent, 18);
            const prevSaleGst = normalizeGstPercent(prev.sale_gst_percent, 18);
            const purchaseGst = applyDefaultGst
              ? readConfiguredDefaultTaxRate(purchaseSettings, prevPurchaseGst)
              : prevPurchaseGst;
            const saleGst = resolveGarmentGstForLine(
              prev.default_sale_price ?? 0,
              purchaseGst,
              applyDefaultGst
                ? readConfiguredDefaultTaxRate(purchaseSettings, prevSaleGst)
                : prevSaleGst,
              loadedGarmentGstSettings,
            );
            return {
              ...prev,
              ...(applyDefaultGst
                ? { gst_per: purchaseGst, purchase_gst_percent: purchaseGst }
                : {}),
              sale_gst_percent: saleGst,
              ...(purchaseSettings.default_uom ? { uom: purchaseSettings.default_uom } : {}),
            };
          });
          setShowMrp(purchaseSettings.show_mrp || false);
          setShowDiscountFields(purchaseSettings.product_entry_discount_enabled || false);
          setMarkdownFieldEnabled(purchaseSettings.product_markdown_enabled === true);
          setCursorAfterStyle(purchaseSettings.cursor_after_style || "pur_price");
          setCursorAfterSizeQty(purchaseSettings.cursor_after_size_qty === "pur_price" ? "pur_price" : "add_to_bill");
          setRollWiseMtrEnabled(purchaseSettings.roll_wise_mtr_entry || false);
          setPerPieceBarcodeEnabled(isPerPieceBarcodeEnabled(purchaseSettings));
        }
      }
    } catch (err: unknown) {
      console.error("Default size group / product settings fetch failed:", err);
      setSizeGroupsError(err instanceof Error ? err.message : "Couldn't load product settings");
    }
  };

  const retrySizeGroupSetup = async () => {
    // Sequential so fetchSizeGroups success does not clear a later settings error.
    await fetchSizeGroups();
    await fetchDefaultSizeGroup();
  };

  // When DC Purchase mode is active, default purchase GST to 0% and sale GST to 5%
  useEffect(() => {
    if (isDcPurchase && open) {
      setFormData(prev => ({
        ...prev,
        gst_per: 0,
        purchase_gst_percent: 0,
        sale_gst_percent: 5,
      }));
    }
  }, [isDcPurchase, open]);

  const fetchSizeGroups = async () => {
    if (!currentOrganization) return;

    setLoadingSizeGroups(true);
    try {
      const { data, error } = await readSizeGroups(queryClient, currentOrganization.id);

      if (error) {
        setSizeGroupsError(error.message || "Unknown error");
        return;
      }

      const typedData: SizeGroup[] = (data || []).map((item) => ({
        id: item.id,
        group_name: item.group_name,
        sizes: Array.isArray(item.sizes)
          ? item.sizes.filter((s): s is string => typeof s === "string")
          : [],
      }));
      setSizeGroups(typedData);
      setSizeGroupsError(null);
    } catch (err: unknown) {
      setSizeGroupsError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoadingSizeGroups(false);
    }
  };

  const handleCreateSizeGroup = async () => {
    if (!newSizeGroup.group_name || !newSizeGroup.sizes) {
      toast({
        title: "Validation Error",
        description: "Please enter group name and sizes",
        variant: "destructive",
      });
      return;
    }

    if (!currentOrganization?.id) return;

    setCreatingSizeGroup(true);
    try {
      const sizesArray = newSizeGroup.sizes.split(",").map(s => s.trim()).filter(s => s);
      
      const { data, error } = await supabase
        .from("size_groups")
        .insert({
          group_name: newSizeGroup.group_name,
          sizes: sizesArray,
          organization_id: currentOrganization.id,
        })
        .select()
        .single();

      if (error) throw error;
      await refreshSizeGroupsCache(queryClient, currentOrganization.id);

      const newGroup: SizeGroup = {
        id: data.id,
        group_name: data.group_name,
        sizes: sizesArray,
      };
      setSizeGroups(prev => [...prev, newGroup]);
      const currentPrimary = resolveSizeGroup(formData.size_group_id);
      if (hideOpeningQty && currentPrimary && currentPrimary.id !== NO_SIZE_GROUP) {
        // Purchase form: a group made while one is already picked is added beside it.
        const have = new Set([...(currentPrimary.sizes ?? []), ...customSizes]);
        const added = sizesArray.filter((sz) => !have.has(sz));
        setExtraSizeGroupIds((prev) => [...prev, data.id]);
        if (added.length > 0) {
          setCustomSizes((prev) => [...prev, ...added]);
          setSelectedSizes((prev) => [...prev, ...added.filter((sz) => !prev.includes(sz))]);
        }
      } else {
        setFormData(prev => ({ ...prev, size_group_id: data.id }));
      }
      
      setNewSizeGroup({ group_name: "", sizes: "" });
      setShowCreateSizeGroup(false);
      
      toast({ title: "Success", description: "Size group created" });
    } catch (error: any) {
      toast({
        title: "Error",
        description: error?.message || "Failed to create size group",
        variant: "destructive",
      });
    } finally {
      setCreatingSizeGroup(false);
    }
  };

  const handleGenerateSizeVariants = () => {
    if (formData.product_type === 'service') {
      const newVariant: ProductVariant = {
        color: "",
        size: "None",
        pur_price: formData.default_pur_price ?? 1,
        sale_price: formData.default_sale_price ?? 1,
        mrp: null,
        barcode: "",   // Filled with the next service number; user can type their own
        active: true,
        opening_qty: 0,
        purchase_qty: 1,  // Service needs qty=1 to pass purchase_qty>0 filters
      };
      setVariants([newVariant]);
      // Next number of the shop's service series; blank → normal series as before
      prefillServiceBarcode();
      setShowVariants(true);
      return;
    }

    // Roll-wise MTR: create color × roll-length variants
    const isRollWiseMtr = rollWiseMtrEnabled && formData.uom === 'MTR';
    if (isRollWiseMtr) {
      const colorsToUse = formData.colors.length > 0 ? formData.colors : [""];
      const newVariants: ProductVariant[] = [];
      for (const color of colorsToUse) {
        const lengthsStr = colorRollLengths[color] || "";
        const lengths = lengthsStr.split(",").map(s => s.trim()).filter(s => s && !isNaN(Number(s)));
        if (lengths.length === 0) {
          // Fallback: one "Roll" variant if no lengths specified
          const exists = variants.some(v => v.color === color && v.size === "Roll");
          if (!exists) {
            newVariants.push({
              color,
              size: "Roll",
              pur_price: formData.default_pur_price ?? 0,
              sale_price: formData.default_sale_price ?? 0,
              mrp: formData.default_mrp ?? null,
              barcode: "",
              active: true,
              opening_qty: 0,
              purchase_qty: 1,
            });
          }
        } else {
          for (const len of lengths) {
            const sizeLabel = `${len} MTR`;
            const exists = variants.some(v => v.color === color && v.size === sizeLabel);
            if (!exists) {
              newVariants.push({
                color,
                size: sizeLabel,
                pur_price: formData.default_pur_price ?? 0,
                sale_price: formData.default_sale_price ?? 0,
                mrp: formData.default_mrp ?? null,
                barcode: "",
                active: true,
                opening_qty: 0,
                purchase_qty: 1,
              });
            }
          }
        }
      }
      if (newVariants.length === 0) {
        toast({ title: "No new variants", description: "All roll lengths already exist or no lengths specified", variant: "destructive" });
        return;
      }
      if (isAutoBarcode) autoBarcodePending.current = true;
      setVariants([...variants, ...newVariants]);
      setShowVariants(true);
      return;
    }

    const selectedGroup = resolveSizeGroup(formData.size_group_id);
    if (!selectedGroup && !mobileERPMode?.locked_size_qty) {
      toast({
        title: "Error",
        description: "Please select a size group first",
        variant: "destructive",
      });
      return;
    }

    const colorsToUse = formData.colors.length > 0 ? formData.colors : [""];
    const newVariants: ProductVariant[] = [];
    
    const sizesToUse = selectedSizes.length > 0
      ? selectedGroup.sizes.filter(s => selectedSizes.includes(s))
      : selectedGroup.sizes;

    if (sizesToUse.length === 0) {
      toast({
        title: "No sizes selected",
        description: "Please select at least one size from the checkboxes",
        variant: "destructive",
      });
      return;
    }

    for (const color of colorsToUse) {
      for (const size of sizesToUse) {
        const exists = variants.some(v => v.color === color && v.size === size);
        if (!exists) {
          newVariants.push({
            color,
            size,
            pur_price: formData.default_pur_price ?? 0,
            sale_price: formData.default_sale_price ?? 0,
            mrp: formData.default_mrp ?? null,
            barcode: "",
            active: true,
            opening_qty: 0,
          });
        }
      }
    }

    if (isAutoBarcode) autoBarcodePending.current = true;
    setVariants([...variants, ...newVariants]);
    setShowVariants(true);
    setTimeout(() => {
      variantsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  };

  const handleAutoGenerateBarcodes = async () => {
    try {
      const updatedVariants = [...variants];
      
      // Detect duplicate barcodes and clear them so they get regenerated
      const barcodeCounts = new Map<string, number>();
      for (const v of updatedVariants) {
        if (v.barcode) {
          barcodeCounts.set(v.barcode, (barcodeCounts.get(v.barcode) || 0) + 1);
        }
      }
      for (let i = 0; i < updatedVariants.length; i++) {
        if (updatedVariants[i].barcode && barcodeCounts.get(updatedVariants[i].barcode)! > 1) {
          updatedVariants[i] = variantWithExternalBarcode(updatedVariants[i], "");
        }
      }
      
      // Generate barcodes only for variants that will actually be used (qty > 0 in purchase context)
      const blankAt = updatedVariants.flatMap((v, i) => {
        const shouldSkip = hideOpeningQty && formData.product_type !== 'service' && (v.purchase_qty || 0) <= 0;
        return !v.barcode && !shouldSkip ? [i] : [];
      });
      if (blankAt.length > 0) {
        if (!currentOrganization?.id) throw new Error("No organization selected");
        const codes = await generateNextBarcodes(currentOrganization.id, blankAt.length);
        if (codes.some((c) => !c)) throw new Error("Barcode generation failed");
        blankAt.forEach((at, k) => {
          updatedVariants[at] = variantWithGeneratedBarcode(updatedVariants[at], codes[k]);
        });
      }
      setVariants(updatedVariants);
      setTimeout(() => {
        variantsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to generate barcodes",
        variant: "destructive",
      });
    }
  };

  const handleVariantChange = (index: number, field: keyof ProductVariant, value: any) => {
    handleVariantPatch(index, { [field]: value } as Partial<ProductVariant>);
  };

  /** Change one or more fields of a Variant Details row (MRP + the Sale Price it moves, together). */
  const handleVariantPatch = (index: number, patch: Partial<ProductVariant>) => {
    // Accessories share one EAN + prices across unit rows (collapse to one SKU on save).
    const syncAccessoryFields =
      mobileERPMode?.locked_size_qty &&
      formData.requires_imei === false &&
      (["barcode", "pur_price", "sale_price", "mrp"] as const).some((f) => f in patch);
    if (syncAccessoryFields) {
      const { barcode, ...rest } = patch;
      const nextBarcode =
        "barcode" in patch
          ? String(barcode ?? "").replace(/[^a-zA-Z0-9\-_.\/]/g, "").toUpperCase()
          : undefined;
      setVariants((prev) =>
        prev.map((v) => {
          const next = nextBarcode !== undefined ? variantWithExternalBarcode(v, nextBarcode) : v;
          return { ...next, ...rest, purchase_qty: 1 };
        }),
      );
      return;
    }
    const updated = [...variants];
    const { barcode, ...rest } = patch;
    let row = updated[index];
    if ("barcode" in patch) row = variantWithExternalBarcode(row, String(barcode ?? ""));
    updated[index] = { ...row, ...rest };
    setVariants(updated);
  };

  const variantDiscKey = (v: ProductVariant) => `${v.color ?? ""}|${v.size}`;

  /** Sale Disc % shown on a Variant Details row: what was typed there, else worked out from MRP / Sale. */
  const variantDiscText = (v: ProductVariant): string => {
    const typed = variantDiscTyped[variantDiscKey(v)];
    if (typed && typed.mrp === v.mrp && typed.sale === v.sale_price) return typed.text;
    return saleDiscPercentFromMrp(v.mrp, v.sale_price);
  };

  /** Variant row MRP typed: the Sale Price follows, keeping the row's Sale Disc %. */
  const handleVariantMrpChange = (index: number, mrp: number | null) => {
    const v = variants[index];
    const typed = variantDiscTyped[variantDiscKey(v)];
    const typedDisc = typed && typed.mrp === v.mrp && typed.sale === v.sale_price ? typed.text : null;
    const sale = variantSaleForNewMrp({
      newMrp: mrp,
      oldMrp: v.mrp,
      salePrice: v.sale_price,
      typedDisc,
      formDisc: pricingDiscPercent,
    });
    if (sale == null) {
      handleVariantPatch(index, { mrp });
      return;
    }
    if (typedDisc != null) {
      setVariantDiscTyped((prev) => ({ ...prev, [variantDiscKey(v)]: { text: typedDisc, mrp, sale } }));
    }
    handleVariantPatch(index, { mrp, sale_price: sale });
  };

  /** Variant row Sale Disc % typed: Sale Price = MRP less the discount. */
  const handleVariantDiscChange = (index: number, text: string) => {
    const v = variants[index];
    const mrp = Number(v.mrp);
    if (!Number.isFinite(mrp) || mrp <= 0) return;
    const disc = parseFloat(text);
    const sale = calcSaleFromMrp(mrp, Number.isFinite(disc) ? disc : 0);
    setVariantDiscTyped((prev) => ({ ...prev, [variantDiscKey(v)]: { text, mrp: v.mrp, sale } }));
    handleVariantPatch(index, { sale_price: sale });
  };

  const validateForm = (variantRows: ProductVariant[] = variants): boolean => {
    const validation = validateProduct({
      product_type: formData.product_type,
      product_name: formData.product_name,
      category: formData.category || undefined,
      brand: formData.brand || undefined,
      style: formData.style || undefined,
      color: formData.colors.join(", ") || undefined,
      size_group_id: formData.size_group_id || undefined,
      hsn_code: formData.hsn_code || undefined,
      gst_per: formData.gst_per,
      default_pur_price: formData.default_pur_price,
      default_sale_price: formData.default_sale_price,
      status: formData.status as "active" | "inactive",
    }, { purchasePriceOptional: masterOnly });

    if (!validation.success) {
      toast({
        title: "Validation Error",
        description: validation.error,
        variant: "destructive",
      });
      return false;
    }

    // Validate MRP if enabled from settings
    if (showMrp && (formData.default_mrp === undefined || formData.default_mrp === null || formData.default_mrp <= 0)) {
      toast({
        title: "Validation Error",
        description: "MRP is required. Please enter a valid MRP.",
        variant: "destructive",
      });
      return false;
    }

    // Validate variants: purchase price and sale price are required
    // In purchase context, only validate variants with qty > 0
    const variantsToValidate = (hideOpeningQty && !masterOnly && formData.product_type !== 'service')
      ? variantRows.filter((v) => (v.purchase_qty || 0) > 0)
      : variantRows;

    for (let i = 0; i < variantsToValidate.length; i++) {
      const variant = variantsToValidate[i];
      
      // Check purchase price (optional for Sale Order master-only — the Purchase Bill sets it)
      if (masterOnly ? Number(variant.pur_price) < 0 : (variant.pur_price === undefined || variant.pur_price === null || variant.pur_price <= 0)) {
        toast({
          title: "Validation Error",
          description: `Purchase price is required for variant ${variant.size}${variant.color ? ` (${variant.color})` : ''}. Please enter a valid purchase price.`,
          variant: "destructive",
        });
        return false;
      }
      
      // Check sale price
      if (variant.sale_price === undefined || variant.sale_price === null || variant.sale_price <= 0) {
        toast({
          title: "Validation Error",
          description: `Sale price is required for variant ${variant.size}${variant.color ? ` (${variant.color})` : ''}. Please enter a valid sale price.`,
          variant: "destructive",
        });
        return false;
      }
      
      // Check MRP if enabled from settings
      if (showMrp && (variant.mrp === undefined || variant.mrp === null || variant.mrp <= 0)) {
        toast({
          title: "Validation Error",
          description: `MRP is required for variant ${variant.size}${variant.color ? ` (${variant.color})` : ''}. Please enter a valid MRP.`,
          variant: "destructive",
        });
        return false;
      }
      
      // Check purchase price > sale price
      if (formData.product_type !== 'service' && variant.pur_price > 0 && variant.sale_price > 0 && variant.pur_price > variant.sale_price) {
        toast({
          title: "Price Warning",
          description: `Purchase price (₹${variant.pur_price}) is greater than Sale price (₹${variant.sale_price}) for variant ${variant.size}${variant.color ? ` (${variant.color})` : ''}. Please correct the prices.`,
          variant: "destructive",
        });
        return false;
      }

      // Check barcode is present — skip in purchase / Sale Order master-only context since barcodes are generated at save time
      if (!noBarcode && !hideOpeningQty && !masterOnly && (!variant.barcode || variant.barcode.trim() === '')) {
        toast({
          title: "Barcode Required",
          description: `Barcode is required for variant ${variant.size}${variant.color ? ` (${variant.color})` : ''}. Please generate barcode first.`,
          variant: "destructive",
        });
        return false;
      }
    }

    const barcodesInForm = variants
      .map(v => v.barcode)
      .filter(b => b && b.trim() !== "");
    
    const uniqueBarcodes = new Set(barcodesInForm);
    // Accessories intentionally share one EAN across unit rows — collapse on save.
    const allowSharedAccessoryBarcode =
      Boolean(mobileERPMode?.locked_size_qty) && formData.requires_imei === false;
    if (barcodesInForm.length !== uniqueBarcodes.size && !allowSharedAccessoryBarcode) {
      toast({
        title: "Validation Error",
        description: "Duplicate barcodes found in variants",
        variant: "destructive",
      });
      return false;
    }

    return true;
  };

  const handleSave = async () => {
    // The name-dupe and barcode checks below run before the product insert and
    // can take a few seconds on a slow connection. Without this guard a second
    // click in that window ran a second save, adding the same sizes twice
    // (two product masters, two sets of barcodes).
    if (saveInFlightRef.current) return;
    saveInFlightRef.current = true;
    setLoading(true);
    try {
      await runSave();
    } finally {
      saveInFlightRef.current = false;
      setLoading(false);
    }
  };

  const runSave = async () => {
    const groupForSave = masterOnly ? resolveSizeGroup(formData.size_group_id) : undefined;
    const variantsForSave =
      masterOnly && formData.product_type !== "service"
        ? buildMasterOnlySaleOrderVariants({
            colors: formData.colors,
            selectedSizes,
            groupSizes: groupForSave?.sizes ?? [],
            customSizes,
            existing: variants,
            defaults: {
              pur_price: formData.default_pur_price ?? 0,
              sale_price: formData.default_sale_price ?? 0,
              mrp: formData.default_mrp ?? null,
            },
          })
        : variants;

    if (masterOnly && formData.product_type !== "service" && variantsForSave.length === 0) {
      toast({
        title: "No sizes selected",
        description: "Select at least one size. Those sizes are saved as variants with 0 stock.",
        variant: "destructive",
      });
      return;
    }

    if (!validateForm(variantsForSave)) return;
    if (!currentOrganization?.id) return;

    // Same product name typed with other case / spaces / - _ . / → use the existing
    // product's name exactly, so stock is not split across look-alike names.
    // Only the name is snapped; brand / category / style / price checks below are unchanged.
    let productName = cleanProductName(formData.product_name);
    const nameMatch = await findProductNameMatch(currentOrganization.id, productName);
    if (nameMatch && nameMatch.product_name !== productName) {
      productName = nameMatch.product_name;
      setFormData((prev) => ({ ...prev, product_name: nameMatch.product_name }));
    }

    // Purchase, serialised: a scanned IMEI that already exists belongs to that
    // product's unit. Route there before the name gate, which would otherwise pick
    // a same-name product by stock and then fail with "IMEI … is already used on
    // another product" (e.g. two look-alike products, IMEI on the one with less stock).
    if (onUseExistingProductSizes && formData.requires_imei === true) {
      const typedImeis = variants
        .filter((v) => (Number(v.purchase_qty) || 0) > 0 && !disabledSizes.has(v.size))
        .map((v) => String(v.barcode || "").trim())
        .filter(Boolean);
      if (typedImeis.length > 0) {
        try {
          const imeiOwners = await findBarcodeConflictsInOrg(typedImeis, currentOrganization.id, {
            forceUnique: true,
          });
          const ownerId = imeiOwners.find((c) => c.productId)?.productId;
          if (ownerId) {
            useExistingProductForTypedSizes(ownerId);
            return;
          }
        } catch {
          // Lookup failed: fall through to the normal checks below.
        }
      }
    }

    // Name-dupe gate: same normalized name + category already in the org →
    // confirm before inserting. Bypass ("Create anyway") is an explicit second
    // click recorded per name+category; the default path stops here.
    const dupeKey = normalizeProductNameKey(productName, formData.category);
    if (nameDupeConfirmedKeyRef.current !== dupeKey) {
      const dupes = await findSameNameProductsInOrg(
        currentOrganization.id,
        productName,
        formData.category,
      );
      if (dupes.length > 0) {
        // Purchase: an unused same-name product (0 stock, no bills) is reused
        // straight away.
        if (onUseExistingProductSizes) {
          // Only a product with the same brand + style is the same item (BRA cup B
          // vs cup C). None → it is a new product: create it as typed, no popup.
          const sameItem = filterSameProductIdentity(dupes, formData);
          const reuseId = await pickUnusedSameNameProduct(sameItem);
          // Owner request 2026-09-29: never ask in purchase entry. Use the same-name
          // product holding stock (oldest on a tie), also when several match
          // (e.g. MTR roll products duplicated by earlier "Create anyway").
          const targetId = reuseId || pickPreferredSameNameProduct(sameItem);
          if (targetId) {
            // Exception: the name was never typed this time (carried over from the last
            // product) and the rows bring a colour that product does not have. That is
            // usually a different article entered without changing the name → ask.
            if (
              !productNameTouchedRef.current &&
              prefilledReuseConfirmedRef.current !== targetId &&
              productNameMatchKey(productName) === productNameMatchKey(prefilledProductNameRef.current)
            ) {
              const newColours = await coloursMissingOnProduct(targetId);
              if (newColours.length > 0) {
                const target = sameItem.find((m) => m.id === targetId);
                setPrefilledNameReuse({
                  productId: targetId,
                  productName: target?.product_name || productName,
                  newColours,
                });
                return;
              }
            }
            useExistingProductForTypedSizes(targetId);
            return;
          }
        } else {
          setNameDupeMatches(dupes);
          setShowNameDupeDialog(true);
          return;
        }
      }
    }

    let variantsToCreate = masterOnly
      ? variantsForSave.map((v) => ({ ...v }))
      : (hideOpeningQty && formData.product_type !== 'service')
      ? variants.filter((v) => (v.purchase_qty || 0) > 0 && !disabledSizes.has(v.size) && (formData.colors.length === 0 || !v.color || formData.colors.includes(v.color))).map(v => ({ ...v }))
      : [...variants];

    // Accessories: N UI unit rows → one SKU per color+MRP tier with summed purchase_qty + shared EAN.
    if (
      mobileERPMode?.locked_size_qty &&
      formData.requires_imei === false &&
      variantsToCreate.length > 0
    ) {
      const collapsed = new Map<string, ProductVariant>();
      for (const v of variantsToCreate) {
        const key = accessoryVariantCollapseKey(v.color, v.mrp, v.sale_price);
        const existing = collapsed.get(key);
        if (!existing) {
          collapsed.set(key, {
            ...v,
            size: "None",
            purchase_qty: v.purchase_qty || 1,
          });
        } else {
          existing.purchase_qty = (existing.purchase_qty || 0) + (v.purchase_qty || 0);
          if (!existing.barcode?.trim() && v.barcode?.trim()) {
            existing.barcode = v.barcode;
            existing.barcode_source = v.barcode_source;
          }
        }
      }
      variantsToCreate = [...collapsed.values()];
    }

    // MRP setting OFF: the MRP box is hidden, so any MRP here came from hidden pre-fill
    // (last product / size grid). Save none; POS then uses the sale price as MRP.
    if (mrpSettingOffRef.current && formData.product_type !== "service") {
      variantsToCreate = variantsToCreate.map((v) => ({ ...v, mrp: null }));
    }

    // Settings > Purchase "Individual barcode for every piece": S = 2 becomes two
    // qty-1 rows, each saved as its own variant with its own generated barcode.
    // A scanned/typed (supplier) barcode stays on one row — it is printed on the goods.
    if (
      perPieceBarcodeEnabled &&
      createdInPurchase === true &&
      hideOpeningQty &&
      isAutoBarcode &&
      !masterOnly &&
      formData.product_type !== "service" &&
      !(mobileERPMode?.enabled && formData.requires_imei) &&
      !isPerPieceMeasuredUom(formData.uom)
    ) {
      variantsToCreate = expandRowsIntoPieces(
        variantsToCreate,
        (v) => v.purchase_qty,
        (v) => !String(v.barcode || "").trim() || v.barcode_source === "generated",
        (v, index) => {
          const piece = { ...v, purchase_qty: 1 };
          if (index === 0) return piece;
          const { barcode_source: _drop, ...rest } = piece;
          return { ...(rest as ProductVariant), barcode: "" };
        },
      ).rows;
    }

    /** Rows given the product's existing group barcode (SQL 176): already in use on purpose. */
    const groupBarcodeVariants = new Set<ProductVariant>();
    if (variantsToCreate.length > 0) {
      // Sale Order master create has no barcode column on the size chips.
      // Fill any blank barcode here so the checked sizes are real variants.
      // Mobile ERP "Normal product" always gets a generated barcode when none was typed.
      if (!noBarcode && ((hideOpeningQty && isAutoBarcode) || masterOnly || (mobileERPMode?.enabled && mobileLocalItem))) {
        // Common barcode series (SQL 176, Patel R Choice): this product name already has a
        // barcode in this shop or another shop of the group → the new price keeps that barcode
        // (POS then asks which price). Off / no group / SQL not run → null, next number as before.
        if (!masterOnly && !(mobileERPMode?.enabled && formData.requires_imei)) {
          try {
            const groupBarcode = await fetchGroupBarcodeForProductName(
              supabase as unknown as OrgGroupBarcodesDb,
              currentOrganization.id,
              productName,
            );
            // One product cannot hold two rows with the same size, colour and barcode
            // (e.g. per-piece barcodes): then every row takes the next number, as before.
            const sizeColourKeys = variantsToCreate.map((v) => `${v.color || ""}\u0000${v.size || ""}`);
            const filled =
              new Set(sizeColourKeys).size === sizeColourKeys.length
                ? fillBlankBarcodesWithGroupBarcode(variantsToCreate, groupBarcode, variantWithGeneratedBarcode)
                : [];
            filled.forEach((at) => groupBarcodeVariants.add(variantsToCreate[at]));
          } catch (e) {
            console.warn("Group barcode lookup failed; using the next number", e);
          }
        }
        // All blank barcodes in one request (65 pieces = 1 request, not 65 one after another).
        const blankAt = variantsToCreate.flatMap((v, i) => (v.barcode ? [] : [i]));
        if (blankAt.length > 0) {
          const codes = await generateNextBarcodes(currentOrganization.id, blankAt.length);
          blankAt.forEach((at, k) => {
            if (codes[k]) variantsToCreate[at] = variantWithGeneratedBarcode(variantsToCreate[at], codes[k]);
          });
        }
      }

      const missingBarcode = !noBarcode && variantsToCreate.some(v => !v.barcode || !v.barcode.trim());
      if (missingBarcode) {
        toast({
          title: mobileERPMode?.enabled && formData.requires_imei ? "IMEI Required" : "Barcode Required",
          description: isAutoBarcode
            ? "Failed to generate barcodes. Please try again."
            : mobileERPMode?.enabled && formData.requires_imei
              ? "Please scan IMEI for all variants before adding to bill"
              : "Please scan or enter barcode for all variants before adding to bill",
          variant: "destructive",
        });
        return;
      }

      if (mobileERPMode?.enabled && formData.requires_imei) {
        const invalidIMEI = variantsToCreate.find(v => {
          const cleaned = (v.barcode || '').replace(/\s/g, '');
          return !/^[a-zA-Z0-9\-_.\/]+$/.test(cleaned) || cleaned.length < (mobileERPMode.imei_min_length || 4) || cleaned.length > (mobileERPMode.imei_max_length || 25);
        });
        if (invalidIMEI) {
          toast({
            title: "Invalid IMEI",
            description: `IMEI must be ${mobileERPMode.imei_min_length}-${mobileERPMode.imei_max_length} characters. Check: ${invalidIMEI.barcode}`,
            variant: "destructive",
          });
          return;
        }
      }

      try {
        const conflicts = await findBarcodeConflictsInOrg(
          variantsToCreate.map((v) => v.barcode),
          currentOrganization.id,
          {
            incomingByBarcode: Object.fromEntries(
              variantsToCreate.map((v) => [
                String(v.barcode || "").trim(),
                {
                  salePrice: Number(v.sale_price) || 0,
                  mrp: v.mrp ?? null,
                  requiresImei: formData.requires_imei === true,
                },
              ]),
            ),
          },
        );
        if (conflicts.length > 0) {
          const first = conflicts[0];
          // Purchase entry (owner request 2026-09-29): no error, no label — put the
          // rows on the bill against the product that already has this barcode.
          // IMEI units go through the serialised path, which reuses that exact unit
          // and refuses an IMEI that belongs to a different product.
          if (onUseExistingProductSizes) {
            if (formData.requires_imei === true && first.productId) {
              useExistingProductForTypedSizes(first.productId);
              return;
            }
            if (onUseExistingProduct) {
              rememberAddedProductForNextEntry();
              onUseExistingProduct(buildUseExistingProductPayload(first.barcode, variantsToCreate));
              return;
            }
          }
          setBarcodeConflict({
            barcode: first.barcode,
            productName: first.productName,
          });
          toast({
            title: "Duplicate Barcode Error",
            description: `Same barcode at the same MRP already exists: ${formatBarcodeConflictMessage(conflicts)}. Use a different MRP or open the existing product.`,
            variant: "destructive",
            action: onUseExistingProduct ? (
              <ToastAction
                altText="Use existing product"
                onClick={() => onUseExistingProduct(buildUseExistingProductPayload(first.barcode, variantsToCreate))}
              >
                Use existing product
              </ToastAction>
            ) : undefined,
          });
          return;
        }
      } catch (error) {
        console.error("Barcode validation error:", error);
        toast({
          title: "Validation Error",
          description: "Failed to validate barcodes. Please try again.",
          variant: "destructive",
        });
        return;
      }
    }

    try {
      const productColor = formData.colors.length > 0 ? formData.colors[0] : null;
      
      const productPayload = {
        product_type: formData.product_type,
        product_name: productName,
        category: formData.category || null,
        brand: canonicalizeProductBrand(formData.brand) || null,
        style: formData.style || null,
        color: productColor,
        hsn_code: formData.hsn_code || null,
        gst_per: formData.purchase_gst_percent ?? formData.gst_per,
        purchase_gst_percent: formData.purchase_gst_percent,
        sale_gst_percent: formData.sale_gst_percent,
        uom: formData.uom || DEFAULT_UOM,
        default_pur_price: masterOnly ? formData.default_pur_price || 0 : formData.default_pur_price,
        default_sale_price: formData.default_sale_price,
        purchase_discount_type: formData.default_pur_discount ? 'percent' : null,
        purchase_discount_value: formData.default_pur_discount || null,
        sale_discount_type: formData.default_sale_discount ? 'percent' : null,
        sale_discount_value: formData.default_sale_discount || null,
        pricing_sale_disc_percent: normalizePricingSaleDiscPercent(pricingDiscPercent),
        status: formData.status,
        organization_id: currentOrganization.id,
        created_in_purchase: createdInPurchase === true,
        // Non-mobile-ERP orgs have no toggle: reuse a stored category/global
        // preference when one exists, else keep the safe default (true).
        requires_imei: mobileERPMode?.enabled
          ? formData.requires_imei !== false
          : hasRequiresImeiStoredPreference(formData.category)
            ? getRequiresImeiFormDefault(formData.category)
            : true,
        // In roll-wise MTR mode, no size group is used — force null to avoid stale FK
        size_group_id: (rollWiseMtrEnabled && formData.uom === 'MTR')
          ? null
          : (formData.size_group_id && sizeGroups.some(g => g.id === formData.size_group_id) ? formData.size_group_id : null),
      };
      
      let { data: productData, error: productError } = await insertProductsPreferringPurchaseFlag(
        [productPayload as Record<string, unknown>],
        { select: "*", single: true },
      );

      if (productError && isMissingPricingSaleDiscPercentColumn(productError)) {
        const retry = await insertProductsPreferringPurchaseFlag(
          [omitPricingSaleDiscPercentField(productPayload as Record<string, unknown>)],
          { select: "*", single: true },
        );
        productData = retry.data;
        productError = retry.error;
      }

      if (productError) throw productError;

      // Markdown % (Sale Bill): its own small write, so the product save never depends on it.
      const productMarkdown = parseProductMarkdownInput(markdownInput);
      if (productMarkdown !== null && productData?.id) {
        const md = await saveProductMarkdown(currentOrganization.id, productData.id, productMarkdown);
        if (md.ok) invalidateMarkdownQueries(queryClient, currentOrganization.id);
        else toast({ title: "Markdown % not saved", description: md.reason, variant: "destructive" });
      }

      // Insert variants — prepared and validated before product insert
      let insertedVariants: any[] = [];
      if (variantsToCreate.length > 0) {
        const claimedGenerated = new Set<string>();
        // Generated values may have sat in dialog state (auto-generate button,
        // unsaved-draft restore, or the variants-created effect) while another
        // tab saved. Re-check immediately before insert; skip external EANs.
        // All sizes are checked in one lookup instead of one round trip per size.
        const generatedVariants = variantsToCreate.filter(
          (v) => v.barcode_source === "generated" && !groupBarcodeVariants.has(v),
        );
        const freshGenerated = await ensureFreshGeneratedBarcodes(
          currentOrganization.id,
          generatedVariants.map((v) => v.barcode.trim()),
          claimedGenerated,
        );
        const freshBarcodeByVariant = new Map(
          generatedVariants.map((v, i) => [v, freshGenerated[i]] as const),
        );
        const variantsToInsert = [];
        for (const v of variantsToCreate) {
          const isGenerated = v.barcode_source === "generated";
          let barcode = v.barcode.trim();
          if (isGenerated && !groupBarcodeVariants.has(v)) {
            barcode = freshBarcodeByVariant.get(v) ?? barcode;
            v.barcode = barcode;
          }
          variantsToInsert.push({
            product_id: productData.id,
            organization_id: currentOrganization.id,
            color: v.color || null,
            size: v.size,
            pur_price: v.pur_price || 0,
            sale_price: v.sale_price,
            mrp: v.mrp,
            barcode,
            barcode_source: noBarcode && !barcode ? NO_BARCODE_SOURCE : isGenerated ? "generated" : "external",
            active: v.active,
            opening_qty: formData.product_type === 'service' || masterOnly ? 0 : v.opening_qty,
            // Service products have unlimited/virtual stock — no physical stock tracking.
            // Master-only (Sale Order) never adds stock; the Purchase Bill does.
            stock_qty: formData.product_type === 'service' ? 999999 : masterOnly ? 0 : v.opening_qty,
          });
        }

        const insertVariantRows = () =>
          supabase.from("product_variants").insert(variantsToInsert).select();

        let { data: variantsData, error: variantsError } = await insertVariantRows();
        if (
          variantsError &&
          variantsToInsert.some((row) => row.barcode_source === "generated") &&
          isBarcodeCollisionError(variantsError)
        ) {
          const retryClaimed = new Set<string>();
          const groupCodes = new Set([...groupBarcodeVariants].map((v) => v.barcode.trim()));
          for (const row of variantsToInsert) {
            if (row.barcode_source !== "generated" || groupCodes.has(row.barcode)) continue;
            row.barcode = await ensureFreshGeneratedBarcode(
              currentOrganization.id,
              row.barcode,
              retryClaimed,
            );
          }
          const retry = await insertVariantRows();
          variantsData = retry.data;
          variantsError = retry.error;
        }

        if (variantsError) throw variantsError;
        insertedVariants = variantsData || [];

        // Create stock movements for opening quantities (skip for service products)
        if (insertedVariants.length > 0 && formData.product_type !== 'service') {
          const stockMovements = insertedVariants
            .filter((v) => v.opening_qty > 0)
              .map((v) => ({
                variant_id: v.id,
                quantity: v.opening_qty,
                movement_type: "reconciliation",
                notes: `Opening stock for ${productName} - ${v.color ? v.color + ' / ' : ''}${v.size}`,
                organization_id: currentOrganization.id,
              }));

          if (stockMovements.length > 0) {
            // Audit row only (stock is already on the variant): log a failure, never block.
            await bestEffortWrite("product-entry:opening-stock-log", () => supabase.from("stock_movements").insert(stockMovements), {
              organizationId: currentOrganization.id,
            });
          }
        }
      }

      toast({
        title: "Success",
        description: `Product "${productName}" created`,
      });

      invalidateProductDashboardQueries(queryClient, currentOrganization.id);

      // Save last product details for quick entry next time
      rememberAddedProductForNextEntry();
      commitProductFormSuggestions(formData);

      // Call the callback with product data — include purchase_qty from variants
      // Prefer qty from the pre-insert payload so accessory Unit-N → collapsed "None"
      // rows still carry the summed purchase_qty (UI rows won't match by size).
      const variantsWithQty = insertedVariants.map((iv: any) => {
        // Per-piece barcodes put several rows on one size/colour: match by barcode first.
        const fromPrepared =
          variantsToCreate.find((v) => String(v.barcode || "").trim() === String(iv.barcode || "").trim()) ??
          variantsToCreate.find(
            (v) => v.size === iv.size && (v.color || "") === (iv.color || ""),
          );
        const matchingVariant = variants.find(
          (v) => v.size === iv.size && (v.color || "") === (iv.color || ""),
        );
        return {
          ...iv,
          purchase_qty: fromPrepared?.purchase_qty || matchingVariant?.purchase_qty || 0,
        };
      });

      onProductCreated({
        id: productData.id,
        product_name: productData.product_name,
        brand: productData.brand,
        category: productData.category,
        gst_per: productData.gst_per || 0,
        purchase_gst_percent: productData.purchase_gst_percent ?? productData.gst_per ?? 0,
        sale_gst_percent: productData.sale_gst_percent ?? productData.gst_per ?? 0,
        hsn_code: productData.hsn_code,
        color: productData.color,
        style: productData.style,
        uom: productData.uom || 'NOS',
        purchase_discount_type: productData.purchase_discount_type,
        purchase_discount_value: productData.purchase_discount_value,
        // Pass the real column value — do not coerce missing → true.
        requires_imei: (productData as { requires_imei?: boolean | null }).requires_imei === true,
        variants: variantsWithQty,
      });

      onOpenChange(false);
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to save product",
        variant: "destructive",
      });
    }
  };

  /** Extra size groups still in use: every size of the group is on the product (primary group or custom sizes). */
  const activeExtraSizeGroups = (): SizeGroup[] => {
    const primary = resolveSizeGroup(formData.size_group_id);
    if (!primary || primary.id === NO_SIZE_GROUP) return [];
    const have = new Set([...(primary.sizes ?? []), ...customSizes]);
    return extraSizeGroupIds
      .filter((id) => id !== primary.id)
      .map((id) => sizeGroups.find((g) => g.id === id))
      .filter((g): g is SizeGroup => !!g && (g.sizes ?? []).length > 0 && g.sizes.every((s) => have.has(s)));
  };

  /** Pick a size group on the purchase Add New Product form. First pick = main group; later picks add their sizes. */
  const handlePurchaseSizeGroupPick = (value: string) => {
    const primary = resolveSizeGroup(formData.size_group_id);
    const startFresh = () => {
      setExtraSizeGroupIds([]);
      setCustomSizes([]);
      setFormData((prev) => ({ ...prev, size_group_id: value }));
      const group = resolveSizeGroup(value);
      setSelectedSizes(group ? [...group.sizes] : []);
      if (hideOpeningQty) {
        setVariants([]);
        setShowVariants(false);
      }
    };
    if (!primary || value === NO_SIZE_GROUP || primary.id === NO_SIZE_GROUP) {
      startFresh();
      return;
    }
    if (value === primary.id || activeExtraSizeGroups().some((g) => g.id === value)) return;
    const group = sizeGroups.find((g) => g.id === value);
    if (!group) return;
    const have = new Set([...(primary.sizes ?? []), ...customSizes]);
    const added = (group.sizes ?? []).filter((s) => !have.has(s));
    setExtraSizeGroupIds((prev) => [...prev.filter((id) => id !== value), value]);
    if (added.length > 0) {
      setCustomSizes((prev) => [...prev, ...added]);
      setSelectedSizes((prev) => [...prev, ...added.filter((s) => !prev.includes(s))]);
    }
  };

  /** Remove a picked size group chip. Removing the main group makes the next picked group the main one. */
  const handlePurchaseSizeGroupRemove = (groupId: string) => {
    const primary = resolveSizeGroup(formData.size_group_id);
    if (!primary) return;
    const extras = activeExtraSizeGroups();
    if (groupId === primary.id) {
      if (extras.length === 0) {
        setFormData((prev) => ({ ...prev, size_group_id: "" }));
        setSelectedSizes([]);
        setCustomSizes([]);
        setExtraSizeGroupIds([]);
        if (hideOpeningQty) {
          setVariants([]);
          setShowVariants(false);
        }
        return;
      }
      const [next, ...rest] = extras;
      const keep = new Set([...next.sizes, ...rest.flatMap((g) => g.sizes)]);
      const handTyped = customSizes.filter((s) => !primary.sizes.includes(s) && !keep.has(s));
      const extraGroupSizes = rest.flatMap((g) => g.sizes).filter((s) => !next.sizes.includes(s));
      setCustomSizes([...new Set([...extraGroupSizes, ...handTyped])]);
      setExtraSizeGroupIds(rest.map((g) => g.id));
      setFormData((prev) => ({ ...prev, size_group_id: next.id }));
      setSelectedSizes((prev) => prev.filter((s) => !primary.sizes.includes(s) || keep.has(s)));
      return;
    }
    const removed = extras.find((g) => g.id === groupId);
    setExtraSizeGroupIds((prev) => prev.filter((id) => id !== groupId));
    if (!removed) return;
    const stillUsed = new Set([...primary.sizes, ...extras.filter((g) => g.id !== groupId).flatMap((g) => g.sizes)]);
    const drop = new Set(removed.sizes.filter((s) => !stillUsed.has(s)));
    setCustomSizes((prev) => prev.filter((s) => !drop.has(s)));
    setSelectedSizes((prev) => prev.filter((s) => !drop.has(s)));
    setDisabledSizes((prev) => {
      const next = new Set(prev);
      drop.forEach((s) => next.delete(s));
      return next;
    });
  };

  const handleAddColor = (raw: string = colorInput) => {
    if (raw.trim()) {
      // Reuse the saved spelling ("bk gray" → "BK GRAY") so the shop doesn't get look-alike colours.
      const colorsToAdd = raw
        .split(",")
        .map(c => c.trim())
        .filter(c => c)
        .map(c => existingColors.find(e => e.toLowerCase() === c.toLowerCase()) ?? c);
      const taken = new Set(formData.colors.map(c => c.toLowerCase()));
      const uniqueNewColors = colorsToAdd.filter(c => {
        const key = c.toLowerCase();
        if (taken.has(key)) return false;
        taken.add(key);
        return true;
      });
      if (uniqueNewColors.length > 0) {
        setFormData((prev) => ({ ...prev, colors: [...prev.colors, ...uniqueNewColors] }));
        if (currentOrganization?.id) {
          const orgId = currentOrganization.id;
          const cache = loadProductSuggestionCache(orgId);
          const nextColors = uniqueNewColors.reduce(
            (list, color) => appendUniqueSorted(list, color),
            cache.colors,
          );
          const next = { ...cache, colors: nextColors };
          saveProductSuggestionCache(orgId, next);
          setExistingColors(nextColors);
        }
      }
      setColorInput("");
    }
  };

  const handleRemoveColor = (colorToRemove: string) => {
    setFormData((prev) => ({
      ...prev,
      colors: prev.colors.filter(c => c !== colorToRemove),
    }));
  };

  // Mobile ERP: open IMEI scan dialog (serialized products only)
  const openImeiScanDialog = useCallback(() => {
    if (formData.requires_imei === false) return;
    const color = formData.colors.length > 0 ? formData.colors[0] : "";
    setImeiScanColor(color);
    setImeiScanOpen(true);
  }, [formData.colors, formData.requires_imei]);

  // Enter key moves to next field (like Tab), with configurable skip from style
  /**
   * Enter / Tab on the last size qty. Default: Add to Bill. With "1st size Purchase Price"
   * (Settings → Purchase) the size price table is shown and the cursor goes to the first listed
   * size's Pur Price — with a size group too (the table was hidden there, so the cursor always
   * fell through to Add to Bill; Free Size worked only because its table is always shown).
   */
  const focusAfterLastSizeQty = useCallback(() => {
    const addButton = () => document.getElementById("btn-add-all-sizes")?.focus();
    if (cursorAfterSizeQty !== "pur_price") {
      addButton();
      return;
    }
    setShowVariants(true);
    // The table renders on the next frame; its first row is the first size with a qty.
    const focusFirstPur = (triesLeft: number) => {
      const firstPur = document.querySelector<HTMLInputElement>('[id^="variant-pur-price-"]');
      if (firstPur) {
        firstPur.focus();
        firstPur.select?.();
        return;
      }
      if (triesLeft > 0) window.requestAnimationFrame(() => focusFirstPur(triesLeft - 1));
      else addButton();
    };
    window.requestAnimationFrame(() => focusFirstPur(5));
  }, [cursorAfterSizeQty]);

  const handleEnterAsTab = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      const currentEl = e.target as HTMLElement;
      e.preventDefault();
      const currentId = currentEl.id || currentEl.getAttribute("name") || "";

      // After style field, jump based on setting
      if (currentId === "style") {
        if (cursorAfterStyle === 'pur_price') {
          const purPriceEl = document.getElementById("default_pur_price");
          if (purPriceEl) { purPriceEl.focus(); return; }
        } else {
          // hsn → pur_gst → sale_gst → pur_price sequence
          const hsnEl = document.getElementById("hsn_code");
          if (hsnEl) { hsnEl.focus(); return; }
        }
      }
      // HSN → Pur GST
      if (currentId === "hsn_code" && cursorAfterStyle === 'hsn') {
        purGstRef.current?.focus();
        return;
      }
      // Pur GST → Sale GST
      if (currentId === "purchase_gst_percent" && cursorAfterStyle === 'hsn') {
        saleGstRef.current?.focus();
        return;
      }
      // Sale GST → Pur Price
      if (currentId === "sale_gst_percent" && cursorAfterStyle === 'hsn') {
        const purPriceEl = document.getElementById("default_pur_price");
        if (purPriceEl) { purPriceEl.focus(); return; }
      }

      focusNextFieldInProductForm(currentEl);
    }
  }, [cursorAfterStyle, purGstRef, saleGstRef]);

  const handleSelectEnterAsTab = useCallback((e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      focusNextFieldInProductForm(e.currentTarget);
    }
  }, []);

  const isPurchaseBillForm = !!hideOpeningQty;
  const purchaseTypography = isPurchaseBillForm
    ? {
        dialog:
          "purchase-add-product-dialog text-[16px] [&_label]:text-[14px] [&_label]:font-bold [&_label]:text-slate-700 [&_label]:leading-tight [&_input]:h-10 [&_input]:text-[16px] [&_input]:font-semibold [&_button[role=combobox]]:h-10 [&_button[role=combobox]]:text-[16px] [&_button[role=combobox]]:font-semibold",
        selectContent: "text-[16px]",
        fieldLabel: "text-[14px] font-bold text-slate-700 leading-tight",
        priceInput:
          "!h-9 min-h-9 max-h-9 py-0.5 px-2 !text-[17px] !font-bold leading-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none",
        qtyInput:
          "!h-9 min-h-9 max-h-9 py-0.5 px-1 !text-[17px] !font-bold leading-none text-center [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none",
        priceFieldLabel: "font-bold text-[14px] text-slate-700 leading-tight",
      }
    : {
        dialog: "",
        selectContent: "",
        fieldLabel: "",
        priceInput: "",
        qtyInput: "",
        priceFieldLabel: "",
      };

  return (
    <>
      <Dialog open={open} onOpenChange={handleDialogOpenChange}>
        <DialogContent
          className={cn(
            "p-0 font-outfit !flex !flex-col gap-0 overflow-hidden",
            isPurchaseBillForm
              ? "max-w-7xl w-[min(96vw,80rem)] h-auto max-h-[min(96vh,100dvh)]"
              : "max-w-6xl max-h-[92vh]",
            purchaseTypography.dialog,
            isPurchaseBillForm && "product-entry-premium"
          )}
        >
          {!isPurchaseBillForm && (
          <div className="mx-6 mt-6 mb-2 rounded-xl border-[1.5px] border-success/30 bg-gradient-to-br from-success/5 to-success/10 p-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-success/20 to-success/30 flex items-center justify-center flex-shrink-0">
                <span className="text-lg">🧾</span>
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="font-bold text-success text-sm">
                  {masterOnly ? masterOnlyNote?.title ?? "Sale Order — Add New Product" : "Purchase Bill — Add New Product"}
                </h3>
                <p className="text-muted-foreground text-[11px]">
                  {masterOnly
                    ? masterOnlyNote?.description ?? "Creates the product master only (0 stock). Stock is added later when you select this product in the Purchase Bill."
                    : "Fill product details to add directly to purchase bill"}
                </p>
              </div>
            </div>
          </div>
          )}
          <DialogHeader className={cn(isPurchaseBillForm ? "pe-titlebar flex-shrink-0" : "px-6 pb-2 sr-only")}>
            <DialogTitle className={cn(isPurchaseBillForm && "text-[17px] font-bold tracking-wide text-white")}>
              Add New Product
            </DialogTitle>
            {!isPurchaseBillForm && (
              <DialogDescription>Create a new product with size variants</DialogDescription>
            )}
          </DialogHeader>
          
          <div 
            className={cn(
              "flex-1 min-h-0 overflow-y-auto overscroll-contain scrollbar-thin",
              isPurchaseBillForm ? "px-5" : "px-6"
            )}
            style={{ scrollBehavior: 'smooth' }}
            ref={(node) => {
              if (node && !node.dataset.scrollListenerAttached) {
                node.dataset.scrollListenerAttached = 'true';
                node.addEventListener('scroll', () => {
                  const btn = document.getElementById('product-dialog-back-to-top');
                  if (btn) {
                    btn.style.display = node.scrollTop > 200 ? 'flex' : 'none';
                  }
                });
                (window as any).__productDialogViewport = node;
              }
            }}
          >
            <div data-product-form className={cn(isPurchaseBillForm ? "space-y-3 py-3 pb-3" : "space-y-6 py-4 pb-8")}>
              {/* Goods / Service, copy-from search and Image: one row on the purchase bill form. */}
              <div className={cn(isPurchaseBillForm ? "pe-top-row flex flex-wrap items-center gap-2" : "space-y-6")}>
              {/* Product Type — Card Selector */}
              <div className={cn(isPurchaseBillForm ? "contents" : "flex items-center justify-between gap-3")}>
                <div className={cn("flex gap-2", isPurchaseBillForm ? "order-1 shrink-0 pe-type-pills" : "flex-1")}>
                  {([
                    { value: 'goods' as ProductType, icon: '📦', label: 'Goods' },
                    { value: 'service' as ProductType, icon: '🔧', label: 'Service' },
                  ]).map(pt => {
                    const isActive = formData.product_type === pt.value && !mobileLocalItem;
                    return (
                    <button
                      key={pt.value}
                      type="button"
                      onClick={() => {
                        const isService = pt.value === 'service';
                        const leavingLocalItem = mobileLocalItem;
                        setMobileLocalItem(false);
                        // Type changed on a new product: drop the rows the other type made. A size
                        // group picked first (or the shop's default size group) had already made a
                        // "None" row with qty 0, so Service kept it: no service barcode, no qty, and
                        // "Enter qty per size above" with the size grid hidden (Dec 2026). Back to
                        // Goods, the service row (with its service number) stayed instead of the size grid.
                        if (pt.value !== formData.product_type && !variants.some((v) => v.id)) {
                          serviceBarcodeReqRef.current++;
                          setVariants([]);
                          if (!isService) setVariantRebuildTick((n) => n + 1);
                        }
                        setFormData((prev) => ({
                          ...prev,
                          product_type: pt.value as ProductType,
                          default_pur_price: isService ? 1 : formData.default_pur_price,
                          default_sale_price: isService ? 1 : formData.default_sale_price,
                          default_mrp: isService ? undefined : formData.default_mrp,
                          // Back from "Normal product": IMEI choice returns to the usual default.
                          ...(leavingLocalItem
                            ? { requires_imei: getRequiresImeiFormDefault(formData.category) }
                            : {}),
                        }));
                      }}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg border-[1.5px] cursor-pointer transition-all duration-200 text-left ${
                        isActive
                          ? 'border-primary bg-primary/5'
                          : 'border-border bg-card hover:border-primary/30'
                      }`}
                    >
                      <span className="text-sm">{pt.icon}</span>
                      <span className={cn("font-bold", isPurchaseBillForm ? "text-sm" : "text-xs", isActive ? 'text-primary' : 'text-foreground')}>{pt.label}</span>
                    </button>
                    );
                  })}
                  {mobileERPMode?.enabled && (
                    <button
                      key="mobile-local-item"
                      type="button"
                      title="Local item without a maker barcode: no IMEI, barcode generated automatically"
                      onClick={() => {
                        setMobileLocalItem(true);
                        setFormData((prev) => ({
                          ...prev,
                          product_type: "goods",
                          requires_imei: false,
                          default_pur_price: formData.product_type === "service" ? undefined : formData.default_pur_price,
                          default_sale_price: formData.product_type === "service" ? undefined : formData.default_sale_price,
                        }));
                      }}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg border-[1.5px] cursor-pointer transition-all duration-200 text-left ${
                        mobileLocalItem
                          ? 'border-primary bg-primary/5'
                          : 'border-border bg-card hover:border-primary/30'
                      }`}
                    >
                      <span className="text-sm">🏷️</span>
                      <span className={cn("font-bold", isPurchaseBillForm ? "text-sm" : "text-xs", mobileLocalItem ? 'text-primary' : 'text-foreground')}>Normal product</span>
                    </button>
                  )}
                </div>

                {/* Image Import */}
                <div className={cn("flex items-center gap-2", isPurchaseBillForm && "order-3 shrink-0")}>
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleImageChange}
                    className="hidden"
                  />
                  {productImage ? (
                    <div className="relative">
                      <img
                        src={productImage}
                        alt="Product"
                        className="h-12 w-12 object-cover rounded-lg border shadow-sm"
                      />
                      <button
                        type="button"
                        onClick={handleRemoveImage}
                        className="absolute -top-1.5 -right-1.5 bg-destructive text-destructive-foreground rounded-full p-0.5 hover:bg-destructive/90 shadow-sm"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => imageInputRef.current?.click()}
                      className="gap-1.5 font-semibold"
                    >
                      <ImagePlus className="h-4 w-4" />
                      Image
                    </Button>
                  )}
                </div>
              </div>

              {formData.product_type === 'service' && (
                <div className="order-4 basis-full flex items-start gap-2 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-lg px-3 py-2">
                  <span className="text-blue-500 text-sm mt-0.5">ℹ️</span>
                  <div className="text-xs text-blue-700 dark:text-blue-300 leading-relaxed">
                    <strong>Service Product:</strong> No size/stock tracking. Sale price defaults to ₹1 — actual price is entered at sale/POS time.
                    Barcode can be auto-generated or type a custom code (e.g. 501, 502, GARMENT1).
                  </div>
                </div>
              )}

              {/* ── Copy from existing product (optional) ─────── */}
              <div className={cn(
                isPurchaseBillForm
                  ? "pe-copy-search order-2 flex-1 min-w-[280px] flex items-center gap-2"
                  : "rounded-lg border border-dashed border-border/70 bg-muted/20 p-3 space-y-2",
              )}>
                <Label htmlFor="copy-from-product" className={cn("font-bold", isPurchaseBillForm ? "shrink-0 whitespace-nowrap" : "text-sm font-semibold")}>
                  {isPurchaseBillForm ? "Copy from" : "🔍 Search existing product to auto-fill (name / brand / category)"}
                </Label>
                {!isPurchaseBillForm && (
                <p className="text-[11px] text-muted-foreground">
                  Optional — search to copy details, or fill the form manually below.
                </p>
                )}
                <div className={cn("relative", isPurchaseBillForm && "flex-1 min-w-0")}>
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                  <Input
                    ref={copyInputRef}
                    id="copy-from-product"
                    value={copySearch}
                    onChange={(e) => {
                      setCopySearch(e.target.value);
                      updateCopyDropdownPos();
                    }}
                    onFocus={updateCopyDropdownPos}
                    onKeyDown={handleCopySearchKeyDown}
                    placeholder={isPurchaseBillForm ? "Search existing product to auto-fill (name / brand / category)…" : "Type product name, brand, or category…"}
                    className={cn("pl-10", isPurchaseBillForm && "h-10 text-[16px] font-semibold uppercase placeholder:normal-case")}
                    autoComplete="off"
                  />
                  {copyLoading && (
                    <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-muted-foreground" />
                  )}
                </div>
              </div>
              </div>

              {showCopyDropdown &&
                copyResults.length > 0 &&
                createPortal(
                  <div
                    ref={copyDropdownRef}
                    className="fixed z-[200] h-0"
                    data-testid="copy-from-dropdown"
                    style={{
                      top: copyDropdownPos.top - 4,
                      left: copyDropdownPos.left,
                      width: copyDropdownPos.width,
                    }}
                  >
                    <PurchaseToolbarSearchDropdown
                      className="min-w-0 max-h-[360px]"
                      results={copyResults}
                      selectedIndex={copySelectedIndex}
                      onHoverIndex={setCopySelectedIndex}
                      onSelect={(row) => void handleCopyFromProduct(row.product_id, purchaseGroupTierFilter(row))}
                      nameOnly={copySearchOpts.nameOnly}
                      hideCategoryStyleBrand={copySearchOpts.hideCategoryStyleBrand}
                    />
                  </div>,
                  document.body,
                )}

              {/* ── 📋 Product Details ────────────────────────── */}
              {!isPurchaseBillForm && (
              <div className="flex items-center gap-2 pt-1">
                <span className="text-sm">📋</span>
                <span className={cn("font-bold text-foreground font-outfit", isPurchaseBillForm ? "text-[16px]" : "text-[13px]")}>Product Details</span>
                <div className="flex-1 h-px bg-border" />
              </div>
              )}
              <div className={cn(
                "grid",
                isPurchaseBillForm
                  ? "pe-fields grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-x-3 gap-y-2.5"
                  : "grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4",
              )}>
                <div className={cn("space-y-1.5", isPurchaseBillForm ? "col-span-2 lg:col-span-1" : "col-span-2")}>
                  <Label htmlFor="product_name" className={isPurchaseBillForm ? purchaseTypography.fieldLabel : undefined}>{getFieldLabel("product_name", "Product Name")} *</Label>
                    <FreeTextFieldCombobox
                      id="product_name"
                      inputRef={productNameInputRef}
                      value={formData.product_name}
                      onChange={(product_name) => {
                        productNameTouchedRef.current = true;
                        setFormData((prev) => ({ ...prev, product_name }));
                      }}
                      onValueCommitted={(product_name) => commitPreviousValue("productNames", product_name)}
                      onOptionPicked={(picked) => {
                        productNameTouchedRef.current = true;
                        void autoFillFromExistingProductName(picked);
                      }}
                      options={productNames}
                      placeholder={lastProductNameHint}
                      onKeyDown={handleEnterAsTab}
                      className={isPurchaseBillForm ? "h-10 text-[16px] font-semibold" : undefined}
                    />
                </div>

                {isFieldEnabled("category") && (
                  <div className="space-y-2">
                    <Label htmlFor="category">{getFieldLabel("category", "Category")}</Label>
                    <FreeTextFieldCombobox
                      id="category"
                      value={formData.category}
                      onChange={(category) =>
                        setFormData((prev) => ({
                          ...prev,
                          category,
                          ...(mobileERPMode?.enabled
                            ? { requires_imei: getRequiresImeiFormDefault(category) }
                            : {}),
                        }))
                      }
                      onValueCommitted={(category) => commitPreviousValue("categories", category)}
                      options={categories}
                      placeholder="Category"
                      onKeyDown={handleEnterAsTab}
                    />
                  </div>
                )}

                {mobileERPMode?.enabled && formData.product_type !== "service" && !mobileLocalItem && (
                  <div className="flex items-center justify-between gap-3 p-3 border rounded-lg bg-muted/30 col-span-full">
                    <div className="space-y-0.5 min-w-0">
                      <Label htmlFor="requires_imei" className="text-sm font-medium">
                        Unique IMEI / serial per unit
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        On for handsets. Off for accessories that share one EAN barcode (chargers, neckbands, covers).
                      </p>
                    </div>
                    <Switch
                      id="requires_imei"
                      checked={formData.requires_imei !== false}
                      onCheckedChange={(checked) =>
                        setFormData((prev) => ({ ...prev, requires_imei: checked }))
                      }
                    />
                  </div>
                )}

                {isFieldEnabled("brand") && (
                  <div className="space-y-2">
                    <Label htmlFor="brand">{getFieldLabel("brand", "Brand")}</Label>
                    <FreeTextFieldCombobox
                      id="brand"
                      value={formData.brand}
                      onChange={(brand) => setFormData((prev) => ({ ...prev, brand }))}
                      onValueCommitted={(brand) => commitPreviousValue("brands", brand)}
                      options={brands}
                      placeholder="Brand"
                      onKeyDown={handleEnterAsTab}
                    />
                  </div>
                )}

                {isFieldEnabled("style") && (
                  <div className="space-y-2">
                    <Label htmlFor="style">{getFieldLabel("style", "Style")}</Label>
                    <FreeTextFieldCombobox
                      id="style"
                      value={formData.style}
                      onChange={(style) => setFormData((prev) => ({ ...prev, style }))}
                      onValueCommitted={(style) => commitPreviousValue("styles", style)}
                      options={styles}
                      placeholder="Style"
                      onKeyDown={handleEnterAsTab}
                    />
                  </div>
                )}

                {isFieldEnabled("hsn_code") && (
                <div className="space-y-2">
                  <Label htmlFor="hsn_code">{getFieldLabel("hsn_code", "HSN Code")}</Label>
                  <FreeTextFieldCombobox
                    id="hsn_code"
                    value={formData.hsn_code}
                    onChange={(hsn_code) => setFormData((prev) => ({ ...prev, hsn_code }))}
                    onValueCommitted={(hsn_code) => commitPreviousValue("hsnCodes", hsn_code)}
                    options={hsnCodes}
                    placeholder="HSN Code"
                    onKeyDown={handleEnterAsTab}
                  />
                </div>
                )}

                {isColumnVisible('product_entry', 'pur_gst') && (
                <div className="space-y-2">
                  <Label htmlFor="purchase_gst" className="text-blue-600 dark:text-blue-400">Purchase GST %</Label>
                  <Select
                    value={String(normalizeGstPercent(formData.purchase_gst_percent, 18))}
                    onValueChange={(value) => {
                      const val = parseInt(value);
                      setFormData(prev => ({
                        ...prev,
                        purchase_gst_percent: val,
                        gst_per: val,
                        sale_gst_percent: resolveGarmentGstForLine(
                          prev.default_sale_price ?? 0,
                          val,
                          prev.sale_gst_percent,
                          garmentGstSettings,
                        ),
                      }));
                    }}
                  >
                    <SelectTrigger id="purchase_gst_percent" ref={purGstRef} className="border-blue-200 dark:border-blue-800"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (cursorAfterStyle === 'hsn') {
                            saleGstRef.current?.focus();
                          } else {
                            focusNextFieldInProductForm(e.currentTarget);
                          }
                        }
                      }}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className={purchaseTypography.selectContent}>
                      {[0, 3, 5, 12, 18, 28, 40].map((rate) => (
                        <SelectItem key={rate} value={rate.toString()}>{rate}%</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                )}

                {isColumnVisible('product_entry', 'sale_gst') && (
                <div className="space-y-2">
                  <Label htmlFor="sale_gst" className="text-green-600 dark:text-green-400">Sale GST %</Label>
                  {formData.purchase_gst_percent !== formData.sale_gst_percent && (
                    <span className={cn("ml-1 inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-900/30 dark:text-amber-300", isPurchaseBillForm ? "text-xs" : "text-[10px]")}>
                      ≠ Purchase
                    </span>
                  )}
                  {isGarmentGstAutoBumped(formData.default_sale_price, garmentGstSettings) && (
                    <span className={cn("ml-1 inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800 dark:bg-amber-900/30 dark:text-amber-300", isPurchaseBillForm ? "text-xs" : "text-[10px]")}>
                      Auto 18% (&gt;₹{getGarmentGstThreshold(garmentGstSettings)})
                    </span>
                  )}
                  <Select
                    value={String(normalizeGstPercent(formData.sale_gst_percent, 18))}
                    onValueChange={(value) => {
                      setFormData(prev => ({
                        ...prev,
                        sale_gst_percent: parseInt(value),
                      }));
                    }}
                  >
                    <SelectTrigger id="sale_gst_percent" ref={saleGstRef} className="border-green-200 dark:border-green-800"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (cursorAfterStyle === 'hsn') {
                            document.getElementById("default_pur_price")?.focus();
                          } else {
                            focusNextFieldInProductForm(e.currentTarget);
                          }
                        }
                      }}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className={purchaseTypography.selectContent}>
                      {[0, 3, 5, 12, 18, 28, 40].map((rate) => (
                        <SelectItem key={rate} value={rate.toString()}>{rate}%</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="uom">Unit (UOM)</Label>
                  <Select
                    value={formData.uom}
                    onValueChange={(value) => setFormData((prev) => ({ ...prev, uom: value }))}
                  >
                    <SelectTrigger id="uom" onKeyDown={handleSelectEnterAsTab}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className={purchaseTypography.selectContent}>
                      {UOM_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="default_pur_price" className={purchaseTypography.priceFieldLabel}>
                    Purchase Price {!masterOnly && <span className="text-destructive">*</span>}
                  </Label>
                  <CalculatorInput
                    id="default_pur_price"
                    className={purchaseTypography.priceInput}
                    value={formData.default_pur_price ?? ""}
                    onChange={(val) => {
                      const purPrice = val || undefined;
                      const updates: Partial<typeof formData> = { default_pur_price: purPrice };
                      if (purPrice && purPrice > 0 && markupPercent !== "") {
                        const mk = parseFloat(markupPercent);
                        if (!isNaN(mk)) {
                          const disc = parseFloat(pricingDiscPercent);
                          const priced = applyPurchaseMarkupPricing({
                            showMrp,
                            purchasePrice: purPrice,
                            markupPercent: mk,
                            saleDiscPercent: !isNaN(disc) ? disc : 0,
                          });
                          if (showMrp && priced.mrp != null) {
                            updates.default_mrp = priced.mrp;
                          }
                          updates.default_sale_price = priced.salePrice;
                          updates.sale_gst_percent = resolveGarmentGstForLine(
                            priced.salePrice,
                            formData.purchase_gst_percent,
                            formData.sale_gst_percent,
                            garmentGstSettings,
                          );
                        }
                      }
                      setFormData((prev) => ({ ...prev, ...updates }));
                    }}
                    onKeyDown={handleEnterAsTab}
                    placeholder="0"
                  />
                </div>

                {isColumnVisible('product_entry', 'markup') && (
                <div className="space-y-2">
                  <Label htmlFor="markup_percent" className={cn(isPurchaseBillForm ? purchaseTypography.priceFieldLabel : "text-xs")}>
                    Markup %
                  </Label>
                  <Input
                    id="markup_percent"
                    type="number"
                    step="0.01"
                    value={markupPercent}
                    onChange={(e) => {
                      const val = e.target.value;
                      setMarkupPercent(val);
                      const mk = parseFloat(val);
                      const purPrice = formData.default_pur_price;
                      if (!isNaN(mk) && purPrice && purPrice > 0) {
                        const disc = parseFloat(pricingDiscPercent);
                        const priced = applyPurchaseMarkupPricing({
                          showMrp,
                          purchasePrice: purPrice,
                          markupPercent: mk,
                          saleDiscPercent: !isNaN(disc) ? disc : 0,
                        });
                        setFormData((prev) => ({
                          ...prev,
                          ...(showMrp && priced.mrp != null ? { default_mrp: priced.mrp } : {}),
                          default_sale_price: priced.salePrice,
                          sale_gst_percent: resolveGarmentGstForLine(
                            priced.salePrice,
                            formData.purchase_gst_percent,
                            formData.sale_gst_percent,
                            garmentGstSettings,
                          ),
                        }));
                      }
                    }}
                    onKeyDown={handleEnterAsTab}
                    placeholder="%"
                    className={cn(isPurchaseBillForm ? purchaseTypography.priceInput : "h-11")}
                  />
                </div>
                )}

                {showMrp && (
                  <div className="space-y-2">
                    <Label htmlFor="default_mrp">MRP <span className="text-destructive">*</span></Label>
                    <CalculatorInput
                      id="default_mrp"
                      value={formData.default_mrp ?? ""}
                      onChange={(val) => {
                        const mrp = val || undefined;
                        const disc = parseFloat(pricingDiscPercent);
                        const salePrice =
                          mrp != null && mrp > 0
                            ? calcSaleFromMrp(mrp, !isNaN(disc) ? disc : 0)
                            : formData.default_sale_price;
                        const updates: Partial<typeof formData> = { default_mrp: mrp };
                        if (mrp != null && mrp > 0) {
                          updates.default_sale_price = salePrice;
                          updates.sale_gst_percent = resolveGarmentGstForLine(
                            salePrice ?? 0,
                            formData.purchase_gst_percent,
                            formData.sale_gst_percent,
                            garmentGstSettings,
                          );
                          const purPrice = formData.default_pur_price;
                          if (purPrice && purPrice > 0) {
                            setMarkupPercent((((mrp - purPrice) / purPrice) * 100).toFixed(2));
                          }
                        }
                        setFormData((prev) => ({ ...prev, ...updates }));
                      }}
                      onKeyDown={handleEnterAsTab}
                      placeholder="MRP"
                    />
                  </div>
                )}

                {showMrp && (
                  <div className="space-y-2">
                    <Label htmlFor="pricing_sale_disc" className="text-xs text-muted-foreground">
                      Sale Disc %
                    </Label>
                    <Input
                      id="pricing_sale_disc"
                      type="number"
                      step="0.01"
                      placeholder="0"
                      value={pricingDiscPercent}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPricingDiscPercent(val);
                        const disc = parseFloat(val);
                        const mrp = formData.default_mrp;
                        if (mrp != null && mrp > 0) {
                          const salePrice = calcSaleFromMrp(mrp, !isNaN(disc) ? disc : 0);
                          setFormData((prev) => ({
                            ...prev,
                            default_sale_price: salePrice,
                            sale_gst_percent: resolveGarmentGstForLine(
                              salePrice,
                              formData.purchase_gst_percent,
                              formData.sale_gst_percent,
                              garmentGstSettings,
                            ),
                          }));
                        }
                      }}
                      onKeyDown={handleEnterAsTab}
                      className="h-9 text-sm"
                    />
                    <p className="text-[10px] text-muted-foreground leading-snug">
                      Sets Sale Price from MRP on this form only — not a live POS discount.
                    </p>
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="default_sale_price" className={purchaseTypography.priceFieldLabel}>
                    Sale Price <span className="text-destructive">*</span>
                  </Label>
                  <CalculatorInput
                    id="default_sale_price"
                    className={purchaseTypography.priceInput}
                    value={formData.default_sale_price ?? ""}
                    onChange={(val) => {
                      const salePrice = val || undefined;
                      const newGst = resolveGarmentGstForLine(
                        salePrice ?? 0,
                        formData.purchase_gst_percent,
                        formData.sale_gst_percent,
                        garmentGstSettings,
                      );
                      setFormData((prev) => ({ ...prev, default_sale_price: salePrice, sale_gst_percent: newGst }));
                      // When MRP chain is on, Markup tracks MRP↔Pur (not Sale). Do not reverse-fill MRP;
                      // show the Sale Disc % this sale price gives off MRP (1500 → 1300 = 13.33%).
                      if (showMrp) {
                        setPricingDiscPercent(saleDiscPercentFromMrp(formData.default_mrp, salePrice));
                        return;
                      }
                      const purPrice = formData.default_pur_price;
                      if (salePrice && salePrice > 0 && purPrice && purPrice > 0) {
                        setMarkupPercent((((salePrice - purPrice) / purPrice) * 100).toFixed(2));
                      } else {
                        setMarkupPercent("");
                      }
                    }}
                    onKeyDown={handleEnterAsTab}
                    placeholder="0"
                  />
                </div>

                {formData.product_type !== "service" && !masterOnly && markdownFieldEnabled && (() => {
                  const brandMarkdown = brandMarkdownMap(brandMarkdownRows).get(normalizeBrandKey(formData.brand));
                  const own = parseProductMarkdownInput(markdownInput);
                  const effective = own ?? brandMarkdown ?? 0;
                  const sale = Number(formData.default_sale_price) || 0;
                  return (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="markdown_percent" className={purchaseTypography.priceFieldLabel}>
                          Markdown %
                        </Label>
                        <button
                          type="button"
                          className="text-[11px] font-medium text-primary hover:underline"
                          onClick={() => setShowBrandMarkdown(true)}
                          data-testid="open-brand-markdown"
                        >
                          Brand list
                        </button>
                      </div>
                      <Input
                        id="markdown_percent"
                        data-testid="product-markdown-input"
                        type="number"
                        min="0"
                        max="99.99"
                        step="0.01"
                        value={markdownInput}
                        onChange={(e) => setMarkdownInput(e.target.value)}
                        onKeyDown={handleEnterAsTab}
                        placeholder={brandMarkdown != null ? `Brand ${brandMarkdown}%` : "0"}
                        className={cn(isPurchaseBillForm ? purchaseTypography.priceInput : "h-11")}
                      />
                      <p className="text-[10px] leading-snug text-muted-foreground" data-testid="product-markdown-hint">
                        {effective > 0 && sale > 0
                          ? `Sale Bill: ${sale} − ${effective}% = ${Math.round(sale * (1 - effective / 100) * 100) / 100}${own === null ? " (brand)" : ""}`
                          : "Taken off the sale price on the Sale Bill. Empty = brand's markdown."}
                      </p>
                    </div>
                  );
                })()}

                {showDiscountFields && (
                  <div className="space-y-2">
                    <Label className="text-xs text-muted-foreground">Pur Disc %</Label>
                    <Input
                      type="number"
                      placeholder="0"
                      value={formData.default_pur_discount ?? ""}
                      onChange={(e) => {
                        const default_pur_discount = e.target.value ? Number(e.target.value) : undefined;
                        setFormData((prev) => ({ ...prev, default_pur_discount }));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          focusNextFieldInProductForm(e.currentTarget);
                        }
                      }}
                      className="h-9 text-sm"
                    />
                  </div>
                )}

                {showDiscountFields && (
                  <div className="space-y-2">
                    <Label className="text-xs text-muted-foreground">
                      {showMrp ? "POS Sale Disc %" : "Sale Disc %"}
                    </Label>
                    <Input
                      type="number"
                      placeholder="0"
                      value={formData.default_sale_discount ?? ""}
                      onChange={(e) => {
                        const default_sale_discount = e.target.value ? Number(e.target.value) : undefined;
                        setFormData((prev) => ({ ...prev, default_sale_discount }));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          focusNextFieldInProductForm(e.currentTarget);
                        }
                      }}
                      className="h-9 text-sm"
                    />
                  </div>
                )}
              </div>

              {/* Colors Section — stacked unless purchase bill (one row with size group).
                  Roll-wise MTR in purchase bill also uses the stacked layout so users can
                  enter comma-separated roll lengths per color. */}
              {isFieldEnabled("color") && formData.product_type !== 'service' && (
                !isPurchaseBillForm || (rollWiseMtrEnabled && formData.uom === 'MTR')
              ) && (
                <div className="space-y-2">
                  <Label>{getFieldLabel("color", "Colors")} (comma-separated)</Label>
                  <div className="flex gap-2">
                    <ColorSuggestInput
                      value={colorInput}
                      onChange={setColorInput}
                      options={existingColors}
                      selected={formData.colors}
                      onAdd={handleAddColor}
                      onRemoveLast={() => handleRemoveColor(formData.colors[formData.colors.length - 1])}
                      onEnterEmpty={(e) => focusNextFieldInProductForm(e.currentTarget)}
                      placeholder={formData.colors.length > 0 ? "Add more colors..." : "e.g., Black, White, Red"}
                      className="flex-1"
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => handleAddColor()}
                      className={isPurchaseBillForm ? "h-10 text-[15px] px-4" : undefined}
                    >
                      Add
                    </Button>
                  </div>
                  {existingColors.length === 0 && previousValuesError && (
                    <p className="text-xs text-destructive">
                      {previousValuesError} ·{" "}
                      <button
                        type="button"
                        className="underline font-medium"
                        onClick={() => void fetchPreviousValues(true)}
                      >
                        Retry
                      </button>
                    </p>
                  )}
                  {formData.colors.length > 0 && (
                    <div className="space-y-2 mt-2">
                      {formData.colors.map((color, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/10 text-primary text-xs font-medium border border-primary/20 shrink-0">
                            {color}
                            <button
                              type="button"
                              onClick={() => handleRemoveColor(color)}
                              className="hover:text-destructive hover:bg-destructive/10 rounded-full p-0.5 transition-colors"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                          {rollWiseMtrEnabled && formData.uom === 'MTR' && (
                            <Input
                              value={colorRollLengths[color] || ""}
                              onChange={(e) => setColorRollLengths(prev => ({ ...prev, [color]: e.target.value }))}
                              placeholder="Roll lengths e.g. 75,80,85,90"
                              className="h-8 text-xs flex-1"
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Mobile ERP: color + quantity + IMEI scan */}
              {mobileERPMode?.locked_size_qty && hideOpeningQty && (
                <div className="space-y-3">
                  {isFieldEnabled("color") && formData.product_type !== "service" && (
                    <div className="space-y-1.5 min-w-0">
                      <Label className={purchaseTypography.fieldLabel}>
                        {getFieldLabel("color", "Colors")} (comma-separated)
                      </Label>
                      <div className="flex gap-1.5 items-center">
                        <ColorSuggestInput
                          value={colorInput}
                          onChange={setColorInput}
                          options={existingColors}
                          selected={formData.colors}
                          onAdd={handleAddColor}
                          onRemoveLast={() => handleRemoveColor(formData.colors[formData.colors.length - 1])}
                          onEnterEmpty={(e) => focusNextFieldInProductForm(e.currentTarget)}
                          placeholder={formData.colors.length > 0 ? "Add more…" : "e.g., Black, White, Red"}
                          className="h-10 text-[16px] font-semibold flex-1 min-w-0"
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => handleAddColor()}
                          className="h-10 text-[15px] px-3.5 shrink-0"
                        >
                          Add
                        </Button>
                      </div>
                      {existingColors.length === 0 && previousValuesError && (
                        <p className="text-xs text-destructive">
                          {previousValuesError} ·{" "}
                          <button
                            type="button"
                            className="underline font-medium"
                            onClick={() => void fetchPreviousValues(true)}
                          >
                            Retry
                          </button>
                        </p>
                      )}
                      <div className="purchase-color-chips min-h-[1.75rem] flex flex-wrap gap-1 pt-0.5">
                        {formData.colors.map((color, i) => (
                          <span
                            key={i}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-primary/10 text-primary text-[13px] font-semibold border border-primary/20"
                          >
                            {color}
                            <button
                              type="button"
                              onClick={() => handleRemoveColor(color)}
                              className="hover:text-destructive"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                  <Label className="font-semibold">Quantity</Label>
                  <div className="flex flex-wrap items-center gap-3">
                    <Input
                      type="number"
                      min={1}
                      value={mobileERPQty}
                      onChange={(e) => {
                        const val = Math.max(1, parseInt(e.target.value) || 1);
                        setMobileERPQty(val);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          if (formData.requires_imei === false) {
                            document.getElementById("mobile-erp-shared-barcode")?.focus();
                            return;
                          }
                          if (mobileERPQty >= 1) {
                            openImeiScanDialog();
                          }
                        }
                      }}
                      className="w-24 h-9 text-center font-bold text-lg"
                      placeholder="1"
                    />
                    {formData.requires_imei !== false && mobileERPQty >= 1 && (
                      <Button
                        type="button"
                        variant="default"
                        size="sm"
                        className="gap-1.5 bg-purple-600 hover:bg-purple-700 text-white"
                        onClick={openImeiScanDialog}
                      >
                        <Smartphone className="h-3.5 w-3.5" />
                        Scan {mobileERPQty === 1 ? "IMEI" : `${mobileERPQty} IMEIs`}
                      </Button>
                    )}
                    <span className="text-xs text-muted-foreground">
                      {mobileLocalItem
                        ? "Normal product — barcode is generated automatically on save"
                        : formData.requires_imei === false
                        ? mobileERPQty === 1
                          ? "1 unit — scan shared barcode (EAN) below"
                          : `${mobileERPQty} unit rows — scan one shared barcode (EAN) for all`
                        : mobileERPQty === 1
                          ? "Single unit — scan IMEI above or enter below"
                          : `${mobileERPQty} units — click to scan IMEIs`}
                    </span>
                  </div>
                  {formData.requires_imei === false && variants.length > 0 && (
                    <div className="space-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50/40 p-3">
                      <Label htmlFor="mobile-erp-shared-barcode" className="text-sm font-semibold text-emerald-900">
                        {mobileLocalItem ? "Barcode (optional — leave blank to auto-generate)" : "Barcode (EAN / shared)"}
                      </Label>
                      <Input
                        id="mobile-erp-shared-barcode"
                        value={variants[0]?.barcode || ""}
                        onChange={(e) => {
                          const cleaned = e.target.value.replace(/[^a-zA-Z0-9\-_.\/]/g, "").toUpperCase();
                          // Same universal barcode on every unit row — user origin
                          setVariants((prev) =>
                            prev.map((v) => ({
                              ...variantWithExternalBarcode(v, cleaned),
                              purchase_qty: 1,
                            })),
                          );
                        }}
                        placeholder={mobileLocalItem ? "Leave blank — generated on save" : "Scan or type shared barcode..."}
                        className="font-mono tracking-wider h-10 text-[15px]"
                        autoComplete="off"
                      />
                      {barcodeConflict &&
                        !onUseExistingProductSizes &&
                        barcodeConflict.barcode === (variants[0]?.barcode || "").trim() && (
                        <div className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs text-amber-950 space-y-1.5">
                          <p>
                            Barcode <span className="font-mono font-semibold">{barcodeConflict.barcode}</span> already
                            exists on <span className="font-semibold">{barcodeConflict.productName}</span> at the same MRP.
                            Use a different sale/MRP price to create a new SKU, or open the existing product.
                          </p>
                          {onUseExistingProduct && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs border-amber-400 bg-white"
                              onClick={() =>
                                onUseExistingProduct(buildUseExistingProductPayload(barcodeConflict.barcode))
                              }
                            >
                              Use existing product
                            </Button>
                          )}
                        </div>
                      )}
                      <p className="text-[11px] text-muted-foreground">
                        {Math.max(1, mobileERPQty)} rows shown · saves as one SKU with qty{" "}
                        {Math.max(1, mobileERPQty)}.
                      </p>
                    </div>
                  )}
                  {formData.requires_imei !== false && mobileERPQty === 1 && variants.length > 0 && (
                    <div className="space-y-1.5 rounded-lg border border-purple-200 bg-purple-50/40 p-3">
                      <Label htmlFor="mobile-erp-imei" className="text-sm font-semibold text-purple-900">
                        IMEI Number
                      </Label>
                      <Input
                        id="mobile-erp-imei"
                        value={variants[0]?.barcode || ""}
                        onChange={(e) => {
                          const cleaned = e.target.value.replace(/[^a-zA-Z0-9\-_.\/]/g, "").toUpperCase();
                          handleVariantChange(0, "barcode", cleaned);
                        }}
                        placeholder="Scan or type IMEI..."
                        className="font-mono tracking-wider h-10 text-[15px]"
                        autoComplete="off"
                      />
                    </div>
                  )}
                  </div>
                </div>
              )}

              {formData.product_type !== 'service' && !mobileERPMode?.locked_size_qty && !(rollWiseMtrEnabled && formData.uom === 'MTR') && (
                <>
                  {/* Size Group must NOT depend on Color — orgs that disable Color (jewellery/cosmetics)
                      were losing the Size Group select and qty grid entirely. */}
                  {isPurchaseBillForm && !mobileERPMode?.locked_size_qty && (
                    <div
                      className={cn(
                        "purchase-color-size-row grid gap-3 items-start",
                        isFieldEnabled("color") ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1 md:max-w-md",
                      )}
                    >
                      {isFieldEnabled("color") && (
                      <div className="space-y-1.5 min-w-0">
                        <Label className={purchaseTypography.fieldLabel}>{getFieldLabel("color", "Colors")} (comma-separated)</Label>
                        <div className="flex gap-1.5 items-center">
                          <ColorSuggestInput
                            value={colorInput}
                            onChange={setColorInput}
                            options={existingColors}
                            selected={formData.colors}
                            onAdd={handleAddColor}
                            onRemoveLast={() => handleRemoveColor(formData.colors[formData.colors.length - 1])}
                            onEnterEmpty={(e) => focusNextFieldInProductForm(e.currentTarget)}
                            placeholder={formData.colors.length > 0 ? "Add more…" : "e.g., Black, White, Red"}
                            className="h-10 text-[16px] font-semibold flex-1 min-w-0"
                          />
                          <Button type="button" variant="secondary" onClick={() => handleAddColor()} className="h-10 text-[15px] px-3.5 shrink-0">
                            Add
                          </Button>
                        </div>
                        {existingColors.length === 0 && previousValuesError && (
                          <p className="text-xs text-destructive">
                            {previousValuesError} ·{" "}
                            <button
                              type="button"
                              className="underline font-medium"
                              onClick={() => void fetchPreviousValues(true)}
                            >
                              Retry
                            </button>
                          </p>
                        )}
                        <div className="purchase-color-chips min-h-[1.75rem] flex flex-wrap gap-1 pt-0.5">
                          {formData.colors.map((color, i) => (
                            <span key={i} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-primary/10 text-primary text-[13px] font-semibold border border-primary/20">
                              {color}
                              <button type="button" onClick={() => handleRemoveColor(color)} className="hover:text-destructive">
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </span>
                          ))}
                        </div>
                      </div>
                      )}
                      <div className="space-y-1.5 min-w-0 self-start">
                        <Label className={purchaseTypography.fieldLabel}>Size Group</Label>
                        <div className="flex gap-1.5 items-center">
                          <Select
                            value={formData.size_group_id && formData.size_group_id !== NO_SIZE_GROUP ? "" : formData.size_group_id}
                            onValueChange={handlePurchaseSizeGroupPick}
                          >
                            <SelectTrigger id="size_group_id" className="flex-1 h-10 text-[16px] font-semibold" onKeyDown={handleSelectEnterAsTab}>
                              <SelectValue
                                placeholder={
                                  formData.size_group_id && formData.size_group_id !== NO_SIZE_GROUP
                                    ? "Add more size group…"
                                    : "Select size group"
                                }
                              />
                            </SelectTrigger>
                            <SelectContent className={purchaseTypography.selectContent}>
                              {!(formData.size_group_id && formData.size_group_id !== NO_SIZE_GROUP) && (
                                <SelectItem value={NO_SIZE_GROUP}>None (no sizes)</SelectItem>
                              )}
                              {(() => {
                                const picked = new Set([formData.size_group_id, ...activeExtraSizeGroups().map((g) => g.id)]);
                                return sizeGroups
                                  .filter((group) => !picked.has(group.id))
                                  .map((group) => (
                                    <SelectItem key={group.id} value={group.id}>
                                      {group.group_name} ({group.sizes.join(", ")})
                                    </SelectItem>
                                  ));
                              })()}
                            </SelectContent>
                          </Select>
                          <Button type="button" variant="outline" onClick={() => setShowCreateSizeGroup(true)} className="h-10 text-[15px] px-2.5 shrink-0">
                            <Plus className="h-4 w-4" />
                          </Button>
                        </div>
                        {!loadingSizeGroups && sizeGroupsError && (
                          <p className="text-xs text-destructive">
                            Couldn't load size groups ({sizeGroupsError}) ·{" "}
                            <button
                              type="button"
                              className="underline font-medium"
                              onClick={retrySizeGroupSetup}
                            >
                              Retry
                            </button>
                          </p>
                        )}
                        <div className="purchase-size-group-chips min-h-[1.75rem] flex flex-wrap gap-1 pt-0.5">
                          {(() => {
                            const primary = formData.size_group_id ? resolveSizeGroup(formData.size_group_id) : undefined;
                            if (!primary) return null;
                            return [primary, ...activeExtraSizeGroups()].map((group) => (
                              <span
                                key={group.id}
                                title={group.sizes.join(", ")}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-primary/10 text-primary text-[13px] font-semibold border border-primary/20"
                              >
                                {group.id === NO_SIZE_GROUP ? "None (no sizes)" : `${group.group_name} (${group.sizes.join(", ")})`}
                                <button
                                  type="button"
                                  onClick={() => handlePurchaseSizeGroupRemove(group.id)}
                                  className="hover:text-destructive"
                                  aria-label={`Remove size group ${group.group_name}`}
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </span>
                            ));
                          })()}
                        </div>
                      </div>
                    </div>
                  )}

                <div className={cn(!isPurchaseBillForm && "space-y-2")}>
                  {!isPurchaseBillForm && (
                  <>
                  <Label>Size Group</Label>
                  <div className="flex gap-2">
                    <Select
                      value={formData.size_group_id}
                      onValueChange={(value) => {
                        setFormData((prev) => ({ ...prev, size_group_id: value }));
                        const group = resolveSizeGroup(value);
                        setSelectedSizes(group ? [...group.sizes] : []);
                        // Clear variants so useEffect regenerates them for new group
                        if (hideOpeningQty) {
                          setVariants([]);
                          setShowVariants(false);
                        }
                      }}
                    >
                      <SelectTrigger className="flex-1" onKeyDown={handleSelectEnterAsTab}>
                        <SelectValue placeholder="Select size group" />
                      </SelectTrigger>
                      <SelectContent className={purchaseTypography.selectContent}>
                        <SelectItem value={NO_SIZE_GROUP}>None (no sizes)</SelectItem>
                        {sizeGroups.map((group) => (
                          <SelectItem key={group.id} value={group.id}>
                            {group.group_name} ({group.sizes.join(", ")})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setShowCreateSizeGroup(true)}
                      className={isPurchaseBillForm ? "h-10 text-[15px] px-3" : undefined}
                    >
                      <Plus className="h-4 w-4 mr-1" /> New
                    </Button>
                  </div>
                  {!loadingSizeGroups && sizeGroupsError && (
                    <p className="text-xs text-destructive">
                      Couldn't load size groups ({sizeGroupsError}) ·{" "}
                      <button
                        type="button"
                        className="underline font-medium"
                        onClick={retrySizeGroupSetup}
                      >
                        Retry
                      </button>
                    </p>
                  )}
                  </>
                  )}

                  {/* Size Selection Checkboxes / Qty Grid */}
                  {formData.size_group_id && (() => {
                    const group = resolveSizeGroup(formData.size_group_id);
                    if (!group || group.sizes.length === 0) return null;
                    const allSelected = selectedSizes.length === group.sizes.length;

                    // Purchase context: show qty inputs per size (or color×size matrix)
                    if (hideOpeningQty) {
                      const allSizes = [...group.sizes, ...customSizes];
                      const enabledSizes = allSizes.filter(s => !disabledSizes.has(s));
                      const totalQty = variants.reduce((sum, v) => sum + (v.purchase_qty || 0), 0);
                      const activeSizeCount = variants.filter(v => (v.purchase_qty || 0) > 0).length;
                      const colorsToUse = formData.colors.length > 0 ? formData.colors : [""];
                      const isMultiColor = colorsToUse.length > 1;

                      // Helper to find next enabled size for keyboard nav
                      const getNextEnabledSize = (currentIdx: number) => {
                        for (let i = currentIdx + 1; i < allSizes.length; i++) {
                          if (!disabledSizes.has(allSizes[i])) return allSizes[i];
                        }
                        return null;
                      };

                      return (
                        <div className={cn(isPurchaseBillForm ? "space-y-1 mt-1" : "space-y-2 mt-2")}>
                          <div className="flex items-center justify-between">
                            <span className={cn("font-semibold text-foreground", isPurchaseBillForm ? "pe-section-label text-[14px]" : "text-sm")}>
                              Size-wise Quantity
                            </span>
                            <span className={cn("text-muted-foreground", isPurchaseBillForm ? "text-[13px]" : "text-sm")}>
                              Total: {totalQty} pcs · {activeSizeCount} sizes
                            </span>
                          </div>

                          {isMultiColor ? (
                            /* ── Color × Size Matrix (qty + sale price per cell) ── */
                            <div className={cn(
                              "pe-size-matrix-wrap overflow-x-auto overflow-y-auto bg-muted/30 rounded-lg border border-dashed border-muted-foreground/20",
                              isPurchaseBillForm ? "p-1.5 max-h-[min(42vh,400px)]" : "p-3",
                            )}>
                              <table className="pe-size-matrix w-full border-collapse table-fixed">
                                <thead>
                                  <tr>
                                    <th className={cn("font-bold text-foreground px-2 py-2 text-left sticky left-0 bg-muted/30 z-10 w-[88px]", isPurchaseBillForm ? "text-sm" : "text-xs")}>Color</th>
                                    {allSizes.map(size => (
                                      <th
                                        key={size}
                                        className={cn(
                                          "px-1 py-2 text-center align-bottom",
                                          isPurchaseBillForm ? "min-w-[5.5rem] w-[5.5rem]" : "min-w-[4.5rem] w-[4.5rem]"
                                        )}
                                      >
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setDisabledSizes(prev => {
                                              const next = new Set(prev);
                                              if (next.has(size)) next.delete(size); else next.add(size);
                                              return next;
                                            });
                                          }}
                                          className={cn(
                                            "inline-flex items-center justify-center gap-0.5 font-bold rounded transition-colors",
                                            isPurchaseBillForm ? "text-sm px-2 py-1" : "text-xs px-1.5 py-0.5",
                                            disabledSizes.has(size)
                                              ? "text-muted-foreground/40 line-through bg-muted/50"
                                              : "text-muted-foreground hover:text-primary"
                                          )}
                                        >
                                          {disabledSizes.has(size) ? '✕' : '✓'} {size === 'Free' ? 'Qty' : size}
                                        </button>
                                      </th>
                                    ))}
                                    <th className={cn("font-bold text-primary px-2 py-2 text-center align-bottom w-[52px]", isPurchaseBillForm ? "text-sm" : "text-xs")}>Total</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {colorsToUse.map((color, cIdx) => {
                                    const colorTotal = variants
                                      .filter(v => v.color === color && !disabledSizes.has(v.size))
                                      .reduce((sum, v) => sum + (v.purchase_qty || 0), 0);
                                    const rowBg = cIdx % 2 === 1 ? 'hsl(var(--muted) / 0.4)' : 'hsl(var(--muted) / 0.3)';
                                    return (
                                      <tr key={color} className={cIdx % 2 === 1 ? "bg-muted/40" : ""}>
                                        <td
                                          className={cn("font-bold text-foreground px-2 py-2 sticky left-0 z-10 align-middle", isPurchaseBillForm ? "text-sm" : "text-xs")}
                                          style={{ backgroundColor: rowBg }}
                                        >
                                          {color}
                                        </td>
                                        {allSizes.map((size) => {
                                          const sIdx = allSizes.indexOf(size);
                                          const isDisabled = disabledSizes.has(size);
                                          const variant = variants.find(v => v.size === size && v.color === color);
                                          const qty = variant?.purchase_qty || 0;
                                          const salePrice = variant?.sale_price;
                                          const cellQtyClass = cn(
                                            "text-center p-0.5 no-uppercase w-full",
                                            isPurchaseBillForm ? purchaseTypography.qtyInput : "h-7 text-sm font-semibold"
                                          );
                                          const cellSaleClass = cn(
                                            "text-center p-0.5 no-uppercase w-full",
                                            isPurchaseBillForm ? purchaseTypography.priceInput : "h-7 text-sm font-semibold"
                                          );
                                          return (
                                            <td key={size} className="px-1 py-1.5 align-top text-center">
                                              {isDisabled ? (
                                                <span className="inline-flex h-16 items-center justify-center text-muted-foreground/30 text-sm">—</span>
                                              ) : (
                                                <div className={cn("flex flex-col items-center gap-1 mx-auto", isPurchaseBillForm ? "w-[5.25rem]" : "w-[4.25rem]")}>
                                                  <Input
                                                    type="number"
                                                    min="0"
                                                    step={isDecimalUOM(formData.uom) ? "0.001" : "1"}
                                                    value={qty === 0 ? '' : qty}
                                                    placeholder="0"
                                                    onChange={(e) => {
                                                      const val = isDecimalUOM(formData.uom)
                                                        ? (parseFloat(e.target.value) || 0)
                                                        : (parseInt(e.target.value) || 0);
                                                      setVariants(prev => {
                                                        const exists = prev.some(v => v.size === size && v.color === color);
                                                        if (exists) {
                                                          return prev.map(v =>
                                                            v.size === size && v.color === color
                                                              ? { ...v, purchase_qty: val }
                                                              : v
                                                          );
                                                        }
                                                        return [...prev, {
                                                          color,
                                                          size,
                                                          pur_price: formData.default_pur_price ?? 0,
                                                          sale_price: formData.default_sale_price ?? 0,
                                                          mrp: formData.default_mrp ?? null,
                                                          barcode: "",
                                                          active: true,
                                                          opening_qty: 0,
                                                          purchase_qty: val,
                                                        }];
                                                      });
                                                    }}
                                                    onFocus={(e) => e.target.select()}
                                                    onKeyDown={(e) => {
                                                      if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
                                                        e.preventDefault();
                                                        const nextSize = getNextEnabledSize(sIdx);
                                                        if (nextSize) {
                                                          document.getElementById(`size-qty-${color}-${nextSize}`)?.focus();
                                                        } else {
                                                          const nextColor = colorsToUse[cIdx + 1];
                                                          if (nextColor) {
                                                            const firstEnabled = allSizes.find(s => !disabledSizes.has(s));
                                                            if (firstEnabled) {
                                                              document.getElementById(`size-qty-${nextColor}-${firstEnabled}`)?.focus();
                                                            }
                                                          } else {
                                                            focusAfterLastSizeQty();
                                                          }
                                                        }
                                                      }
                                                    }}
                                                    id={`size-qty-${color}-${size}`}
                                                    className={cn(
                                                      cellQtyClass,
                                                      qty > 0 && "border-emerald-400 text-emerald-800"
                                                    )}
                                                  />
                                                  <span className={cn("text-muted-foreground font-bold tracking-wide uppercase leading-none", isPurchaseBillForm ? "text-[11px]" : "text-[9px]")}>
                                                    Sale ₹
                                                  </span>
                                                  <Input
                                                    type="number"
                                                    min="0"
                                                    step="1"
                                                    tabIndex={-1}
                                                    value={(salePrice !== undefined && salePrice !== null && salePrice > 0) ? salePrice : ''}
                                                    placeholder={formData.default_sale_price ? String(formData.default_sale_price) : "0"}
                                                    onChange={(e) => {
                                                      const val = parseFloat(e.target.value) || 0;
                                                      setVariants(prev => {
                                                        const exists = prev.some(v => v.size === size && v.color === color);
                                                        if (exists) {
                                                          return prev.map(v =>
                                                            v.size === size && v.color === color
                                                              ? { ...v, sale_price: val }
                                                              : v
                                                          );
                                                        }
                                                        return [...prev, {
                                                          color,
                                                          size,
                                                          pur_price: formData.default_pur_price ?? 0,
                                                          sale_price: val,
                                                          mrp: formData.default_mrp ?? null,
                                                          barcode: "",
                                                          active: true,
                                                          opening_qty: 0,
                                                          purchase_qty: 0,
                                                        }];
                                                      });
                                                    }}
                                                    onFocus={(e) => e.target.select()}
                                                    id={`size-sale-${color}-${size}`}
                                                    className={cn(
                                                      cellSaleClass,
                                                      salePrice && salePrice > 0 && "border-blue-300 text-blue-800"
                                                    )}
                                                  />
                                                </div>
                                              )}
                                            </td>
                                          );
                                        })}
                                        <td className={cn("font-bold text-primary px-2 py-2 text-center align-middle", isPurchaseBillForm ? "text-sm" : "text-xs")}>
                                          {colorTotal > 0 ? colorTotal : ''}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                              {totalQty > 0 && (
                                <div className="flex flex-wrap gap-2 mt-2 pt-2 border-t border-muted-foreground/10">
                                  {colorsToUse.map(color => {
                                    const ct = variants.filter(v => v.color === color && !disabledSizes.has(v.size)).reduce((s, v) => s + (v.purchase_qty || 0), 0);
                                    if (ct === 0) return null;
                                    return (
                                      <span key={color} className={cn("font-medium text-muted-foreground", isPurchaseBillForm ? "text-sm" : "text-xs")}>
                                        {color}: <span className="font-bold text-foreground">{ct}</span>
                                      </span>
                                    );
                                  })}
                                  <span className={cn("font-bold text-primary ml-auto", isPurchaseBillForm ? "text-sm" : "text-xs")}>
                                    Grand Total: {totalQty}
                                  </span>
                                </div>
                              )}
                            </div>
                          ) : (
                            /* ── Single color / no color: single-row grid with toggle ── */
                            <div className={cn(
                              "pe-size-strip grid bg-muted/30 rounded-lg border border-dashed border-muted-foreground/20",
                              isPurchaseBillForm
                                ? "grid-cols-4 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 gap-1.5 p-2 max-h-[min(42vh,400px)] overflow-y-auto"
                                : "grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-3 p-4"
                            )}>
                              {allSizes.map((size) => {
                                const sIdx = allSizes.indexOf(size);
                                const isDisabled = disabledSizes.has(size);
                                const isCustom = customSizes.includes(size);
                                const variant = variants.find(v => v.size === size && v.color === (formData.colors[0] || ""));
                                const qty = variant?.purchase_qty || 0;
                                return (
                                  <div
                                    key={size}
                                    className={cn(
                                      "pe-size-card flex flex-col items-center gap-1 rounded-lg border-[1.5px] transition-colors relative",
                                      isPurchaseBillForm ? "p-1.5 min-w-[4rem]" : "gap-1.5 p-3 min-w-[5.25rem]",
                                      isDisabled
                                        ? "bg-muted/50 border-border/50 opacity-50"
                                        : qty > 0
                                          ? "bg-emerald-50 border-emerald-300 dark:bg-emerald-950/30 dark:border-emerald-700"
                                          : "bg-card border-border hover:border-violet-300"
                                    )}
                                  >
                                    {/* Toggle button on size label */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setDisabledSizes(prev => {
                                          const next = new Set(prev);
                                          if (next.has(size)) next.delete(size); else next.add(size);
                                          return next;
                                        });
                                      }}
                                      className={cn(
                                        isPurchaseBillForm ? "text-base font-bold flex items-center gap-1 cursor-pointer transition-colors tracking-wide" : "text-sm font-bold flex items-center gap-1 cursor-pointer transition-colors tracking-wide",
                                        isDisabled
                                          ? "text-muted-foreground/40 line-through"
                                          : qty > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"
                                      )}
                                    >
                                      {isDisabled ? (
                                        <X className={cn("text-muted-foreground/40", isPurchaseBillForm ? "h-4 w-4" : "h-3.5 w-3.5")} />
                                      ) : (
                                        <Check className={cn("text-emerald-600", isPurchaseBillForm ? "h-4 w-4" : "h-3.5 w-3.5")} />
                                      )}
                                      {size === 'Free' ? 'Qty' : size}
                                    </button>
                                    {/* Remove custom size */}
                                    {isCustom && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setCustomSizes(prev => prev.filter(s => s !== size));
                                          setVariants(prev => prev.filter(v => v.size !== size));
                                          setDisabledSizes(prev => { const n = new Set(prev); n.delete(size); return n; });
                                        }}
                                        className="absolute -top-1 -right-1 bg-destructive text-destructive-foreground rounded-full p-0.5 hover:bg-destructive/80 shadow-sm"
                                      >
                                        <X className="h-2.5 w-2.5" />
                                      </button>
                                    )}
                                    {!isDisabled ? (
                                      <Input
                                        type="number"
                                        min="0"
                                        step={isDecimalUOM(formData.uom) ? "0.001" : "1"}
                                        value={qty === 0 ? '' : qty}
                                        placeholder="0"
                                        onChange={(e) => {
                                          const val = isDecimalUOM(formData.uom)
                                            ? (parseFloat(e.target.value) || 0)
                                            : (parseInt(e.target.value) || 0);
                                          setVariants(prev => {
                                            const exists = prev.some(v => v.size === size && v.color === (formData.colors[0] || ""));
                                            if (exists) {
                                              return prev.map(v =>
                                                v.size === size && v.color === (formData.colors[0] || "")
                                                  ? { ...v, purchase_qty: val }
                                                  : v
                                              );
                                            }
                                            // Add variant for custom size
                                            return [...prev, {
                                              color: formData.colors[0] || "",
                                              size,
                                              pur_price: formData.default_pur_price ?? 0,
                                              sale_price: formData.default_sale_price ?? 0,
                                              mrp: formData.default_mrp ?? null,
                                              barcode: "",
                                              active: true,
                                              opening_qty: 0,
                                              purchase_qty: val,
                                            }];
                                          });
                                        }}
                                        onFocus={(e) => e.target.select()}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
                                            e.preventDefault();
                                            const nextSize = getNextEnabledSize(sIdx);
                                            if (nextSize) {
                                              document.getElementById(`size-qty-${nextSize}`)?.focus();
                                            } else {
                                              focusAfterLastSizeQty();
                                            }
                                          }
                                        }}
                                        id={`size-qty-${size}`}
                                        className={cn(
                                          "text-center p-1 no-uppercase w-full",
                                          isPurchaseBillForm ? purchaseTypography.qtyInput : "h-9 w-16 text-base font-bold",
                                          qty > 0 && "border-emerald-400 text-emerald-800"
                                        )}
                                      />
                                    ) : (
                                      <span className={cn("flex items-center justify-center text-muted-foreground/30 w-full", isPurchaseBillForm ? "h-8 text-[17px] font-bold" : "h-9 w-16 text-sm")}>—</span>
                                    )}
                                    {!isDisabled && (
                                      <div className="flex flex-col items-center w-full gap-1">
                                        <span className={cn("text-muted-foreground font-bold tracking-wide uppercase leading-none", isPurchaseBillForm ? "text-[11px]" : "text-[9px]")}>Sale ₹</span>
                                        <Input
                                          type="number"
                                          min="0"
                                          step="1"
                                          tabIndex={-1}
                                          value={(() => {
                                            const v = variants.find(vv => vv.size === size && vv.color === (formData.colors[0] || ""));
                                            const sp = v?.sale_price;
                                            return (sp !== undefined && sp !== null && sp > 0) ? sp : '';
                                          })()}
                                          placeholder={formData.default_sale_price ? String(formData.default_sale_price) : "0"}
                                          onChange={(e) => {
                                            const val = parseFloat(e.target.value) || 0;
                                            const colorKey = formData.colors[0] || "";
                                            setVariants(prev => {
                                              const exists = prev.some(v => v.size === size && v.color === colorKey);
                                              if (exists) {
                                                return prev.map(v =>
                                                  v.size === size && v.color === colorKey
                                                    ? { ...v, sale_price: val }
                                                    : v
                                                );
                                              }
                                              return [...prev, {
                                                color: colorKey,
                                                size,
                                                pur_price: formData.default_pur_price ?? 0,
                                                sale_price: val,
                                                mrp: formData.default_mrp ?? null,
                                                barcode: "",
                                                active: true,
                                                opening_qty: 0,
                                                purchase_qty: 0,
                                              }];
                                            });
                                          }}
                                          onFocus={(e) => e.target.select()}
                                          id={`size-sale-${formData.colors[0] || "default"}-${size}`}
                                          className={cn(
                                            "text-center p-0.5 no-uppercase w-full",
                                            isPurchaseBillForm ? purchaseTypography.priceInput : "h-7 text-sm font-semibold",
                                            (() => {
                                              const v = variants.find(vv => vv.size === size && vv.color === (formData.colors[0] || ""));
                                              return v?.sale_price && v.sale_price > 0 ? "border-blue-300 text-blue-800" : "";
                                            })()
                                          )}
                                        />
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* + Add Custom Size */}
                          <div className="flex items-center gap-2 mt-1">
                            <Input
                              value={customSizeInput}
                              onChange={(e) => setCustomSizeInput(e.target.value.toUpperCase())}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && customSizeInput.trim()) {
                                  e.preventDefault();
                                  const newSize = customSizeInput.trim();
                                  if (!allSizes.includes(newSize)) {
                                    setCustomSizes(prev => [...prev, newSize]);
                                    // Add variant for this custom size
                                    const colorsForVariant = formData.colors.length > 0 ? formData.colors : [""];
                                    setVariants(prev => [
                                      ...prev,
                                      ...colorsForVariant.map(color => ({
                                        color,
                                        size: newSize,
                                        pur_price: formData.default_pur_price ?? 0,
                                        sale_price: formData.default_sale_price ?? 0,
                                        mrp: formData.default_mrp ?? null,
                                        barcode: "",
                                        active: true,
                                        opening_qty: 0,
                                        purchase_qty: 0,
                                      }))
                                    ]);
                                  }
                                  setCustomSizeInput("");
                                } else if (e.key === "Enter") {
                                  e.preventDefault();
                                  focusNextFieldInProductForm(e.currentTarget);
                                }
                              }}
                              placeholder="Custom size (e.g. 3XL)"
                              className="h-7 w-36 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (!customSizeInput.trim()) return;
                                const newSize = customSizeInput.trim().toUpperCase();
                                if (!allSizes.includes(newSize)) {
                                  setCustomSizes(prev => [...prev, newSize]);
                                  const colorsForVariant = formData.colors.length > 0 ? formData.colors : [""];
                                  setVariants(prev => [
                                    ...prev,
                                    ...colorsForVariant.map(color => ({
                                      color,
                                      size: newSize,
                                      pur_price: formData.default_pur_price ?? 0,
                                      sale_price: formData.default_sale_price ?? 0,
                                      mrp: formData.default_mrp ?? null,
                                      barcode: "",
                                      active: true,
                                      opening_qty: 0,
                                      purchase_qty: 0,
                                    }))
                                  ]);
                                }
                                setCustomSizeInput("");
                              }}
                              className="text-xs font-medium text-primary hover:underline flex items-center gap-0.5"
                            >
                              <Plus className="h-3 w-3" /> Add Size
                            </button>
                          </div>

                          {/* Active sizes preview */}
                          {activeSizeCount > 0 && (
                            <div className="flex flex-wrap gap-1.5 mt-1">
                              {variants.filter(v => (v.purchase_qty || 0) > 0 && !disabledSizes.has(v.size)).map(v => (
                                <span
                                  key={`${v.color}-${v.size}`}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 bg-primary/10 text-primary text-xs font-medium rounded-full"
                                >
                                  {v.color ? `${v.color}-` : ''}{v.size} × {v.purchase_qty}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    }

                    // Non-purchase context: show checkboxes as before
                    return (
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedSizes(allSelected ? [] : [...group.sizes])}
                          className="text-xs font-medium text-primary hover:underline px-1"
                        >
                          {allSelected ? "None" : "All"}
                        </button>
                        {group.sizes.map(size => {
                          const isChecked = selectedSizes.includes(size);
                          return (
                            <button
                              key={size}
                              type="button"
                              onClick={() => setSelectedSizes(prev =>
                                isChecked ? prev.filter(s => s !== size) : [...prev, size]
                              )}
                              className={cn(
                                "px-2 py-0.5 rounded border text-xs font-medium transition-colors",
                                isChecked
                                  ? "bg-primary text-primary-foreground border-primary"
                                  : "bg-muted text-muted-foreground border-border hover:border-primary/50"
                              )}
                            >
                              {isChecked ? "✓ " : ""}{size}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
                </>
              )}

              {/* Roll-wise MTR info banner */}
              {rollWiseMtrEnabled && formData.uom === 'MTR' && (
                 <div className="rounded-lg border border-blue-200 bg-blue-50/60 dark:bg-blue-950/20 dark:border-blue-800 p-3">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <p className="text-xs text-blue-700 dark:text-blue-300 font-medium flex-1 min-w-0">
                      📏 Roll-wise MTR mode: Enter comma-separated roll lengths (e.g. 75,80,85) next to each color above, then click "Generate Color Variants".
                    </p>
                    {isPurchaseBillForm && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleGenerateSizeVariants}
                        disabled={formData.colors.length === 0}
                        className="gap-1.5 font-semibold bg-violet-600 hover:bg-violet-700 text-white shrink-0"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Generate Color Variants
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {/* ── Variant details: prices & barcodes (scroll down after qty grid on purchase bill) ── */}
              {showVariants && variants.length > 0 && (() => {
                const visibleVariantCount = variants.filter((v) => {
                  if (disabledSizes.has(v.size)) return false;
                  if (formData.colors.length > 0 && v.color && !formData.colors.includes(v.color)) return false;
                  if (hideOpeningQty && formData.product_type !== "service" && (v.purchase_qty || 0) <= 0) return false;
                  return true;
                }).length;
                if (visibleVariantCount === 0) return null;
                return (
              <div className={cn(
                "rounded-xl border-[1.5px] border-violet-200 bg-gradient-to-br from-violet-50/60 via-purple-50/30 to-fuchsia-50/20 space-y-3",
                isPurchaseBillForm ? "p-3" : "p-4",
              )}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-500 to-purple-500 flex items-center justify-center shadow-sm shrink-0">
                      <span className="text-white text-sm">👟</span>
                    </div>
                    <div className="min-w-0">
                      <span className={cn("font-bold text-violet-800 font-outfit block", isPurchaseBillForm ? "text-sm" : "text-[13px]")}>
                        {isPurchaseBillForm
                          ? "Variant Details"
                          : rollWiseMtrEnabled && formData.uom === "MTR"
                            ? "Color Variants"
                            : "Size Variants"}
                      </span>
                      <p className="text-[10px] text-violet-500/80 font-outfit truncate">
                        {isPurchaseBillForm
                          ? "Review purchase price, sale price & barcodes before adding to bill"
                          : rollWiseMtrEnabled && formData.uom === "MTR"
                            ? "Generate color-wise roll entries"
                            : "Generate size-wise entries"}
                      </p>
                    </div>
                  </div>
                  {(!isPurchaseBillForm || (rollWiseMtrEnabled && formData.uom === 'MTR')) && (
                  <Button
                    type="button"
                    onClick={handleGenerateSizeVariants}
                    disabled={formData.product_type !== 'service' && !(rollWiseMtrEnabled && formData.uom === 'MTR') && !formData.size_group_id}
                    className="gap-1.5 font-outfit font-semibold bg-violet-600 hover:bg-violet-700 text-white shadow-sm shrink-0"
                    size="sm"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {rollWiseMtrEnabled && formData.uom === 'MTR' ? 'Generate Color Variants' : 'Generate Variants'}
                  </Button>
                  )}
                </div>

                  <div ref={variantsSectionRef} className="space-y-2 pt-1">
                    <div className="flex items-center justify-between">
                      <Label className="text-sm font-semibold text-violet-700 font-outfit flex items-center gap-2">
                        {`${visibleVariantCount} Variant${visibleVariantCount !== 1 ? "s" : ""}`}
                        {noBarcode ? (
                          <span className="text-xs font-medium px-2 py-0.5 bg-sky-100 text-sky-700 rounded" data-testid="no-barcode-badge">No barcode</span>
                        ) : isAutoBarcode ? (
                          <span className="text-xs font-medium px-2 py-0.5 bg-blue-100 text-blue-700 rounded">Auto Barcode</span>
                        ) : (
                          <span className="text-xs font-medium px-2 py-0.5 bg-orange-100 text-orange-700 rounded">Scan / Manual</span>
                        )}
                      </Label>
                      {isAutoBarcode && (
                        <Button type="button" variant="outline" size="sm" onClick={handleAutoGenerateBarcodes} className="gap-1.5 h-8 text-xs border-violet-300 text-violet-700 hover:bg-violet-100/60 font-outfit">
                          <Barcode className="h-3 w-3" /> 🔄 Regenerate Barcodes
                        </Button>
                      )}
                    </div>
                    {/* Purchase entry resolves a barcode clash on save (uses the existing product), so no label. */}
                    {barcodeConflict && !onUseExistingProductSizes && !(mobileERPMode?.locked_size_qty && formData.requires_imei === false) && (
                      <div className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs text-amber-950 space-y-1.5">
                        <p>
                          Barcode <span className="font-mono font-semibold">{barcodeConflict.barcode}</span> already
                          exists on <span className="font-semibold">{barcodeConflict.productName}</span> at the same MRP.
                          Use a different sale/MRP price to create a new SKU, or open the existing product.
                        </p>
                        {onUseExistingProduct && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs border-amber-400 bg-white"
                            onClick={() =>
                              onUseExistingProduct(buildUseExistingProductPayload(barcodeConflict.barcode))
                            }
                          >
                            Use existing product
                          </Button>
                        )}
                      </div>
                    )}
                    <div className={cn(
                      "border border-violet-200/60 rounded-lg overflow-x-auto bg-white shadow-sm overflow-y-auto",
                      isPurchaseBillForm ? "max-h-[min(36vh,320px)]" : "max-h-[360px]",
                    )}>
                      <Table>
                        <TableHeader className="sticky top-0 z-10 bg-background">
                          <TableRow className="bg-gradient-to-r from-violet-100/80 to-purple-100/60 border-b border-violet-200/60">
                            {formData.colors.length > 0 && <TableHead className="text-[13px] py-3 font-bold text-violet-700 font-outfit">Color</TableHead>}
                            <TableHead className="text-[13px] py-3 font-bold text-violet-700 font-outfit">Size</TableHead>
                            <TableHead className={cn("py-3 font-bold text-amber-700 font-outfit bg-amber-50/50", isPurchaseBillForm ? "text-[15px]" : "text-[13px]")}>
                              Pur Price{!masterOnly && <span className="text-destructive ml-0.5">*</span>}
                            </TableHead>
                            {/* MRP on: MRP → Sale Disc % → Sale Price, the same order as the form above. */}
                            {showMrp && <TableHead className="text-[13px] py-3 font-bold text-blue-700 font-outfit bg-blue-50/50">MRP<span className="text-destructive ml-0.5">*</span></TableHead>}
                            {showMrp && <TableHead className="text-[13px] py-3 font-bold text-slate-600 font-outfit">Sale Disc %</TableHead>}
                            <TableHead className={cn("py-3 font-bold text-emerald-700 font-outfit bg-emerald-50/50", isPurchaseBillForm ? "text-[15px]" : "text-[13px]")}>
                              Sale Price<span className="text-destructive ml-0.5">*</span>
                            </TableHead>
                            {noBarcode ? null : (
                              <TableHead className="text-[13px] py-3 font-bold text-violet-700 font-outfit">{mobileERPMode?.enabled && formData.requires_imei !== false ? 'IMEI Number' : 'Barcode'}<span className="text-destructive ml-0.5">*</span></TableHead>
                            )}
                            {((!hideOpeningQty && !masterOnly) || (mobileERPMode?.locked_size_qty && formData.requires_imei === false)) && (
                              <TableHead className="text-[13px] py-3 font-bold text-violet-700 font-outfit">Qty</TableHead>
                            )}
                            <TableHead className="text-[13px] py-3 font-bold text-violet-700 font-outfit text-center">Active</TableHead>
                            <TableHead className="text-[13px] py-3 w-8"></TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {variants.map((variant, index) => {
                            // Hide variants for disabled sizes, removed colors, or qty=0 in purchase context
                            if (disabledSizes.has(variant.size)) return null;
                            if (formData.colors.length > 0 && variant.color && !formData.colors.includes(variant.color)) return null;
                            if (hideOpeningQty && formData.product_type !== 'service' && (variant.purchase_qty || 0) <= 0) return null;
                            return (
                            <TableRow key={index} className="hover:bg-violet-50/30 transition-colors">
                              {formData.colors.length > 0 && (
                                <TableCell className="font-medium text-xs py-2.5">{variant.color || "-"}</TableCell>
                              )}
                              <TableCell className="py-2.5">
                                <span className={cn(
                                  "inline-flex items-center justify-center min-w-[40px] px-3 py-1 rounded-md text-sm font-bold font-outfit tracking-wide",
                                  mobileERPMode?.locked_size_qty ? "bg-purple-200 text-purple-900" : "bg-violet-100 text-violet-800"
                                )}>
                                  {variant.size}
                                </span>
                              </TableCell>
                              <TableCell className="py-2.5 bg-amber-50/20">
                                <CalculatorInput
                                  id={`variant-pur-price-${index}`}
                                  value={variant.pur_price || ""}
                                  onChange={(val) => handleVariantChange(index, "pur_price", val)}
                                  className={cn(
                                    "w-28 border-amber-200",
                                    isPurchaseBillForm ? purchaseTypography.priceInput : "h-9 text-sm",
                                    variant.pur_price > 0 && variant.sale_price > 0 && variant.pur_price > variant.sale_price && "border-destructive bg-destructive/5"
                                  )}
                                  placeholder="0"
                                />
                                {variant.pur_price > 0 && variant.sale_price > 0 && variant.pur_price > variant.sale_price && (
                                  <span className="text-[10px] text-destructive font-semibold mt-0.5 block">Pur &gt; Sale!</span>
                                )}
                              </TableCell>
                              {showMrp && (
                                <TableCell className="py-2.5 bg-blue-50/20">
                                  <CalculatorInput
                                    id={`variant-mrp-${index}`}
                                    value={variant.mrp ?? ""}
                                    onChange={(val) => handleVariantMrpChange(index, val || null)}
                                    className="w-28 h-9 text-sm border-blue-200"
                                  />
                                </TableCell>
                              )}
                              {showMrp && (
                                <TableCell className="py-2.5">
                                  <Input
                                    id={`variant-sale-disc-${index}`}
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={variantDiscText(variant)}
                                    onChange={(e) => handleVariantDiscChange(index, e.target.value)}
                                    disabled={!(Number(variant.mrp) > 0)}
                                    title={Number(variant.mrp) > 0 ? "Sale Price = MRP less this %" : "Enter MRP first"}
                                    className="w-20 h-9 text-sm"
                                    placeholder="0"
                                  />
                                </TableCell>
                              )}
                              <TableCell className="py-2.5 bg-emerald-50/20">
                                <CalculatorInput
                                  id={`variant-sale-price-${index}`}
                                  value={variant.sale_price || ""}
                                  onChange={(val) => handleVariantChange(index, "sale_price", val)}
                                  className={cn(
                                    "w-28 border-emerald-200",
                                    isPurchaseBillForm ? purchaseTypography.priceInput : "h-9 text-sm",
                                    variant.pur_price > 0 && variant.sale_price > 0 && variant.pur_price > variant.sale_price && "border-destructive bg-destructive/5"
                                  )}
                                  placeholder="0"
                                />
                              </TableCell>
                              {noBarcode ? null : (
                              <TableCell className="py-2.5">
                                <Input
                                  value={variant.barcode}
                                  onChange={(e) => handleVariantChange(index, "barcode", e.target.value)}
                                  className={cn(
                                    "w-36 h-9 text-sm font-mono border-violet-200",
                                    mobileERPMode?.enabled && "tracking-wider"
                                  )}
                                  placeholder={
                                    mobileERPMode?.enabled && formData.requires_imei !== false
                                      ? "Scan IMEI..."
                                      : "Barcode"
                                  }
                                />
                                {mobileERPMode?.enabled && formData.requires_imei !== false && variant.barcode && (() => {
                                  const cleaned = variant.barcode.replace(/\s/g, '');
                                  const isValid = /^[a-zA-Z0-9\-_.\/]+$/.test(cleaned) && cleaned.length >= (mobileERPMode.imei_min_length || 4) && cleaned.length <= (mobileERPMode.imei_max_length || 25);
                                  if (!isValid && cleaned.length > 0) {
                                    return <span className="text-[10px] text-amber-600 font-semibold mt-0.5 block">Need {mobileERPMode.imei_min_length}-{mobileERPMode.imei_max_length} chars</span>;
                                  }
                                  return null;
                                })()}
                              </TableCell>
                              )}
                              {((!hideOpeningQty && !masterOnly) || (mobileERPMode?.locked_size_qty && formData.requires_imei === false)) && (
                                <TableCell className="py-2.5">
                                  {hideOpeningQty ? (
                                    <span className="inline-flex min-w-[2.5rem] justify-center font-mono font-bold tabular-nums text-[15px]">
                                      {variant.purchase_qty || 0}
                                    </span>
                                  ) : (
                                  <Input
                                    type="number"
                                    value={variant.opening_qty || ""}
                                    onChange={(e) => handleVariantChange(index, "opening_qty", e.target.value === "" ? 0 : Number(e.target.value))}
                                    className="w-20 h-9 text-sm"
                                    placeholder="0"
                                  />
                                  )}
                                </TableCell>
                              )}
                              <TableCell className="text-center py-2.5">
                                <Switch
                                  checked={variant.active}
                                  onCheckedChange={(checked) => handleVariantChange(index, "active", checked)}
                                  className="h-4 w-7"
                                />
                              </TableCell>
                              <TableCell className="py-2.5">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-6 w-6 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md"
                                  onClick={() => setVariants(variants.filter((_, i) => i !== index))}
                                >
                                  <X className="h-3 w-3" />
                                </Button>
                              </TableCell>
                            </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
            </div>
                );
              })()}
            </div>
            <button
              id="product-dialog-back-to-top"
              type="button"
              style={{ display: 'none' }}
              className="sticky bottom-2 left-full ml-auto flex items-center gap-1 px-3 py-1.5 rounded-full bg-primary text-primary-foreground text-xs font-medium shadow-lg hover:bg-primary/90 transition-all z-20"
              onClick={() => {
                const vp = (window as any).__productDialogViewport as HTMLElement | null;
                vp?.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              <ChevronUp className="h-3 w-3" />
              Product Details
            </button>
          </div>

          <DialogFooter className={cn("border-t bg-muted/20 flex-shrink-0", isPurchaseBillForm ? "px-5 py-3" : "px-6 py-4")}>
            {hideOpeningQty && (
              <span className={cn("text-muted-foreground mr-auto", isPurchaseBillForm ? "text-[16px] font-semibold" : "text-sm")}>
                {(() => {
                  const activeVariants = variants.filter(v => 
                    !disabledSizes.has(v.size) && 
                    (formData.colors.length === 0 || !v.color || formData.colors.includes(v.color)) &&
                    (v.purchase_qty || 0) > 0
                  );
                  const totalQty = activeVariants.reduce((s, v) => s + (v.purchase_qty || 0), 0);
                  if (totalQty <= 0) return "Enter qty per size above";
                  if (mobileERPMode?.locked_size_qty && formData.requires_imei === false) {
                    return `${activeVariants.length} units · ${totalQty} pcs`;
                  }
                  return `${activeVariants.length} sizes · ${totalQty} pcs`;
                })()}
              </span>
            )}
            <Button
              variant="ghost"
              onClick={() => handleDialogOpenChange(false)}
              disabled={loading}
              className={cn("font-outfit font-semibold", isPurchaseBillForm && "h-11 text-[15px] px-5")}
            >
              Cancel
            </Button>
            <Button
              id="btn-add-all-sizes"
              onClick={handleSave}
              disabled={loading}
              className={cn(
                "gap-1.5 min-w-[140px] font-outfit font-semibold shadow-md hover:shadow-lg transition-all bg-emerald-600 hover:bg-emerald-700 text-white",
                isPurchaseBillForm && "h-11 text-[15px] px-5 min-w-[180px]"
              )}
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                  Adding...
                </>
              ) : (
                <>
                  ➕ {hideOpeningQty
                    ? (() => {
                        const active = variants.filter(v => (v.purchase_qty || 0) > 0 && !disabledSizes.has(v.size) && (formData.colors.length === 0 || !v.color || formData.colors.includes(v.color)));
                        const totalPcs = active.reduce((s, v) => s + (v.purchase_qty || 0), 0);
                        if (mobileERPMode?.locked_size_qty && formData.requires_imei === false && totalPcs > 0) {
                          return `Add ${totalPcs} pcs to Bill`;
                        }
                        return `Add ${active.length || ''} Sizes to Bill`;
                      })()
                    : (masterOnly && masterOnlyNote?.saveLabel) || 'Add to Bill'
                  }
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Size Group Dialog */}
      <AlertDialog open={showCreateSizeGroup} onOpenChange={setShowCreateSizeGroup}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Create Size Group</AlertDialogTitle>
            <AlertDialogDescription>
              Create a new size group with comma-separated sizes
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="group_name">Group Name</Label>
              <Input
                id="group_name"
                value={newSizeGroup.group_name}
                onChange={(e) => setNewSizeGroup({ ...newSizeGroup, group_name: e.target.value })}
                placeholder="e.g., Shirt Sizes"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="sizes">Sizes (comma-separated)</Label>
              <Input
                id="sizes"
                value={newSizeGroup.sizes}
                onChange={(e) => setNewSizeGroup({ ...newSizeGroup, sizes: e.target.value })}
                placeholder="e.g., S, M, L, XL, XXL"
              />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={creatingSizeGroup}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleCreateSizeGroup} disabled={creatingSizeGroup}>
              {creatingSizeGroup ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Name-dupe gate: same name + category already in the org. "Create anyway"
          is an explicit second click; the default path stays in the form so the
          user can close and pick the existing product instead. */}
      <AlertDialog open={showNameDupeDialog} onOpenChange={setShowNameDupeDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Product already exists?</AlertDialogTitle>
            <AlertDialogDescription>
              A product named &ldquo;{formData.product_name.trim()}&rdquo;
              {formData.category.trim() ? ` (${formData.category.trim()})` : ""} already exists
              — use it instead, or create a new one anyway?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1 py-2">
            {nameDupeMatches.slice(0, 5).map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-2 text-sm">
                <div className="min-w-0">
                  <span className="font-semibold">{m.product_name}</span>{" "}
                  <span className="text-muted-foreground">
                    {[m.brand, m.category].filter(Boolean).join(" · ")}
                  </span>
                  {m.total_stock != null && (
                    <span className="text-xs text-muted-foreground"> · Stock {m.total_stock}</span>
                  )}
                </div>
                {onUseExistingProductSizes && nameDupeMatches.length > 1 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => useExistingProductForTypedSizes(m.id)}
                  >
                    Use this
                  </Button>
                )}
              </div>
            ))}
          </div>
          <AlertDialogFooter>
            {onUseExistingProductSizes && nameDupeMatches.length === 1 ? (
              <AlertDialogCancel onClick={() => useExistingProductForTypedSizes(nameDupeMatches[0].id)}>
                Use existing instead
              </AlertDialogCancel>
            ) : (
              <AlertDialogCancel>
                {onUseExistingProductSizes ? "Cancel" : "Use existing instead"}
              </AlertDialogCancel>
            )}
            <AlertDialogAction
              onClick={() => {
                nameDupeConfirmedKeyRef.current = normalizeProductNameKey(formData.product_name, formData.category);
                setShowNameDupeDialog(false);
                void handleSave();
              }}
            >
              Create anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Purchase: name carried over from the last product + a new colour → confirm. */}
      <AlertDialog
        open={prefilledNameReuse !== null}
        onOpenChange={(o) => {
          if (!o) setPrefilledNameReuse(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Add to {prefilledNameReuse?.productName}?</AlertDialogTitle>
            <AlertDialogDescription>
              The Product Name is still &ldquo;{prefilledNameReuse?.productName}&rdquo; from the last
              product. {prefilledNameReuse?.newColours.join(", ")} is a new colour for it. Is this a
              new product? Type its name first.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                setPrefilledNameReuse(null);
                setTimeout(() => {
                  const input = productNameInputRef.current;
                  input?.focus();
                  input?.select();
                }, 50);
              }}
            >
              Change name
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = prefilledNameReuse;
                setPrefilledNameReuse(null);
                if (!target) return;
                prefilledReuseConfirmedRef.current = target.productId;
                useExistingProductForTypedSizes(target.productId);
              }}
            >
              Yes, add to {prefilledNameReuse?.productName}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Mobile ERP: IMEI Multi-Scan Dialog — serialized products only */}
      {mobileERPMode?.locked_size_qty && formData.requires_imei !== false && (
        <IMEIScanDialog
          open={imeiScanOpen}
          onClose={() => setImeiScanOpen(false)}
          quantity={mobileERPQty}
          productName={formData.product_name || "New Product"}
          minLength={mobileERPMode.imei_min_length || 15}
          maxLength={mobileERPMode.imei_max_length || 19}
          onConfirm={(imeiNumbers) => {
            // Create one variant per IMEI
            const newVariants: ProductVariant[] = imeiNumbers.map((imei, idx) =>
              variantWithExternalBarcode(
                {
                  color: imeiScanColor,
                  size: mobileERPQty === 1 ? "None" : `IMEI-${idx + 1}`,
                  pur_price: formData.default_pur_price ?? 0,
                  sale_price: formData.default_sale_price ?? 0,
                  mrp: formData.default_mrp ?? null,
                  barcode: "",
                  active: true,
                  opening_qty: 0,
                  purchase_qty: 1,
                },
                imei,
              ),
            );
            setVariants(newVariants);
            setShowVariants(true);
            setImeiScanOpen(false);
          }}
        />
      )}
      <BrandMarkdownDialog
        open={showBrandMarkdown}
        onOpenChange={setShowBrandMarkdown}
        initialBrand={formData.brand || undefined}
      />
    </>
  );
};
