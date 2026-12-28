import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { pickSizeStockMatches, sizeStockServerWord } from "@/utils/sizeStockSearch";
import { useState, useCallback, useRef, useEffect, useMemo, type KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { Search, Grid3X3, X, FileText, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { useSizeGroups } from "@/lib/data/sizeGroups";
import { useSettings } from "@/hooks/useSettings";
import { useFreshSizeGroupData } from "@/hooks/useFreshSizeGroupData";
import {
  groupSizeKey,
  joinBrands,
  readStockSearchByArticle,
  readStockSearchBySizeGroup,
  readStockSearchSplitSizeGroups,
  sizeGroupsOfSplit,
  sizeStockResultKey,
  splitSizesBySizeGroup,
  type SizeGroupDef,
} from "@/utils/stockSearchGrouping";
import { ProductThumb } from "@/components/ProductThumb";
import { fitImageInBox, loadImagesForPdf } from "@/lib/productImages";
import {
  SIZE_STOCK_GRID_QUERY_HEAD,
  SIZE_STOCK_GRID_REFRESH_MS,
  buildSizeStockGrid,
  sizeStockHeld,
  type SizeStockGrid,
  type SizeStockVariantRow,
} from "@/utils/sizeStockGrid";
import { useWebsiteHeldOrders, websiteHeldStock } from "@/lib/websiteHeldStock";

/** "1 online" under a stock number: pieces booked on the website (open orders). */
function HeldNote({ qty, onDark = false }: { qty: number; onDark?: boolean }) {
  return (
    <div
      className={cn(
        "text-[9px] font-semibold leading-tight",
        onDark ? "text-amber-100" : "text-amber-700 dark:text-amber-400",
      )}
      title={`${qty} booked on the website (still in stock until billed)`}
      data-testid="size-stock-held"
    >
      {qty} online
    </div>
  );
}

interface SizeStockDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface Product {
  id: string;
  product_name: string;
  brand: string | null;
  color: string | null;
  category: string | null;
  style: string | null;
  /** Read for search ranking only (HSN matches come last). */
  hsn_code?: string | null;
  size_group_name: string | null;
  size_group_id?: string | null;
  mrp: number | null;
  barcode: string | null;
  pur_price: number | null;
  sale_price: number | null;
  // For grouped multi-color products
  productIds: string[];
  allColors: string[];
  allSizeGroups: string[];
  /** Brands in this result (more than one when grouped by article + size group). */
  allBrands: string[];
  /**
   * A product split by size group (one result per group): the sizes (groupSizeKey) of each such
   * product that this result shows. A product not listed shows all its sizes.
   */
  sizesByProduct?: Record<string, string[]>;
}

// Helper to format product description like Purchase/Sale entry
const formatProductDescription = (product: {
  product_name: string;
  brand?: string | null;
  category?: string | null;
  style?: string | null;
  color?: string | null;
}) => {
  const parts = [product.product_name];
  if (product.brand) parts.push(product.brand);
  if (product.category) parts.push(product.category);
  if (product.style) parts.push(product.style);
  if (product.color) parts.push(product.color);
  return parts.join(' | ');
};

const EMPTY_GRID: SizeStockGrid = { sizes: [], rows: [] };

/** Subtitle of a result: its brand · category · style, or its brands when brands are grouped. */
function resultDetails(product: Product, brandsTogether: boolean): string {
  if (brandsTogether) return joinBrands(product.allBrands.length ? product.allBrands : [product.brand]);
  return [product.brand, product.category, product.style].filter(Boolean).join(" · ");
}

export function SizeStockDialog({ open, onOpenChange }: SizeStockDialogProps) {
  const { currentOrganization } = useOrganization();
  const [productSearch, setProductSearch] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProducts, setSelectedProducts] = useState<Product[]>([]);
  const [productsLoading, setProductsLoading] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [productDisplayLimit, setProductDisplayLimit] = useState(100);
  const [highlightIndex, setHighlightIndex] = useState(0);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const resultsListRef = useRef<HTMLDivElement>(null);

  // Size groups: the shop's shared cached list (src/lib/data/sizeGroups.ts).
  const { data: sizeGroupsData } = useSizeGroups();
  // A size group or the split option changed on another device: read both again on open.
  useFreshSizeGroupData(open);
  // Settings → Field Sales: one result per article + size group, all brands together.
  const { data: settingsData } = useSettings();
  const bySizeGroup = readStockSearchBySizeGroup(
    (settingsData as { sale_settings?: unknown } | null | undefined)?.sale_settings,
  );
  // "Search by article only": one result per name, all brands and size groups (wins over both).
  const byArticle = readStockSearchByArticle(
    (settingsData as { sale_settings?: unknown } | null | undefined)?.sale_settings,
  );
  // "Show each size group as its own result" (also on with the option above).
  const splitBySizeGroup = readStockSearchSplitSizeGroups(
    (settingsData as { sale_settings?: unknown } | null | undefined)?.sale_settings,
  );

  const shopSizeGroups = useMemo(() => (sizeGroupsData || []) as SizeGroupDef[], [sizeGroupsData]);
  const sizeGroupNameById = useMemo(() => {
    const map = new Map<string, string>();
    (sizeGroupsData || []).forEach((sg: { id: string; group_name: string | null }) => {
      if (sg.group_name) map.set(sg.id, sg.group_name);
    });
    return map;
  }, [sizeGroupsData]);

  // Clear data when dialog closes
  useEffect(() => {
    if (!open) {
      setProductSearch("");
      setProducts([]);
      setSelectedProducts([]);
      setHighlightIndex(0);
    } else {
      // Land the cursor in the search box
      const t = setTimeout(() => searchInputRef.current?.focus(), 80);
      return () => clearTimeout(t);
    }
  }, [open]);

  // Search products when typing - includes barcode search
  const searchProducts = useCallback(async (query: string) => {
    if (!currentOrganization?.id || query.length < 2) {
      setProducts([]);
      setProductsLoading(false);
      return;
    }

    setProductsLoading(true);
    try {
      // Normalize query: remove spaces for fuzzy matching (e.g., "Rolex36" matches "Rolex 36")
      const normalizedQuery = query.replace(/\s+/g, '');
      
      // First try to find by barcode in product_variants
      const { data: variantData, error: variantError } = await supabase
        .from("product_variants")
        .select(`
          product_id,
          mrp,
          pur_price,
          sale_price,
          barcode,
          products!inner(id, product_name, brand, color, category, style, size_group_id)
        `)
        .eq("organization_id", currentOrganization.id)
        .is("deleted_at", null)
        .is("products.deleted_at", null)
        .ilike("barcode", `%${query}%`)
        .limit(50);

      if (variantError) throw variantError;

      // Every size of each product found (for "each size group its own result").
      const sizesByProductId = new Map<string, Array<string | null>>();

      // Extract unique products from barcode search
      const barcodeProducts = new Map<string, Product>();
      (variantData || []).forEach((v: any) => {
        if (v.products && !barcodeProducts.has(v.products.id)) {
          barcodeProducts.set(v.products.id, {
            id: v.products.id,
            product_name: v.products.product_name,
            brand: v.products.brand,
            color: v.products.color,
            category: v.products.category,
            style: v.products.style,
            size_group_name: (v.products.size_group_id ? sizeGroupNameById.get(v.products.size_group_id) : null) || null,
            size_group_id: v.products.size_group_id ?? null,
            mrp: v.mrp,
            barcode: v.barcode,
            pur_price: v.pur_price,
            sale_price: v.sale_price,
            productIds: [v.products.id],
            allColors: v.products.color ? [v.products.color] : [],
            allSizeGroups: [],
            allBrands: [],
          });
        }
      });

      // When barcode matched, also fetch ALL sibling products with same name+brand
      if (barcodeProducts.size > 0) {
        const uniqueNames = [...new Set([...barcodeProducts.values()].map(p => p.product_name))];
        for (const pName of uniqueNames) {
          const { data: siblingData } = await supabase
            .from("products")
            .select(`
              id, product_name, brand, color, category, style, size_group_id,
              product_variants(mrp, pur_price, sale_price, barcode, size)
            `)
            .eq("organization_id", currentOrganization.id)
            .eq("product_name", pName)
            .is("deleted_at", null)
            .is("product_variants.deleted_at", null)
            .limit(100);

          (siblingData || []).forEach((p: any) => {
            sizesByProductId.set(p.id, ((p.product_variants || []) as Array<{ size: string | null }>).map((v) => v.size));
            if (!barcodeProducts.has(p.id)) {
              const firstVariant = p.product_variants?.[0];
              barcodeProducts.set(p.id, {
                id: p.id,
                product_name: p.product_name,
                brand: p.brand,
                color: p.color,
                category: p.category,
                style: p.style,
                size_group_name: (p.size_group_id ? sizeGroupNameById.get(p.size_group_id) : null) || null,
                size_group_id: p.size_group_id ?? null,
                mrp: firstVariant?.mrp || 0,
                barcode: firstVariant?.barcode || '',
                pur_price: firstVariant?.pur_price || 0,
                sale_price: firstVariant?.sale_price || 0,
                productIds: [p.id],
                allColors: p.color ? [p.color] : [],
                allSizeGroups: [],
                allBrands: [],
              });
            }
          });
        }
      }

      // Also search by product name, brand, style, category, color, hsn
      // Use ALL words from query for server-side OR (broadest net), then AND-filter client-side
      // The most telling word ("STAR" in "4 STAR"), not the first: see sizeStockServerWord.
      const primaryWord = sizeStockServerWord(query);
      
      let productQuery = supabase
        .from("products")
        .select(`
          id, product_name, brand, color, category, style, hsn_code, size_group_id,
          product_variants(mrp, pur_price, sale_price, barcode, size)
        `)
        .eq("organization_id", currentOrganization.id)
        .is("deleted_at", null)
        .is("product_variants.deleted_at", null)
        .or(`product_name.ilike.${pgFilterValue(`%${primaryWord}%`)},brand.ilike.${pgFilterValue(`%${primaryWord}%`)},style.ilike.${pgFilterValue(`%${primaryWord}%`)},category.ilike.${pgFilterValue(`%${primaryWord}%`)},color.ilike.${pgFilterValue(`%${primaryWord}%`)},hsn_code.ilike.${pgFilterValue(`%${primaryWord}%`)}`)
        .order("product_name")
        .limit(200);

      const { data: productData, error: productError } = await productQuery;

      if (productError) throw productError;

      // Client-side multi-token AND filter: every token must match somewhere
      const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const normalizedQueryLower = normalizedQuery.toLowerCase();
      const filteredProductData = (productData || []).filter((p: any) => {
        const haystack = [
          p.product_name, p.brand, p.style, p.category, p.color, p.hsn_code,
        ].map(f => (f || '')).join(' ').toLowerCase();
        const haystackNorm = haystack.replace(/\s+/g, '');
        // AND logic: every token must appear, OR match space-stripped
        return tokens.every(t => haystack.includes(t)) || haystackNorm.includes(normalizedQueryLower);
      });

      // Name / style / brand matches first; part-barcode and HSN matches only when nothing else
      // matches (src/utils/sizeStockSearch.ts). "1990" used to list products whose barcode or
      // footwear HSN (6404 19 90) contained 1990 above article 1990.
      const textProducts = new Map<string, Product>();
      filteredProductData.forEach((p: any) => {
        sizesByProductId.set(p.id, ((p.product_variants || []) as Array<{ size: string | null }>).map((v) => v.size));
        if (!textProducts.has(p.id)) {
          const variant = p.product_variants?.find((v: any) => v.mrp != null) || p.product_variants?.[0];
          textProducts.set(p.id, {
            id: p.id,
            product_name: p.product_name,
            brand: p.brand,
            color: p.color,
            category: p.category,
            style: p.style,
            size_group_name: (p.size_group_id ? sizeGroupNameById.get(p.size_group_id) : null) || null,
            size_group_id: p.size_group_id ?? null,
            hsn_code: p.hsn_code ?? null,
            mrp: variant?.mrp || null,
            barcode: variant?.barcode || null,
            pur_price: variant?.pur_price || null,
            sale_price: variant?.sale_price || null,
            productIds: [p.id],
            allColors: p.color ? [p.color] : [],
            allSizeGroups: [],
            allBrands: [],
          });
        }
      });
      const barcodeOnly = [...barcodeProducts.entries()].filter(([id]) => !textProducts.has(id)).map(([, p]) => p);
      const ranked = pickSizeStockMatches(query, [...textProducts.values()], barcodeOnly);
      const allProducts = new Map<string, Product>(ranked.map((p) => [p.id, p]));

      // One result per name + brand + category + style (its colours together), or with the
      // setting on per name + size group, all brands together (src/utils/stockSearchGrouping.ts).
      // With "each size group its own result", a product holding sizes of two size groups is two
      // entries here, each with only its own sizes (SHOES-KS-2026 → "1-6" and "7-11").
      const entries: Product[] = [];
      for (const p of allProducts.values()) {
        const sizes = sizesByProductId.get(p.id);
        if (!splitBySizeGroup || !sizes || !p.size_group_id) {
          entries.push(p);
          continue;
        }
        const split = splitSizesBySizeGroup(p.size_group_id, sizes, shopSizeGroups);
        const groupIds = sizeGroupsOfSplit(split, p.size_group_id);
        if (groupIds.length < 2) {
          entries.push(p);
          continue;
        }
        for (const gid of groupIds) {
          entries.push({
            ...p,
            size_group_id: gid,
            size_group_name: (gid ? sizeGroupNameById.get(gid) : null) || null,
            sizesByProduct: { [p.id]: [...split].filter(([, g]) => g === gid).map(([k]) => k) },
          });
        }
      }

      const grouped = new Map<string, Product>();
      entries.forEach((p) => {
        const key = sizeStockResultKey(p, bySizeGroup, splitBySizeGroup, byArticle);
        if (!grouped.has(key)) {
          grouped.set(key, {
            ...p,
            productIds: [p.id],
            allColors: p.color ? [p.color] : [],
            allSizeGroups: p.size_group_name ? [p.size_group_name] : [],
            allBrands: p.brand ? [p.brand] : [],
          });
        } else {
          const existing = grouped.get(key)!;
          if (!existing.productIds.includes(p.id)) {
            existing.productIds.push(p.id);
          }
          if (p.color && !existing.allColors.includes(p.color)) {
            existing.allColors.push(p.color);
          }
          if (p.size_group_name && !existing.allSizeGroups.includes(p.size_group_name)) {
            existing.allSizeGroups.push(p.size_group_name);
          }
          if (p.brand && !existing.allBrands.includes(p.brand)) {
            existing.allBrands.push(p.brand);
          }
          if (p.sizesByProduct) {
            existing.sizesByProduct = { ...(existing.sizesByProduct ?? {}), ...p.sizesByProduct };
          }
        }
      });

      setProducts(Array.from(grouped.values()).slice(0, 100));
      setProductDisplayLimit(100); // Reset on new search
      setHighlightIndex(0);
    } catch (error) {
      console.error("Error searching products:", error);
    } finally {
      setProductsLoading(false);
    }
  }, [currentOrganization?.id, sizeGroupNameById, bySizeGroup, splitBySizeGroup, byArticle, shopSizeGroups]);

  const handleProductSearchChange = (value: string) => {
    setProductSearch(value);
    // Show "Searching..." during the debounce instead of stale or empty results
    setProductsLoading(value.trim().length >= 2);

    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }

    searchTimeoutRef.current = setTimeout(() => {
      searchProducts(value);
    }, 300);
  };

  // Pick one product (all its colour records) and show its size stock
  const handleSelectProduct = (product: Product) => {
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }
    setSelectedProducts([product]);
    setProductSearch("");
    setProducts([]);
    setHighlightIndex(0);
  };

  const handleChangeProduct = () => {
    setSelectedProducts([]);
    setProductSearch("");
    setProducts([]);
    searchInputRef.current?.focus();
  };

  const visibleProducts = products.slice(0, productDisplayLimit);
  const showResults = productSearch.trim().length > 0;

  // Keep the highlighted row in view while using the arrow keys
  useEffect(() => {
    const el = resultsListRef.current?.querySelector<HTMLElement>(`[data-index="${highlightIndex}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [highlightIndex]);

  const handleSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIndex(i => Math.min(i + 1, Math.max(visibleProducts.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIndex(i => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      const product = visibleProducts[highlightIndex];
      if (product && !productsLoading) {
        e.preventDefault();
        handleSelectProduct(product);
      }
    }
  };

  // Stock of the picked article. A live-stock screen (liveStockRefresh.ts): it reloads when a bill,
  // return or purchase changes stock (this tab, another tab, or a bill from another computer),
  // when the window comes back to the front, and every 30 s while it is on screen — the Field
  // Sales app gets no live events, and a screen left open showed old figures (KS Footwear,
  // Dec 2026). Never in the background (closed dialog or hidden browser tab).
  const productIds = useMemo(() => selectedProducts.flatMap((p) => p.productIds), [selectedProducts]);
  // A result of one size group of a split product: only that group's sizes.
  const sizesByProduct = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const p of selectedProducts) Object.assign(out, p.sizesByProduct ?? {});
    return out;
  }, [selectedProducts]);
  const stockQuery = useQuery({
    queryKey: [SIZE_STOCK_GRID_QUERY_HEAD, currentOrganization?.id, productIds, sizesByProduct],
    enabled: open && productIds.length > 0 && !!currentOrganization?.id,
    staleTime: 5_000,
    refetchInterval: SIZE_STOCK_GRID_REFRESH_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
    queryFn: async (): Promise<SizeStockGrid> => {
      // Several big articles together can pass the 1,000 rows one request returns.
      const data = await fetchInIdBatches<unknown>(productIds, (ids) => supabase
        .from("product_variants")
        .select(`
          id,
          size,
          stock_qty,
          color,
          barcode,
          product_id,
          products!inner(
            id,
            product_name,
            brand,
            image_url
          )
        `)
        .eq("organization_id", currentOrganization!.id)
        .is("deleted_at", null)
        .is("products.deleted_at", null)
        .in("product_id", ids)
        .order("id"));
      const rows = (data as Array<SizeStockVariantRow & { product_id: string }>).filter((row) => {
        const only = sizesByProduct[row.product_id];
        return !only || only.includes(groupSizeKey(row.size));
      });
      return buildSizeStockGrid(rows);
    },
  });
  const sizeWiseData = productIds.length > 0 ? (stockQuery.data ?? EMPTY_GRID) : EMPTY_GRID;
  const loading = productIds.length > 0 && stockQuery.isLoading;
  const updatedAt = stockQuery.dataUpdatedAt;
  // Pieces held for open website orders: still counted in stock until the bill is made.
  const heldOrdersQuery = useWebsiteHeldOrders(currentOrganization?.id, open);
  const held = useMemo(
    () => sizeStockHeld(sizeWiseData, websiteHeldStock(heldOrdersQuery.data)),
    [sizeWiseData, heldOrdersQuery.data],
  );

  // Calculate totals
  const sizeTotals: Record<string, number> = {};
  let grandTotal = 0;
  sizeWiseData.rows.forEach((row) => {
    sizeWiseData.sizes.forEach((size) => {
      sizeTotals[size] = (sizeTotals[size] || 0) + (row.sizeStocks[size] || 0);
    });
    grandTotal += row.totalStock;
  });

  // Photo column only when a product on screen has a photo (layout unchanged otherwise).
  const hasImages = sizeWiseData.rows.some((row) => !!row.imageUrl);

  // PDF Export function
  const exportToPDF = async () => {
    if (sizeWiseData.rows.length === 0 || isExportingPdf) return;

    setIsExportingPdf(true);
    try {
    const { default: jsPDF } = await import("jspdf");
    const images = hasImages
      ? await loadImagesForPdf(sizeWiseData.rows.map((r) => r.imageUrl || ""), 200)
      : new Map();
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 10;
    let yPos = margin;

    // Title
    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.text("Size-wise Stock Report", margin, yPos);
    
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.text(`Generated: ${format(new Date(), "dd/MM/yyyy HH:mm")}`, pageWidth - margin - 45, yPos);
    yPos += 10;

    // Table setup
    const imageColWidth = hasImages ? 16 : 0;
    const productColWidth = 70;
    const stockColWidth = 18;
    const availableWidth = pageWidth - margin * 2 - imageColWidth - productColWidth - stockColWidth;
    const sizeColWidth = sizeWiseData.sizes.length > 0 
      ? Math.min(15, availableWidth / sizeWiseData.sizes.length) 
      : 15;
    const headerHeight = 7;
    const rowHeight = hasImages ? 15 : 7;
    const textDy = hasImages ? 8.5 : 5;

    // Draw header row
    doc.setFillColor(59, 130, 246);
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(8);
    doc.setFont("helvetica", "bold");
    doc.setDrawColor(200, 200, 200);
    
    let xPos = margin;

    if (imageColWidth) {
      doc.rect(xPos, yPos, imageColWidth, headerHeight, "FD");
      doc.text("Photo", xPos + imageColWidth / 2, yPos + 5, { align: "center" });
      xPos += imageColWidth;
    }
    
    // Product header
    doc.rect(xPos, yPos, productColWidth, headerHeight, "FD");
    doc.text("Product", xPos + 2, yPos + 5);
    xPos += productColWidth;

    // Size headers
    sizeWiseData.sizes.forEach((size) => {
      doc.setFillColor(59, 130, 246);
      doc.rect(xPos, yPos, sizeColWidth, headerHeight, "FD");
      doc.text(String(size), xPos + sizeColWidth / 2, yPos + 5, { align: "center" });
      xPos += sizeColWidth;
    });

    // Stock header
    doc.setFillColor(37, 99, 235);
    doc.rect(xPos, yPos, stockColWidth, headerHeight, "FD");
    doc.text("Stock", xPos + stockColWidth / 2, yPos + 5, { align: "center" });
    yPos += headerHeight;

    // Data rows
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);

    sizeWiseData.rows.forEach((row, idx) => {
      if (yPos > pageHeight - 20) {
        doc.addPage();
        yPos = margin;
      }

      const isEven = idx % 2 === 0;
      doc.setTextColor(0, 0, 0);

      xPos = margin;

      if (imageColWidth) {
        doc.setFillColor(255, 255, 255);
        doc.rect(xPos, yPos, imageColWidth, rowHeight, "FD");
        const img = row.imageUrl ? images.get(row.imageUrl) : undefined;
        if (img) {
          const box = fitImageInBox(img, xPos + 1, yPos + 1, imageColWidth - 2, rowHeight - 2);
          doc.addImage(img.dataUrl, "JPEG", box.x, box.y, box.w, box.h);
        }
        xPos += imageColWidth;
      }
      
      // Product cell
      doc.setFillColor(isEven ? 249 : 255, isEven ? 249 : 255, isEven ? 249 : 255);
      doc.rect(xPos, yPos, productColWidth, rowHeight, "FD");
      const productLabel = `${row.productName}${row.brand || row.color ? ` (${[row.brand, row.color].filter(Boolean).join(" - ")})` : ""}`;
      doc.text(productLabel.substring(0, 40), xPos + 2, yPos + textDy);
      xPos += productColWidth;

      // Size cells
      sizeWiseData.sizes.forEach((size) => {
        const qty = row.sizeStocks[size] || 0;
        doc.setFillColor(isEven ? 249 : 255, isEven ? 249 : 255, isEven ? 249 : 255);
        doc.rect(xPos, yPos, sizeColWidth, rowHeight, "FD");
        if (qty !== 0) {
          doc.text(String(qty), xPos + sizeColWidth / 2, yPos + textDy, { align: "center" });
        }
        xPos += sizeColWidth;
      });

      // Stock cell
      if (row.totalStock > 0) {
        doc.setFillColor(220, 252, 231);
      } else {
        doc.setFillColor(240, 240, 240);
      }
      doc.rect(xPos, yPos, stockColWidth, rowHeight, "FD");
      doc.setFont("helvetica", "bold");
      doc.text(String(row.totalStock), xPos + stockColWidth / 2, yPos + textDy, { align: "center" });
      doc.setFont("helvetica", "normal");
      yPos += rowHeight;
    });

    // Totals row
    if (yPos > pageHeight - 15) {
      doc.addPage();
      yPos = margin;
    }

    doc.setFillColor(239, 68, 68);
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");

    xPos = margin;
    doc.rect(xPos, yPos, imageColWidth + productColWidth, headerHeight, "FD");
    doc.text("Total Stock", xPos + 2, yPos + 5);
    xPos += imageColWidth + productColWidth;

    sizeWiseData.sizes.forEach((size) => {
      doc.setFillColor(239, 68, 68);
      doc.rect(xPos, yPos, sizeColWidth, headerHeight, "FD");
      doc.text(String(sizeTotals[size] || 0), xPos + sizeColWidth / 2, yPos + 5, { align: "center" });
      xPos += sizeColWidth;
    });

    doc.setFillColor(220, 38, 38);
    doc.rect(xPos, yPos, stockColWidth, headerHeight, "FD");
    doc.text(String(grandTotal), xPos + stockColWidth / 2, yPos + 5, { align: "center" });

    doc.save(`SizeStock_Report_${format(new Date(), "yyyy-MM-dd")}.pdf`);
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-[95vw] sm:max-w-[600px] md:max-w-[800px] max-h-[80vh] flex flex-col p-0 gap-0"
        onEscapeKeyDown={(e) => {
          // First Esc clears the search; the next one closes the dialog
          if (productSearch) {
            e.preventDefault();
            setProductSearch("");
            setProducts([]);
          }
        }}
      >
        {/* Compact Header */}
        <div className="flex items-center justify-between px-3 py-2 border-b bg-muted/50">
          <div className="flex items-center gap-1.5">
            <Grid3X3 className="h-4 w-4 text-primary" />
            <span className="text-sm font-semibold">Size Stock</span>
          </div>
          <div className="flex items-center gap-1">
            {productIds.length > 0 && updatedAt > 0 ? (
              <span className="text-[11px] text-muted-foreground" data-testid="size-stock-updated">
                Updated {format(updatedAt, "h:mm:ss a")}
              </span>
            ) : null}
            {productIds.length > 0 ? (
              <Button
                variant="outline"
                size="sm"
                className="h-6 px-2 text-xs gap-1"
                onClick={() => {
                  void stockQuery.refetch();
                  void heldOrdersQuery.refetch();
                }}
                disabled={stockQuery.isFetching}
                aria-label="Refresh stock"
                data-testid="size-stock-refresh"
              >
                <RefreshCw className={cn("h-3 w-3", stockQuery.isFetching && "animate-spin")} />
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              className="h-6 px-2 text-xs gap-1"
              onClick={exportToPDF}
              disabled={sizeWiseData.rows.length === 0 || isExportingPdf}
            >
              {isExportingPdf ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <FileText className="h-3 w-3" />
              )}
              PDF
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6"
              onClick={() => onOpenChange(false)}
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
        
        {/* Search */}
        <div className="px-3 py-2 border-b bg-background space-y-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
            <Input
              ref={searchInputRef}
              value={productSearch}
              onChange={(e) => handleProductSearchChange(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Search products..."
              aria-label="Search products by name, brand, style or barcode"
              className="h-10 pl-9 pr-9 text-sm"
              autoComplete="off"
            />
            {productSearch && (
              <button
                type="button"
                onClick={() => { setProductSearch(""); setProducts([]); searchInputRef.current?.focus(); }}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-muted"
                aria-label="Clear search"
              >
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            )}
          </div>

          {/* Selected product */}
          {selectedProducts.length > 0 && !showResults && (() => {
            const product = selectedProducts[0];
            const details = resultDetails(product, bySizeGroup || byArticle);
            return (
              <div className="flex items-center justify-between gap-3 rounded-md border bg-primary/5 px-3 py-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-foreground truncate">{product.product_name}</div>
                  <div className="text-xs text-muted-foreground truncate">
                    {[details, product.allSizeGroups.join(", "), product.allColors.join(", ")].filter(Boolean).join("  |  ")}
                  </div>
                </div>
                <Button variant="outline" size="sm" className="h-7 text-xs shrink-0" onClick={handleChangeProduct}>
                  Change product
                </Button>
              </div>
            );
          })()}
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-hidden">
          {showResults ? (
            <div ref={resultsListRef} className="h-[calc(80vh-150px)] overflow-y-auto" role="listbox">
              {productsLoading ? (
                <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Searching...
                </div>
              ) : productSearch.trim().length < 2 ? (
                <div className="py-8 text-center text-sm text-muted-foreground">Keep typing...</div>
              ) : products.length === 0 ? (
                <div className="py-8 text-center text-sm text-muted-foreground">No products found.</div>
              ) : (
                <>
                  {visibleProducts.map((product, idx) => {
                    const details = resultDetails(product, bySizeGroup || byArticle);
                    const isHighlighted = idx === highlightIndex;
                    return (
                      <button
                        type="button"
                        key={sizeStockResultKey(product, bySizeGroup, splitBySizeGroup, byArticle)}
                        data-index={idx}
                        role="option"
                        aria-selected={isHighlighted}
                        onMouseEnter={() => setHighlightIndex(idx)}
                        onClick={() => handleSelectProduct(product)}
                        className={cn(
                          "w-full text-left px-4 py-2.5 border-b border-border/60 flex items-start justify-between gap-3",
                          isHighlighted ? "bg-primary/10" : "hover:bg-muted/60"
                        )}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-foreground truncate">{product.product_name}</div>
                          {details && <div className="text-xs text-muted-foreground truncate">{details}</div>}
                          {product.allColors.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {product.allColors.map(c => (
                                <span key={c} className="text-[11px] px-1.5 py-0.5 rounded border bg-background text-foreground font-medium">
                                  {c}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        {product.allSizeGroups.length > 0 && (
                          <div className="flex flex-wrap justify-end gap-1 shrink-0">
                            {product.allSizeGroups.map(sg => (
                              <span key={sg} className="text-[11px] px-1.5 py-0.5 rounded bg-primary/10 text-primary font-semibold">
                                {sg}
                              </span>
                            ))}
                          </div>
                        )}
                      </button>
                    );
                  })}
                  {products.length > productDisplayLimit && (
                    <button
                      type="button"
                      onClick={() => setProductDisplayLimit(prev => prev + 100)}
                      className="w-full py-2 text-sm text-primary font-medium hover:underline"
                    >
                      Showing {productDisplayLimit} of {products.length}. Load more
                    </button>
                  )}
                </>
              )}
            </div>
          ) : selectedProducts.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 text-muted-foreground">
              <Grid3X3 className="h-8 w-8 mb-2 opacity-30" />
              <p className="text-sm">Type a product name, brand, style or barcode, then pick one product</p>
            </div>
          ) : loading ? (
            <div className="flex items-center justify-center h-40">
              <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-primary"></div>
              <span className="ml-2 text-xs">Loading...</span>
            </div>
          ) : sizeWiseData.rows.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 text-muted-foreground">
              <Search className="h-8 w-8 mb-2 opacity-30" />
              <p className="text-xs">No stock data found</p>
            </div>
          ) : (
            <ScrollArea className="h-[calc(80vh-150px)]">
              <div className="px-2 py-1">
                <table className="w-full text-[11px] border-collapse">
                  <thead className="sticky top-0 z-10">
                    <tr className="bg-primary/5">
                      {hasImages && <th className="py-1.5 px-1 border-b w-12" aria-label="Photo" />}
                      <th className="text-left py-1.5 px-2 font-semibold text-primary border-b">Product</th>
                      {sizeWiseData.sizes.map((size) => (
                        <th key={size} className="text-center py-1.5 px-1 font-semibold text-primary border-b min-w-[28px]">
                          {size}
                        </th>
                      ))}
                      <th className="text-center py-1.5 px-2 font-bold text-primary bg-primary/10 border-b min-w-[40px]">
                        Stock
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sizeWiseData.rows.map((row, idx) => {
                      const hasStock = row.totalStock > 0;
                      return (
                        <tr 
                          key={row.productKey} 
                          className={cn(
                            "border-b border-border/50",
                            hasStock ? "bg-green-50 dark:bg-green-950/20" : "bg-background"
                          )}
                        >
                          {hasImages && (
                            <td className="py-1 px-1 align-middle">
                              <ProductThumb url={row.imageUrl} alt={row.productName} size={40} />
                            </td>
                          )}
                          <td className="py-1 px-2">
                            <div className="text-sm font-bold text-foreground">{row.productName}</div>
                            {(row.brand || row.color) && (
                              <div className="text-xs font-bold text-foreground">
                                {[row.brand, row.color].filter(Boolean).join(" - ")}
                              </div>
                            )}
                          </td>
                          {sizeWiseData.sizes.map((size) => {
                            const qty = row.sizeStocks[size] || 0;
                            const heldQty = held.cells[row.productKey]?.[size] ?? 0;
                            return (
                              <td
                                key={size}
                                className={cn(
                                  "text-center py-1 px-0.5",
                                  qty === 0 ? "text-muted-foreground/50" : 
                                  qty < 0 ? "text-red-600 font-semibold bg-red-50 dark:bg-red-950/30" : 
                                  "text-foreground font-medium bg-green-100 dark:bg-green-900/30"
                                )}
                              >
                                {qty === 0 ? "" : qty}
                                {heldQty > 0 && <HeldNote qty={heldQty} />}
                              </td>
                            );
                          })}
                          <td className={cn(
                            "text-center py-1 px-1 font-bold",
                            hasStock ? "bg-green-200 dark:bg-green-800/50 text-green-800 dark:text-green-200" : "bg-muted/50 text-muted-foreground"
                          )}>
                            {row.totalStock}
                            {(held.rowTotals[row.productKey] ?? 0) > 0 && <HeldNote qty={held.rowTotals[row.productKey]} />}
                          </td>
                        </tr>
                      );
                    })}
                    {/* Totals Row */}
                    {/* Colours on the cells: the app-wide zebra / hover row colour paints over a row's
                        own colour, which left white totals on a pale row. */}
                    <tr className="font-bold text-white" data-testid="size-stock-total-row">
                      <td className="py-1.5 px-2 bg-red-500" colSpan={hasImages ? 2 : 1}>Total Stock</td>
                      {sizeWiseData.sizes.map((size) => (
                        <td key={size} className="text-center py-1.5 px-0.5 bg-red-500">
                          {sizeTotals[size] || 0}
                          {(held.sizeTotals[size] ?? 0) > 0 && <HeldNote qty={held.sizeTotals[size]} onDark />}
                        </td>
                      ))}
                      <td className="text-center py-1.5 px-1 bg-red-600" data-testid="size-stock-grand-total">
                        {grandTotal}
                        {held.total > 0 && <HeldNote qty={held.total} onDark />}
                      </td>
                    </tr>
                  </tbody>
                </table>
                <div className="mt-1 flex items-start justify-between gap-2 px-2 text-[10px] text-muted-foreground">
                  {held.total > 0 ? (
                    <span className="text-amber-700 dark:text-amber-400" data-testid="size-stock-held-note">
                      online = pieces booked on the website (Website → Order Book). They stay in stock until the bill is made.
                    </span>
                  ) : (
                    <span />
                  )}
                  <span className="shrink-0">
                    {sizeWiseData.rows.length} item{sizeWiseData.rows.length !== 1 ? "s" : ""}
                  </span>
                </div>
              </div>
            </ScrollArea>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}