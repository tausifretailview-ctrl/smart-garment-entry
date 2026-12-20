import { adjustVariantStock } from "@/lib/data/adjustVariantStock";
import { ExtraBarcodesDialog } from "@/components/products/ExtraBarcodesDialog";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isStatementTimeout } from "@/utils/statementTimeout";
import { DASHBOARD_TAB_RETURN_QUERY_OPTIONS } from "@/lib/dashboardQueryOptions";
import { STALE_REFERENCE } from "@/lib/queryStaleTimes";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { sendProductsToWebsite } from "@/lib/websiteSendProducts";
import { ToastAction } from "@/components/ui/toast";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useDashboardColumnSettings } from "@/hooks/useDashboardColumnSettings";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { useDashboardFilterPersistence } from "@/hooks/useDashboardFilterPersistence";
import { restoreDashboardFilters } from "@/lib/dashboardFilterPersistence";
import { useNavPerfPage, useNavPerfQueryWatch } from "@/hooks/useNavigationPerf";
import type * as XLSXType from "xlsx";
/** Lazily loaded on export — keeps the xlsx bundle off this page's initial chunk. */
let xlsxModulePromise: Promise<typeof XLSXType> | null = null;
const loadXlsx = (): Promise<typeof XLSXType> => (xlsxModulePromise ??= import("xlsx"));

import { ColumnDef } from "@tanstack/react-table";
import { ERPTable } from "@/components/erp-table";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Loader2, Package, Search, Download, Upload, Filter, Plus, MoreHorizontal, Home, ChevronDown, ChevronRight, X, Trash2, Settings2, Barcode, RefreshCw, Eye, Edit, ShoppingCart, History, Ban, Merge, Boxes, Tags, TrendingDown, TrendingUp, AlertTriangle, Columns3, Globe, Receipt, Ruler } from "lucide-react";
import { useIndustrialMode } from "@/hooks/useIndustrialMode";
import { ReorderLevelDialog } from "@/components/products/ReorderLevelDialog";
import { cn } from "@/lib/utils";
import { prefetchTabPage } from "@/lib/tabPageRegistry";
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
import { ProductHistoryDialog } from "@/components/ProductHistoryDialog";
import { useProductProtection } from "@/hooks/useProductProtection";
import { ProductRelationDialog, type ProductStockOnHandRow } from "@/components/ProductRelationDialog";
import { softDeleteOrphanedProducts } from "@/utils/fetchAllRows";
import { fetchAllRows, fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { buildClosingStockPreview, type ClosingStockVariant } from "@/utils/closingStockImport";
import { collectProductsWithBlockingStock } from "@/utils/productDashboardDeleteGuard";
import { invalidateProductDashboardQueries } from "@/utils/invalidateDashboardQueries";
import { isMissingQueryFnError } from "@/utils/refetchQueriesWithFn";
import { useContextMenu, useIsDesktop } from "@/hooks/useContextMenu";
import { DesktopContextMenu, PageContextMenu, ContextMenuItem } from "@/components/DesktopContextMenu";
import { ProductImageGallery, ProductImage } from "@/components/ProductImageGallery";
import { ProductImageViewer } from "@/components/ProductImageViewer";
import { ProductImageUploader } from "@/components/ProductImageUploader";
import { MergeProductsDialog } from "@/components/MergeProductsDialog";
import { MergeIntoProductPicker, type MergeProductInfo } from "@/components/MergeIntoProductPicker";
import { BulkHsnGstDialog } from "@/components/products/BulkHsnGstDialog";
import { BulkSizeGroupDialog } from "@/components/products/BulkSizeGroupDialog";
import { BulkEditProductsDialog } from "@/components/products/BulkEditProductsDialog";
import { useSettings, useProductFieldSettings } from "@/hooks/useSettings";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { dcViewKey, filterVariantsForDcView } from "@/utils/dcView";
import { isMissingDcHideSql } from "@/utils/dcBill";
import {
  catalogSearchIlikeTerm,
  fetchCatalogRowsForProductIds,
  fetchProductIdsByExactBarcode,
  fetchProductIdsByPartialBarcode,
  fetchProductIdsByCatalogTextSearch,
  looksLikeBarcodeSearch,
  normalizeProductSearchTerm,
} from "@/utils/productDashboardBarcodeSearch";
import {
  displayProductDashboardStock,
  displayVariantDashboardStock,
  isServiceProduct,
} from "@/utils/productStockDisplay";
import { colorChipStyle, distinctColorLabels } from "@/utils/formatColorName";
import { columnHasVisibleValue } from "@/utils/productDashboardColumns";
import { useSizeGroups } from "@/lib/data/sizeGroups";
import { bestEffortWrite } from "@/lib/rollbackStep";

interface ProductVariant {
  variant_id: string;
  size: string;
  color: string;
  barcode: string;
  pur_price: number;
  sale_price: number;
  mrp: number;
  stock_qty: number;
}

interface ProductRow {
  product_id: string;
  product_name: string;
  product_type: string;
  category: string;
  brand: string;
  style: string;
  color: string;
  image_url?: string;
  hsn_code: string;
  gst_per: number;
  default_pur_price: number;
  default_sale_price: number;
  status: string;
  size_group_id: string;
  variants: ProductVariant[];
  total_stock: number;
  variant_count: number;
  user_cancelled_at?: string | null;
}

interface DashboardStats {
  total_items: number;
  total_stock_qty: number;
  purchase_value: number;
  sale_value: number;
}

const PERF_PATH = "products";

const EMPTY_DASHBOARD_STATS: DashboardStats = {
  total_items: 0,
  total_stock_qty: 0,
  purchase_value: 0,
  sale_value: 0,
};

/** Default list filter: on-hand quantity greater than 0 (`in_stock` in the catalog RPC). */
const DEFAULT_STOCK_LEVEL = "in_stock";

function ProductKpiCard({
  title,
  subtitle,
  value,
  shellClass,
  valueClass,
}: {
  title: string;
  subtitle: string;
  value: string;
  shellClass: string;
  valueClass: string;
}) {
  return (
    <Card className={cn("rounded-xl border shadow-sm transition-shadow hover:shadow-md", shellClass)}>
      <CardContent className="flex min-h-[84px] flex-col items-center justify-center px-2 py-3 text-center sm:min-h-[92px] sm:px-3">
        <p className="text-sm font-semibold leading-snug text-slate-600">{title}</p>
        <p className={cn("mt-1.5 text-xl font-bold tabular-nums leading-none sm:text-2xl", valueClass)}>{value}</p>
        <p className="mt-1 text-xs text-slate-500">{subtitle}</p>
      </CardContent>
    </Card>
  );
}

const EMPTY_COLOR_LABELS: Record<string, string[]> = {};

function ColorLabelRow({ labels }: { labels: string[] }) {
  if (labels.length === 0) {
    return <span className="text-slate-400">—</span>;
  }
  return (
    <div className="flex flex-nowrap items-center gap-1">
      {labels.map((label) => {
        const chip = colorChipStyle(label);
        return (
          <span
            key={label}
            style={{ backgroundColor: chip.backgroundColor, color: chip.color }}
            className="inline-flex h-6 shrink-0 items-center rounded-md border border-black/15 px-2 text-xs font-semibold leading-none"
          >
            {label}
          </span>
        );
      })}
    </div>
  );
}

const ProductDashboard = () => {
  useNavPerfPage(PERF_PATH);
  const industrialMode = useIndustrialMode();
  const [showReorderLevels, setShowReorderLevels] = useState(false);
  const [extraBarcodesFor, setExtraBarcodesFor] = useState<{ productId: string; productName: string } | null>(null);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { navigate } = useOrgNavigation();
  const { currentOrganization } = useOrganization();
  const { hideDc, onlyDc } = useDcVisibility();
  const dcView = useMemo(() => ({ hideDc, onlyDc }), [hideDc, onlyDc]);
  const { hasSpecialPermission, hasMenuAccess, isAdmin: isAdminPermissions } = useUserPermissions();
  const canDelete = hasSpecialPermission('delete_records');
  // Same gate as the Website entry in the sidebar.
  const canUseWebsite = isAdminPermissions || hasMenuAccess("website_settings");
  const [sendingToWebsite, setSendingToWebsite] = useState(false);
  const { data: orgSettings } = useSettings();
  const productFieldSettings = useProductFieldSettings();
  const fieldLabels = {
    brand: productFieldSettings.brand?.label?.trim() || "Brand",
    category: productFieldSettings.category?.label?.trim() || "Category",
    style: productFieldSettings.style?.label?.trim() || "Style",
    color: productFieldSettings.color?.label?.trim() || "Color",
    hsn_code: productFieldSettings.hsn_code?.label?.trim() || "HSN Code",
  };
  const showBrandField = productFieldSettings.brand?.enabled !== false;
  const showCategoryField = productFieldSettings.category?.enabled !== false;
  const showStyleField = productFieldSettings.style?.enabled !== false;
  const showColorField = productFieldSettings.color?.enabled !== false;
  const showHsnField = productFieldSettings.hsn_code?.enabled !== false;
  const lowStockThreshold = Number((orgSettings as any)?.product_settings?.low_stock_threshold) || 10;
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [showFilters, setShowFilters] = useState(false);
  
  // Filter states
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [selectedProductType, setSelectedProductType] = useState<string>("all");
  const [selectedSizeGroup, setSelectedSizeGroup] = useState<string>("all");
  const [selectedStockLevel, setSelectedStockLevel] = useState<string>(DEFAULT_STOCK_LEVEL);
  const [minPrice, setMinPrice] = useState<string>("");
  const [maxPrice, setMaxPrice] = useState<string>("");

  // Selection and pagination states (declared early for filter persistence)
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(50);

  const productFilterSnapshot = useMemo(
    () => ({
      searchQuery,
      selectedCategory,
      selectedProductType,
      selectedSizeGroup,
      selectedStockLevel,
      minPrice,
      maxPrice,
      currentPage,
      itemsPerPage,
    }),
    [
      searchQuery,
      selectedCategory,
      selectedProductType,
      selectedSizeGroup,
      selectedStockLevel,
      minPrice,
      maxPrice,
      currentPage,
      itemsPerPage,
    ],
  );

  const { clearPersistedFilters } = useDashboardFilterPersistence(
    "product-dashboard-v2",
    currentOrganization?.id,
    productFilterSnapshot,
    (saved) => {
      restoreDashboardFilters(saved, {
        strings: [
          ["searchQuery", setSearchQuery],
          ["selectedCategory", setSelectedCategory],
          ["selectedProductType", setSelectedProductType],
          ["selectedSizeGroup", setSelectedSizeGroup],
          ["selectedStockLevel", setSelectedStockLevel],
          ["minPrice", setMinPrice],
          ["maxPrice", setMaxPrice],
        ],
        numbers: [
          ["currentPage", setCurrentPage],
          ["itemsPerPage", setItemsPerPage],
        ],
      });
    },
  );
  
  // Data for filter options (size groups loaded via query below)

  // Selection and pagination states
  const [selectedProducts, setSelectedProducts] = useState<Set<string>>(new Set());
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showBulkDeleteDialog, setShowBulkDeleteDialog] = useState(false);

  // Product relation dialog state (for blocked deletion)
  const [relationDialog, setRelationDialog] = useState<{
    open: boolean;
    productName: string;
    productId: string;
    relations: Array<{ type: string; count: number; samples: string[] }>;
    stockOnHand: ProductStockOnHandRow[];
  }>({ open: false, productName: "", productId: "", relations: [], stockOnHand: [] });
  const [isMarkingInactive, setIsMarkingInactive] = useState(false);

  // Product history dialog states
  const [showProductHistory, setShowProductHistory] = useState(false);
  const [selectedProductForHistory, setSelectedProductForHistory] = useState<{id: string; name: string} | null>(null);
  const showMrp = (orgSettings as { purchase_settings?: { show_mrp?: boolean } } | undefined)
    ?.purchase_settings?.show_mrp === true;

  // Product image gallery states
  const [imageViewerOpen, setImageViewerOpen] = useState(false);
  const [imageUploaderOpen, setImageUploaderOpen] = useState(false);
  const [selectedProductImages, setSelectedProductImages] = useState<{
    productId: string;
    productName: string;
    images: ProductImage[];
  }>({ productId: "", productName: "", images: [] });
  const [galleryRefreshKey, setGalleryRefreshKey] = useState(0);
  const [showMergeDialog, setShowMergeDialog] = useState(false);
  /** Delete refused (bills) → merge this product into another: picker, then Merge Products. */
  const [mergeIntoSource, setMergeIntoSource] = useState<MergeProductInfo | null>(null);
  const [mergePair, setMergePair] = useState<MergeProductInfo[] | null>(null);
  const [showHsnGstDialog, setShowHsnGstDialog] = useState(false);
  const [showSizeGroupDialog, setShowSizeGroupDialog] = useState(false);
  const [showBulkEditDialog, setShowBulkEditDialog] = useState(false);
  const [selectingAllMatching, setSelectingAllMatching] = useState(false);

  type ProductCatalogPage = { rows: ProductRow[]; totalCount: number };

  /** Optimistic status flip on the same `product-catalog` keys retained panes read. */
  const toggleProductStatus = useMutation({
    mutationFn: async (vars: {
      productId: string;
      newStatus: "active" | "inactive";
      productName: string;
    }) => {
      if (!currentOrganization?.id) throw new Error("No organization selected");
      const { error } = await supabase
        .from("products")
        .update({ status: vars.newStatus })
        .eq("id", vars.productId)
        .eq("organization_id", currentOrganization.id);
      if (error) throw error;
      return vars;
    },
    onMutate: async (vars) => {
      const orgId = currentOrganization?.id;
      if (!orgId) return { previous: [] as Array<[readonly unknown[], ProductCatalogPage | undefined]> };

      const catalogKey = ["product-catalog", orgId] as const;
      await queryClient.cancelQueries({ queryKey: catalogKey });

      const previous = queryClient.getQueriesData<ProductCatalogPage>({ queryKey: catalogKey });

      queryClient.setQueriesData<ProductCatalogPage>({ queryKey: catalogKey }, (old) => {
        if (!old?.rows) return old;
        return {
          ...old,
          rows: old.rows.map((row) =>
            row.product_id === vars.productId ? { ...row, status: vars.newStatus } : row,
          ),
        };
      });

      return { previous };
    },
    onError: (error, _vars, context) => {
      if (context?.previous) {
        for (const [key, data] of context.previous) {
          queryClient.setQueryData(key, data);
        }
      }
      // Global MutationCache already toasts 57014 — avoid a second conflicting toast.
      if (isStatementTimeout(error)) return;
      const offline =
        typeof navigator !== "undefined" && navigator.onLine === false;
      toast({
        title: "Couldn't save — change undone",
        description: offline
          ? "You're offline. Reconnect and try again."
          : error instanceof Error
            ? error.message
            : "Failed to update product status",
        variant: "destructive",
      });
    },
    onSuccess: (vars) => {
      toast({
        title: "Saved",
        description: `"${vars.productName}" marked as ${vars.newStatus}`,
      });
    },
    onSettled: () => {
      const orgId = currentOrganization?.id;
      if (!orgId) return;
      void queryClient.invalidateQueries({ queryKey: ["product-catalog", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["product-dashboard-stats", orgId] });
    },
  });

  // Stock import states
  const [showStockImportDialog, setShowStockImportDialog] = useState(false);
  const [stockImportFile, setStockImportFile] = useState<File | null>(null);
  const [stockImportPreview, setStockImportPreview] = useState<Array<{barcode: string; product_name: string; size: string; current_qty: number; new_qty: number; variant_id: string}>>([]);
  const [stockImporting, setStockImporting] = useState(false);
  const [stockImportProgress, setStockImportProgress] = useState({ done: 0, total: 0 });
  const stockImportFileRef = useRef<HTMLInputElement>(null);

  // Context menu for desktop right-click
  const isDesktop = useIsDesktop();
  const rowContextMenu = useContextMenu<ProductRow>();
  const pageContextMenu = useContextMenu<void>();

  // Get context menu items for product row
  const getProductContextMenuItems = (product: ProductRow): ContextMenuItem[] => {
    return [
      {
        label: "View Details",
        icon: Eye,
        onClick: () => toggleExpanded(product.product_id),
      },
      {
        label: "Edit Product",
        icon: Edit,
        onClick: () => navigate(`/product-entry/${product.product_id}`),
      },
      { label: "", separator: true, onClick: () => {} },
      {
        label: "Stock Report",
        icon: Package,
        onClick: () => navigate(`/stock-report?search=${encodeURIComponent(product.product_name)}`),
      },
      {
        label: "Stock History",
        icon: History,
        onClick: () => {
          setSelectedProductForHistory({
            id: product.product_id,
            name: product.product_name
          });
          setShowProductHistory(true);
        },
      },
      {
        label: "Adjust Stock",
        icon: Filter,
        onClick: () => navigate(`/stock-adjustment?productId=${product.product_id}`),
      },
      { label: "", separator: true, onClick: () => {} },
      {
        label: "Print Barcodes",
        icon: Barcode,
        onClick: async () => {
          const variants = product.variants.length > 0 ? product.variants : await fetchVariantsForProduct(product.product_id);
          const barcodeItems = variants.map(variant => ({
            sku_id: variant.variant_id,
            product_name: product.product_name,
            brand: product.brand || "",
            category: product.category || "",
            color: variant.color || product.color || "",
            style: product.style || "",
            size: variant.size,
            sale_price: variant.sale_price,
            mrp: variant.mrp,
            pur_price: variant.pur_price,
            barcode: variant.barcode,
            qty: variant.stock_qty,
            bill_number: "",
            supplier_code: "",
          }));
          navigate("/barcode-printing", { state: { purchaseItems: barcodeItems } });
        },
      },
      {
        label: "Add Purchase",
        icon: ShoppingCart,
        onClick: () => navigate(`/purchase-entry?productId=${product.product_id}`),
      },
      { label: "", separator: true, onClick: () => {} },
      {
        label: product.status === 'active' ? "Mark Inactive" : "Mark Active",
        icon: Ban,
        onClick: () => {
          if (toggleProductStatus.isPending) return;
          const newStatus = product.status === "active" ? "inactive" : "active";
          toggleProductStatus.mutate({
            productId: product.product_id,
            newStatus,
            productName: product.product_name,
          });
        },
      },
      ...(canDelete ? [{
        label: "Delete Product",
        icon: Trash2,
        onClick: () => {
          void runDeletePrecheck([product.product_id]);
        },
        destructive: true,
      }] : []),
    ];
  };

  // Get page-level context menu items
  const getPageContextMenuItems = (): ContextMenuItem[] => [
    {
      label: "POS Billing",
      icon: Home,
      onClick: () => navigate("/pos-sales"),
    },
    {
      label: "Stock Report",
      icon: Package,
      onClick: () => navigate("/stock-report"),
    },
    {
      label: "Size-wise Stock",
      icon: Filter,
      onClick: () => navigate("/item-wise-stock-report"),
    },
    { label: "", separator: true, onClick: () => {} },
    {
      label: "Add New Product",
      icon: Plus,
      onClick: () => navigate("/product-entry"),
    },
    {
      label: "Add Purchase",
      icon: ShoppingCart,
      onClick: () => navigate("/purchase-entry"),
    },
    {
      label: "Refresh List",
      icon: RefreshCw,
      onClick: () => fetchProductVariants(),
    },
  ];

  // Handle row right-click
  const handleRowContextMenu = (e: React.MouseEvent, product: ProductRow) => {
    if (!isDesktop) return;
    rowContextMenu.openMenu(e, product);
  };

  // Handle page right-click (empty area)
  const handlePageContextMenu = (e: React.MouseEvent) => {
    if (!isDesktop) return;
    const target = e.target as HTMLElement;
    if (target.closest('tr') || target.closest('button') || target.closest('a')) return;
    pageContextMenu.openMenu(e, undefined);
  };

  // Handle image gallery click to open viewer
  const handleImageClick = useCallback((images: ProductImage[], productId: string, productName: string) => {
    setSelectedProductImages({ productId, productName, images });
    setImageViewerOpen(true);
  }, []);

  // Handle add image click to open uploader
  const handleAddImageClick = useCallback((productId: string, productName: string, existingImages: ProductImage[]) => {
    setSelectedProductImages({ productId, productName, images: existingImages });
    setImageUploaderOpen(true);
  }, []);

  // Handle images updated - refresh gallery
  const handleImagesUpdated = useCallback(() => {
    setGalleryRefreshKey(prev => prev + 1);
  }, []);

  const defaultColumnSettings = {
    image: true,
    productName: true,
    category: true,
    brand: true,
    style: false,
    color: true,
    hsn: false,
    gst: false,
    purPrice: true,
    salePrice: true,
    mrp: false,
    status: true,
    totalQty: true,
    variants: true,
    productType: false,
    sizeGroup: false,
  };

  const { columnSettings: columnVisibility, updateColumnSetting, isLoading: settingsLoading } = 
    useDashboardColumnSettings("product_dashboard", defaultColumnSettings);

  const toggleColumnVisibility = (column: string) => {
    updateColumnSetting(column, !columnVisibility[column]);
  };

  const visibleColumnCount = Object.values(columnVisibility).filter(Boolean).length + 4; // +4 for expand, checkbox, sr.no, actions

  // Debounced search with proper useRef
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  
  useEffect(() => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => setDebouncedSearch(searchQuery), 300);
    return () => { if (searchTimerRef.current) clearTimeout(searchTimerRef.current); };
  }, [searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedCategory, selectedProductType, selectedSizeGroup, selectedStockLevel, minPrice, maxPrice, itemsPerPage]);

  // Variant cache for lazy loading (catalog RPC does not include variant rows)
  const [variantCache, setVariantCache] = useState<Record<string, ProductVariant[]>>({});
  const [variantsLoading, setVariantsLoading] = useState<Set<string>>(new Set());
  const variantCacheRef = useRef(variantCache);
  variantCacheRef.current = variantCache;

  const fetchVariantsForProduct = useCallback(async (productId: string) => {
    if (variantCacheRef.current[productId]) return variantCacheRef.current[productId];
    if (!currentOrganization?.id) return [];

    setVariantsLoading((prev) => new Set(prev).add(productId));
    try {
      let variantsQuery = supabase
        .from("product_variants")
        .select("id, size, color, barcode, pur_price, sale_price, mrp, stock_qty")
        .eq("organization_id", currentOrganization.id)
        .eq("product_id", productId)
        .is("deleted_at", null);
      // DC (No GST) hidden: DC barcodes left out of the expanded sizes (DC User: only DC).
      variantsQuery = filterVariantsForDcView(variantsQuery, dcView);
      const { data, error } = await variantsQuery.order("size");

      const variants: ProductVariant[] = error
        ? []
        : (data || []).map((v: any) => ({
            variant_id: v.id,
            size: v.size,
            color: v.color || "",
            barcode: v.barcode || "",
            pur_price: v.pur_price,
            sale_price: v.sale_price,
            mrp: v.mrp || 0,
            stock_qty: v.stock_qty,
          }));

      if (error) console.error("Variant fetch error:", error);

      setVariantCache((prev) => ({ ...prev, [productId]: variants }));
      return variants;
    } finally {
      setVariantsLoading((prev) => {
        const next = new Set(prev);
        next.delete(productId);
        return next;
      });
    }
  }, [currentOrganization?.id, dcView]);

  // Ctrl+Shift+H flips DC show / hide: expanded sizes are loaded again.
  const dcKey = dcViewKey(dcView);
  const lastDcKey = useRef(dcKey);
  useEffect(() => {
    if (lastDcKey.current === dcKey) return;
    lastDcKey.current = dcKey;
    variantCacheRef.current = {};
    setVariantCache({});
  }, [dcKey]);

  const rpcFilterKey = useMemo(
    () => ({
      debouncedSearch,
      selectedCategory,
      selectedProductType,
      selectedSizeGroup,
      selectedStockLevel,
      minPrice,
      maxPrice,
      ...(hideDc ? { hideDc: true } : {}),
      ...(onlyDc ? { onlyDc: true } : {}),
    }),
    [
      debouncedSearch,
      selectedCategory,
      selectedProductType,
      selectedSizeGroup,
      selectedStockLevel,
      minPrice,
      maxPrice,
      hideDc,
      onlyDc,
    ],
  );

  const buildRpcParams = useCallback(() => {
    const term = catalogSearchIlikeTerm(debouncedSearch);
    return {
      p_org_id: currentOrganization!.id,
      p_search: term,
      p_category: selectedCategory !== "all" ? selectedCategory : null,
      p_product_type: selectedProductType !== "all" ? selectedProductType : null,
      p_size_group_id: selectedSizeGroup !== "all" ? selectedSizeGroup : null,
      p_stock_level: selectedStockLevel !== "all" ? selectedStockLevel : null,
      p_min_price: minPrice ? parseFloat(minPrice) : null,
      p_max_price: maxPrice ? parseFloat(maxPrice) : null,
      ...(hideDc ? { p_hide_dc: true } : {}),
    };
  }, [
    hideDc,
    currentOrganization?.id,
    debouncedSearch,
    selectedCategory,
    selectedProductType,
    selectedSizeGroup,
    selectedStockLevel,
    minPrice,
    maxPrice,
  ]);

  const { data: sizeGroups = [] } = useSizeGroups();

  const PRODUCT_FILTER_OPTIONS_STALE_MS = 5 * 60 * 1000;

  const { data: filterOptions } = useQuery({
    queryKey: ["product-filter-options", currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization?.id) return { categories: [] as string[], productTypes: [] as string[] };

      const { data, error } = await supabase.rpc("get_product_filter_options", {
        p_org_id: currentOrganization.id,
      });
      if (error) throw error;

      const payload = (data ?? {}) as { categories?: string[]; product_types?: string[] };
      return {
        categories: payload.categories ?? [],
        productTypes: payload.product_types ?? [],
      };
    },
    enabled: !!currentOrganization?.id,
    staleTime: PRODUCT_FILTER_OPTIONS_STALE_MS,
    gcTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const categories = filterOptions?.categories ?? [];
  const productTypes = filterOptions?.productTypes ?? [];

  const {
    data: catalogData,
    isLoading: catalogLoading,
    isFetching: catalogFetching,
    isPlaceholderData: catalogIsPlaceholder,
    error: catalogError,
    refetch: refetchCatalog,
  } = useQuery({
    queryKey: [
      "product-catalog",
      currentOrganization?.id,
      currentPage,
      itemsPerPage,
      rpcFilterKey,
      lowStockThreshold,
    ],
    queryFn: async () => {
      if (!currentOrganization?.id) return { rows: [] as ProductRow[], totalCount: 0 };
      const params = { ...buildRpcParams(), p_page: currentPage, p_page_size: itemsPerPage };
      const searchTerm = normalizeProductSearchTerm(debouncedSearch);
      const barcodeLike = searchTerm.length >= 3 && looksLikeBarcodeSearch(searchTerm);

      const catalogRowPassesFilters = (
        row: { category: string; product_type: string; size_group_id: string; total_stock: number },
      ) => {
        if (selectedCategory !== "all" && row.category !== selectedCategory) return false;
        if (selectedProductType !== "all" && row.product_type !== selectedProductType) return false;
        if (selectedSizeGroup !== "all" && row.size_group_id !== selectedSizeGroup) return false;
        if (selectedStockLevel === "in_stock" && row.total_stock <= 0) return false;
        if (selectedStockLevel === "out_of_stock" && row.total_stock > 0) return false;
        if (selectedStockLevel === "low_stock") {
          if (row.total_stock < 1 || row.total_stock > lowStockThreshold) return false;
        }
        return true;
      };

      // Scanned/typed barcode: the exact variant lookup is indexed and returns in
      // milliseconds, while the catalog RPC scans every product's barcodes with
      // ilike (seconds on big catalogs). On an exact hit, show just that product.
      const exactBarcodeIds = barcodeLike && !minPrice && !maxPrice
        ? await fetchProductIdsByExactBarcode(currentOrganization.id, searchTerm, dcView)
        : [];
      if (exactBarcodeIds.length > 0) {
        const exactRows = (
          await fetchCatalogRowsForProductIds(currentOrganization.id, exactBarcodeIds, dcView)
        ).filter(catalogRowPassesFilters);
        return {
          rows: exactRows.map((row) => ({ ...row, variants: [] })),
          totalCount: exactRows.length,
        };
      }

      let { data, error } = await supabase.rpc("get_product_catalog_page", params);
      if (error && hideDc && isMissingDcHideSql(error)) {
        // Product Dashboard DC SQL not run yet: list everything rather than fail.
        const { p_hide_dc: _skip, ...withoutDc } = params as typeof params & { p_hide_dc?: boolean };
        ({ data, error } = await supabase.rpc("get_product_catalog_page", withoutDc));
      }
      if (error) throw error;

      const mapRpcRow = (p: any): ProductRow => ({
        product_id: p.product_id,
        product_name: p.product_name || "",
        product_type: p.product_type || "",
        category: p.category || "",
        brand: p.brand || "",
        style: p.style || "",
        color: p.color || "",
        image_url: p.image_url,
        hsn_code: p.hsn_code || "",
        gst_per: p.gst_per || 0,
        default_pur_price: Number(p.default_pur_price) || 0,
        default_sale_price: Number(p.default_sale_price) || 0,
        status: p.status || "active",
        size_group_id: p.size_group_id || "",
        user_cancelled_at: p.user_cancelled_at ?? null,
        variants: [],
        total_stock: displayProductDashboardStock(
          p.product_type,
          Number(p.total_stock) || 0,
        ),
        variant_count: Number(p.variant_count) || 0,
      });

      let rows: ProductRow[] = (data || []).map(mapRpcRow);

      const mergeSupplementalIds = async (productIds: string[]) => {
        const existingIds = new Set(rows.map((r) => r.product_id));
        const missingIds = productIds.filter((id) => !existingIds.has(id));
        if (missingIds.length === 0) return;

        const supplemental = await fetchCatalogRowsForProductIds(
          currentOrganization.id,
          missingIds,
          dcView,
        );
        for (const row of supplemental.filter(catalogRowPassesFilters)) {
          rows.push({
            ...row,
            variants: [],
          });
        }
      };

      // Barcode + slash/space name supplement so catalog matches Quick Stock
      if (searchTerm.length >= 3) {
        // Exact barcode already checked above (no hit), so only partial is left.
        const barcodeProductIds = await fetchProductIdsByPartialBarcode(
          currentOrganization.id,
          searchTerm,
          dcView,
        );
        await mergeSupplementalIds(barcodeProductIds);

        if (searchTerm.includes("/")) {
          const textProductIds = await fetchProductIdsByCatalogTextSearch(
            currentOrganization.id,
            searchTerm,
          );
          await mergeSupplementalIds(textProductIds);
        }

        // Exact barcode match: show matching product first
        if (looksLikeBarcodeSearch(searchTerm) && rows.length > 1) {
          const barcodeSet = new Set(barcodeProductIds);
          rows = [
            ...rows.filter((r) => barcodeSet.has(r.product_id)),
            ...rows.filter((r) => !barcodeSet.has(r.product_id)),
          ];
        }
      }

      let totalCount = 0;
      if (data && data.length > 0) {
        totalCount = Number((data as any)[0].total_count) || 0;
      } else if (currentPage === 1) {
        totalCount = rows.length;
      }
      if (currentPage === 1 && rows.length > totalCount) {
        totalCount = rows.length;
      }

      return { rows, totalCount };
    },
    enabled: !!currentOrganization?.id,
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
    staleTime: STALE_REFERENCE,
    retry: 1,
  });

  const {
    data: dashboardStats = EMPTY_DASHBOARD_STATS,
    isLoading: statsLoading,
    isFetching: statsFetching,
  } = useQuery({
    queryKey: ["product-dashboard-stats", currentOrganization?.id, rpcFilterKey],
    queryFn: async () => {
      if (!currentOrganization?.id) return EMPTY_DASHBOARD_STATS;
      const statsParams = buildRpcParams() as ReturnType<typeof buildRpcParams> & { p_hide_dc?: boolean };
      let { data, error } = await supabase.rpc("get_product_dashboard_stats", statsParams);
      if (error && hideDc && isMissingDcHideSql(error)) {
        const { p_hide_dc: _skip, ...withoutDc } = statsParams;
        ({ data, error } = await supabase.rpc("get_product_dashboard_stats", withoutDc));
      }
      if (error) {
        console.warn("get_product_dashboard_stats RPC failed:", error.message);
        return EMPTY_DASHBOARD_STATS;
      }
      // RPC already zeros service virtual stock (see get_product_dashboard_stats).
      // Do not re-subtract client-side — that double-floors on-hand qty to 0.
      const s = (data || {}) as Record<string, number>;
      return {
        total_items: s.total_items || 0,
        total_stock_qty: s.total_stock_qty || 0,
        purchase_value: s.purchase_value || 0,
        sale_value: s.sale_value || 0,
      };
    },
    enabled: !!currentOrganization?.id,
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
    staleTime: STALE_REFERENCE,
  });

  const productRows = catalogData?.rows ?? [];
  const pageProductIds = useMemo(
    () => productRows.map((row) => row.product_id),
    [productRows],
  );
  const { data: variantColorLabels = EMPTY_COLOR_LABELS, isFetched: colorLabelsFetched } = useQuery({
    queryKey: ["product-dashboard-color-labels", currentOrganization?.id, pageProductIds],
    queryFn: async () => {
      const orgId = currentOrganization?.id;
      if (!orgId || pageProductIds.length === 0) return EMPTY_COLOR_LABELS;
      // Up to 100 products a page; their sizes can pass the 1,000-row reply cap, which
      // silently left some products with no colour. Batched + paged.
      const data = await fetchInIdBatches<{ product_id: string | null; color: string | null }>(
        pageProductIds,
        (batch) =>
          supabase
            .from("product_variants")
            .select("product_id, color")
            .eq("organization_id", orgId)
            .in("product_id", batch)
            .is("deleted_at", null)
            .order("id"),
      );
      const grouped: Record<string, string[]> = {};
      for (const variant of data || []) {
        const id = String(variant.product_id || "");
        if (!id) continue;
        if (!grouped[id]) grouped[id] = [];
        grouped[id].push(variant.color || "");
      }
      const labels: Record<string, string[]> = {};
      for (const [id, colors] of Object.entries(grouped)) {
        labels[id] = distinctColorLabels(colors);
      }
      return labels;
    },
    enabled: !!currentOrganization?.id && pageProductIds.length > 0,
    staleTime: STALE_REFERENCE,
  });
  const displayRows = useMemo(
    () =>
      productRows.map((row) => ({
        ...row,
        variants: variantCache[row.product_id] ?? row.variants,
      })),
    [productRows, variantCache],
  );
  const totalCount = catalogData?.totalCount ?? 0;
  const loading = catalogLoading && productRows.length === 0;
  const isRefetching = catalogFetching && productRows.length > 0;
  // keepPreviousData shows the old list while a new search/filter loads; flag
  // it so the old "3,335 results" page is not mistaken for the search result.
  const showingStaleCatalog = catalogIsPlaceholder && catalogFetching;
  const searchPending =
    !!searchQuery.trim() &&
    (normalizeProductSearchTerm(searchQuery) !== normalizeProductSearchTerm(debouncedSearch) ||
      showingStaleCatalog);

  useNavPerfQueryWatch("product-catalog", PERF_PATH, {
    isLoading: catalogLoading,
    isFetching: catalogFetching,
    rowCount: productRows.length,
    blockedUi: loading,
  });
  useNavPerfQueryWatch("product-stats", PERF_PATH, {
    isLoading: statsLoading,
    isFetching: statsFetching,
  });

  useEffect(() => {
    if (!catalogError) {
      setFetchError(null);
      return;
    }
    // A disk-restored catalog page refetched before this screen subscribed —
    // not a real failure. Load it through this screen's queryFn instead of
    // showing "Missing queryFn: [product-catalog, …]".
    if (isMissingQueryFnError(catalogError)) {
      setFetchError(null);
      void refetchCatalog();
      return;
    }
    const message =
      catalogError instanceof Error ? catalogError.message : "Failed to load products";
    setFetchError(message);
    toast({
      title: "Error",
      description: message,
      variant: "destructive",
    });
  }, [catalogError, refetchCatalog, toast]);

  // Barcode search: auto-expand single product so the matching variant row is visible
  const barcodeAutoExpandRef = useRef<string | null>(null);
  useEffect(() => {
    const term = normalizeProductSearchTerm(debouncedSearch);
    if (!term || !looksLikeBarcodeSearch(term) || productRows.length !== 1) {
      if (!term) barcodeAutoExpandRef.current = null;
      return;
    }
    const productId = productRows[0].product_id;
    const key = `${term}:${productId}`;
    if (barcodeAutoExpandRef.current === key) return;
    barcodeAutoExpandRef.current = key;
    setExpandedRows((prev) => new Set(prev).add(productId));
    void fetchVariantsForProduct(productId);
  }, [debouncedSearch, productRows, fetchVariantsForProduct]);

  const refreshProductDashboard = useCallback(async () => {
    await invalidateProductDashboardQueries(queryClient, currentOrganization?.id);
  }, [queryClient, currentOrganization?.id]);

  const fetchProductVariants = refreshProductDashboard;

  const toggleExpanded = async (productId: string) => {
    const shouldExpand = !expandedRows.has(productId);
    setExpandedRows(prev => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
    if (shouldExpand && !(productId in variantCacheRef.current)) {
      void fetchVariantsForProduct(productId);
    }
  };

  const clearAllFilters = () => {
    setSelectedCategory("all");
    setSelectedProductType("all");
    setSelectedSizeGroup("all");
    setSelectedStockLevel(DEFAULT_STOCK_LEVEL);
    setMinPrice("");
    setMaxPrice("");
    setSearchQuery("");
    clearPersistedFilters();
  };

  /**
   * Put the selected products on the website list, switched off. The owner then checks
   * photo, price and section in Website → Catalogue and switches each one on to publish.
   */
  const sendSelectedToWebsite = async () => {
    const orgId = currentOrganization?.id;
    if (!orgId || selectedProducts.size === 0) return;
    const priceById = new Map(productRows.map((p) => [p.product_id, p.default_sale_price]));
    setSendingToWebsite(true);
    try {
      const { added, already } = await sendProductsToWebsite(
        orgId,
        Array.from(selectedProducts).map((product_id) => ({
          product_id,
          default_sale_price: priceById.get(product_id) ?? null,
        })),
      );
      void queryClient.invalidateQueries({ queryKey: ["website_products", orgId] });
      const skipped = already > 0 ? ` ${already} already on the website.` : "";
      toast({
        title: added > 0 ? `${added} product(s) sent to the website` : "Already on the website",
        description:
          added > 0
            ? `They are not live yet. Open Website → Catalogue, check them and switch each one on to publish.${skipped}`
            : "Every selected product is already in Website → Catalogue.",
        action: (
          <ToastAction altText="Open Website catalogue" onClick={() => navigate("/website")}>
            Open Website
          </ToastAction>
        ),
      });
      if (added > 0) setSelectedProducts(new Set());
    } catch (err) {
      toast({
        title: "Could not send to the website",
        description: err instanceof Error ? err.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSendingToWebsite(false);
    }
  };

  const toggleSelectAll = () => {
    if (selectedProducts.size === paginatedRows.length) {
      setSelectedProducts(new Set());
    } else {
      setSelectedProducts(new Set(paginatedRows.map(p => p.product_id)));
    }
  };

  /** Every product the list's search and filters find, not only this page (500 per request). */
  const selectAllMatching = async () => {
    if (!currentOrganization?.id) return;
    setSelectingAllMatching(true);
    try {
      const ids = new Set<string>(selectedProducts);
      const PAGE = 500;
      const MAX = 20000;
      for (let page = 1; page <= Math.ceil(Math.min(totalCount, MAX) / PAGE); page++) {
        const params = { ...buildRpcParams(), p_page: page, p_page_size: PAGE };
        let { data, error } = await supabase.rpc("get_product_catalog_page", params);
        if (error && hideDc && isMissingDcHideSql(error)) {
          const { p_hide_dc: _skip, ...withoutDc } = params as typeof params & { p_hide_dc?: boolean };
          ({ data, error } = await supabase.rpc("get_product_catalog_page", withoutDc));
        }
        if (error) throw error;
        const rows = (data || []) as Array<{ product_id: string }>;
        for (const r of rows) if (r.product_id) ids.add(r.product_id);
        if (rows.length < PAGE) break;
      }
      setSelectedProducts(ids);
      toast({
        title: `${ids.size.toLocaleString("en-IN")} products selected`,
        description: totalCount > MAX ? `Only the first ${MAX.toLocaleString("en-IN")} can be selected at once.` : undefined,
      });
    } catch (e) {
      toast({ title: "Could not select all", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally {
      setSelectingAllMatching(false);
    }
  };

  const toggleSelectProduct = (productId: string) => {
    const newSelected = new Set(selectedProducts);
    if (newSelected.has(productId)) {
      newSelected.delete(productId);
    } else {
      newSelected.add(productId);
    }
    setSelectedProducts(newSelected);
  };

  const { getProductRelationDetails } = useProductProtection();

  const runDeletePrecheck = useCallback(
    async (productIds: string[]) => {
      if (productIds.length === 0) return;
      if (!canDelete) {
        toast({
          title: "Permission Denied",
          description:
            "You don't have permission to delete products. Ask admin to enable 'Delete Records' in User Rights.",
          variant: "destructive",
        });
        return;
      }

      const productsWithTransactions: Array<{
        id: string;
        name: string;
        relations: Array<{ type: string; count: number; samples: string[] }>;
      }> = [];

      for (const productId of productIds) {
        const product = productRows.find((p) => p.product_id === productId);
        const result = await getProductRelationDetails(productId);
        if (result.hasTransactions) {
          productsWithTransactions.push({
            id: productId,
            name: product?.product_name || "Unknown",
            relations: result.relations,
          });
        }
      }

      if (productsWithTransactions.length > 0) {
        const first = productsWithTransactions[0];
        setRelationDialog({
          open: true,
          productName:
            first.name +
            (productsWithTransactions.length > 1
              ? ` (and ${productsWithTransactions.length - 1} more with transactions)`
              : ""),
          productId: first.id,
          relations: first.relations,
          stockOnHand: [],
        });
        return;
      }

      const withStock = collectProductsWithBlockingStock(productRows, productIds, isServiceProduct);
      if (withStock.length > 0) {
        setRelationDialog({
          open: true,
          productName:
            withStock.length === 1
              ? withStock[0].product_name
              : `${withStock.length} products with stock`,
          productId: withStock.length === 1 ? withStock[0].product_id : "",
          relations: [],
          stockOnHand: withStock.map((p) => ({ name: p.product_name, stock: p.total_stock })),
        });
        return;
      }

      setSelectedProducts(new Set(productIds));
      setShowBulkDeleteDialog(true);
    },
    [canDelete, getProductRelationDetails, productRows, toast],
  );

  const handleBulkDelete = async () => {
    if (!canDelete) {
      toast({
        title: "Permission Denied",
        description: "You don't have permission to delete products. Ask admin to enable 'Delete Records' in User Rights.",
        variant: "destructive",
      });
      setShowBulkDeleteDialog(false);
      return;
    }
    const orgId = currentOrganization?.id;
    if (!orgId) {
      toast({ title: "Error", description: "Organization not loaded.", variant: "destructive" });
      return;
    }

    setIsDeleting(true);
    try {
      const productsToDelete = Array.from(selectedProducts);
      const result = await softDeleteOrphanedProducts(orgId, productsToDelete);

      if (result.deleted_count > 0) {
        toast({
          title: "Moved to Recycle Bin",
          description: `${result.deleted_count} product(s) and their variants were soft-deleted. Restore from Recycle Bin if needed.`,
        });
      }

      if (result.skipped.length > 0) {
        const notOrphan = result.skipped.filter((s) => s.reason === "not_orphan").length;
        toast({
          title: result.deleted_count > 0 ? "Some items skipped" : "Nothing deleted",
          description:
            notOrphan > 0
              ? `${result.skipped.length} product(s) still have stock or live transactions. Refresh and review.`
              : `${result.skipped.length} product(s) could not be deleted.`,
          variant: result.deleted_count > 0 ? "default" : "destructive",
        });
        if (result.deleted_count === 0 && notOrphan > 0) {
          await runDeletePrecheck(productsToDelete);
        }
      }

      setSelectedProducts(new Set());
      setShowBulkDeleteDialog(false);
      await invalidateProductDashboardQueries(queryClient, orgId);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Failed to delete products";
      toast({
        title: "Error",
        description: message,
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleMarkProductInactive = () => {
    if (!relationDialog.productId || toggleProductStatus.isPending) return;
    setIsMarkingInactive(true);
    toggleProductStatus.mutate(
      {
        productId: relationDialog.productId,
        newStatus: "inactive",
        productName: relationDialog.productName,
      },
      {
        onSettled: () => {
          setIsMarkingInactive(false);
          setRelationDialog({
            open: false,
            productName: "",
            productId: "",
            relations: [],
            stockOnHand: [],
          });
          setSelectedProducts(new Set());
        },
      },
    );
  };

  const handlePageSizeChange = (value: string) => {
    setItemsPerPage(Number(value));
    setCurrentPage(1);
  };

  const handleNextPage = () => {
    if (currentPage < totalPages) {
      setCurrentPage(currentPage + 1);
    }
  };

  const handlePreviousPage = () => {
    if (currentPage > 1) {
      setCurrentPage(currentPage - 1);
    }
  };

  const handleExportToExcel = async () => {
    try {
      // Prepare data for export - flatten products with variants
      const exportData = productRows.flatMap((product) => 
        product.variants.map((variant) => {
          const row: Record<string, string | number> = {
            "Product Name": product.product_name,
          };
          if (showCategoryField) row[fieldLabels.category] = product.category;
          if (showBrandField) row[fieldLabels.brand] = product.brand;
          if (showStyleField) row[fieldLabels.style] = product.style;
          if (showColorField) row[fieldLabels.color] = product.color;
          if (showHsnField) row[fieldLabels.hsn_code] = product.hsn_code;
          row["GST %"] = product.gst_per;
          row["Default Pur Price"] = product.default_pur_price;
          row["Default Sale Price"] = product.default_sale_price;
          row["Status"] = product.status;
          row["Size"] = variant.size;
          row["Barcode"] = variant.barcode;
          row["Purchase Price"] = variant.pur_price;
          row["Sale Price"] = variant.sale_price;
          row["Stock Qty"] = displayVariantDashboardStock(product.product_type, variant.stock_qty);
          return row;
        })
      );

      // Create worksheet
      const XLSX = await loadXlsx();
      const ws = XLSX.utils.json_to_sheet(exportData);

      // Create workbook
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Products");

      // Generate file name with current date
      const fileName = `Products_Export_${new Date().toISOString().split('T')[0]}.xlsx`;

      // Save file
      XLSX.writeFile(wb, fileName);

      toast({
        title: "Success",
        description: `Exported ${exportData.length} product variants to Excel`,
      });
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to export data",
        variant: "destructive",
      });
    }
  };

  // === Stock Import Functions ===
  /**
   * Every live size of the shop (not only the dashboard page on screen): the template and the
   * barcode lookup used the page's rows, so the rest of a shop's file was skipped.
   */
  type ShopStockVariant = {
    id: string;
    barcode: string | null;
    size: string | null;
    stock_qty: number | null;
    products: { product_name: string | null; color: string | null; product_type: string | null } | null;
  };
  const fetchShopStockVariants = async (): Promise<ShopStockVariant[]> => {
    if (!currentOrganization?.id) return [];
    const orgId = currentOrganization.id;
    return fetchAllRows<ShopStockVariant>(() =>
      supabase
        .from("product_variants")
        .select("id, barcode, size, stock_qty, products!inner(product_name, color, product_type, deleted_at)")
        .eq("organization_id", orgId)
        .is("deleted_at", null)
        .is("products.deleted_at", null)
        .order("id") as never,
    );
  };

  const handleExportStockTemplate = async () => {
    let variants: ShopStockVariant[];
    try {
      variants = await fetchShopStockVariants();
    } catch (err: any) {
      toast({ title: "Could not read the products", description: err?.message, variant: "destructive" });
      return;
    }
    const exportData = variants
      .map((v) => ({
        "Barcode": v.barcode || "",
        "Product Name": v.products?.product_name || "",
        "Size": v.size || "",
        "Color": v.products?.color || "",
        "Current Stock Qty": displayVariantDashboardStock(v.products?.product_type, Number(v.stock_qty) || 0),
        "New Stock Qty": displayVariantDashboardStock(v.products?.product_type, Number(v.stock_qty) || 0),
      }))
      .sort((a, b) => a["Product Name"].localeCompare(b["Product Name"]) || a["Size"].localeCompare(b["Size"]));
    const XLSX = await loadXlsx();
    const ws = XLSX.utils.json_to_sheet(exportData);
    ws['!cols'] = [{ wch: 15 }, { wch: 30 }, { wch: 10 }, { wch: 12 }, { wch: 16 }, { wch: 16 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Stock Update");
    XLSX.writeFile(wb, `Stock_Update_Template_${new Date().toISOString().split('T')[0]}.xlsx`);
    toast({ title: "Template exported", description: `${exportData.length} sizes. Fill 'New Stock Qty' column and import back.` });
  };

  const handleStockImportFile = async (file: File) => {
    setStockImportFile(file);
    try {
      const buffer = await file.arrayBuffer();
      const XLSX = await loadXlsx();
      const wb = XLSX.read(buffer, { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(ws, { defval: "" });

      const barcodeMap = new Map<string, ClosingStockVariant>();
      for (const v of await fetchShopStockVariants()) {
        const barcode = (v.barcode || "").toString().trim();
        if (!barcode || barcodeMap.has(barcode)) continue;
        barcodeMap.set(barcode, {
          variant_id: v.id,
          barcode,
          product_name: v.products?.product_name || "",
          size: v.size || "",
          current_qty: Number(v.stock_qty) || 0,
        });
      }

      const { preview, notFound, barcodeColumn, qtyColumn } = buildClosingStockPreview(rows, barcodeMap);
      setStockImportPreview(preview);
      if (!barcodeColumn || !qtyColumn) {
        toast({
          title: "Columns not found",
          description: "The file needs a 'Barcode' column and a stock column ('New Stock Qty', 'Stock Qty', 'Closing Stock' or 'Qty').",
          variant: "destructive",
        });
      } else if (preview.length === 0) {
        toast({
          title: "No changes found",
          description: `All stock quantities match the software${notFound > 0 ? `; ${notFound} barcodes are not in the software` : ""}.`,
        });
      } else if (notFound > 0) {
        toast({ title: `${notFound} barcodes not found`, description: "Those rows are not in the software and were left out." });
      }
    } catch (err: any) {
      toast({ title: "Parse error", description: err.message, variant: "destructive" });
    }
  };

  const handleApplyStockImport = async () => {
    if (stockImportPreview.length === 0 || !currentOrganization?.id) return;
    setStockImporting(true);
    setStockImportProgress({ done: 0, total: stockImportPreview.length });

    const CHUNK = 50;
    let done = 0;
    let errors = 0;

    try {
      for (let i = 0; i < stockImportPreview.length; i += CHUNK) {
        const chunk = stockImportPreview.slice(i, i + CHUNK);
        await Promise.all(chunk.map(async item => {
          // Stock and opening are set to the counted figure; the movement records the real
          // difference from the stock at that moment (it used the figure read when the file
          // was loaded, and was not checked).
          try {
            await adjustVariantStock({
              organizationId: currentOrganization.id,
              variantId: item.variant_id,
              setTo: item.new_qty,
              notes: "Closing stock import",
            });
          } catch (importErr) {
            console.error("Closing stock import failed for", item.barcode, importErr);
            errors++;
            return;
          }
          done++;
        }));
        setStockImportProgress({ done: Math.min(i + CHUNK, stockImportPreview.length), total: stockImportPreview.length });
      }

      toast({
        title: "Stock updated",
        description: `${done} variants updated${errors > 0 ? `, ${errors} errors` : ""}.`,
      });

      setShowStockImportDialog(false);
      setStockImportPreview([]);
      setStockImportFile(null);
      window.location.reload();
    } catch (err: any) {
      toast({ title: "Import failed", description: err.message, variant: "destructive" });
    } finally {
      setStockImporting(false);
    }
  };

  const hasActiveFilters =
    selectedCategory !== "all" || 
    selectedProductType !== "all" ||
    selectedSizeGroup !== "all" || 
    selectedStockLevel !== "all" || 
    minPrice !== "" || 
    maxPrice !== "" ||
    searchQuery !== "";

  // Server-side handles all filtering; merge lazy-loaded variants from cache for display
  const filteredRows = displayRows;

  // Pagination is server-side; totalCount from RPC
  const totalPages = Math.max(1, Math.ceil(totalCount / itemsPerPage));
  const startIndex = (currentPage - 1) * itemsPerPage;
  const paginatedRows = filteredRows;

  // ---- ERPTable columns ----
  const productColumns = useMemo<ColumnDef<ProductRow, any>[]>(() => {
    const cols: ColumnDef<ProductRow, any>[] = [
      {
        id: "select",
        header: () => (
          <Checkbox
            checked={selectedProducts.size === paginatedRows.length && paginatedRows.length > 0}
            onCheckedChange={toggleSelectAll}
          />
        ),
        cell: ({ row }) => (
          <div onClick={(e) => e.stopPropagation()}>
            <Checkbox
              checked={selectedProducts.has(row.original.product_id)}
              onCheckedChange={() => toggleSelectProduct(row.original.product_id)}
            />
          </div>
        ),
        size: 40,
      },
      {
        id: "srno",
        header: "Sr.",
        cell: ({ row }) => <span className="font-medium tabular-nums text-muted-foreground">{startIndex + row.index + 1}</span>,
        size: 56,
      },
    ];

    if (columnVisibility.image) {
      cols.push({
        id: "image",
        header: "Image",
        cell: ({ row }) => (
          <div onClick={(e) => e.stopPropagation()}>
            <ProductImageGallery
              key={`${row.original.product_id}-${galleryRefreshKey}`}
              productId={row.original.product_id}
              productName={row.original.product_name}
              fallbackImageUrl={row.original.image_url}
              onImageClick={handleImageClick}
              onAddClick={handleAddImageClick}
            />
          </div>
        ),
        size: 88,
      });
    }

    if (columnVisibility.productName) {
      cols.push({
        accessorKey: "product_name",
        header: "Name",
        cell: ({ row }) => (
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="cursor-pointer text-blue-600 hover:text-blue-800 hover:underline font-semibold truncate"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedProductForHistory({ id: row.original.product_id, name: row.original.product_name });
                setShowProductHistory(true);
              }}
            >
              {row.original.product_name}
            </span>
            {row.original.user_cancelled_at && (
              <Badge
                className="bg-red-100 text-red-700 border-red-200 dark:bg-red-900 dark:text-red-300 text-[11px] px-1.5 py-0 h-5 shrink-0"
                title="Added in Purchase Entry but removed before saving the bill"
              >
                User Cancelled
              </Badge>
            )}
            {row.original.total_stock === 0 && !isServiceProduct(row.original.product_type) && (
              <Badge className="bg-red-100 text-red-700 border-red-200 dark:bg-red-900 dark:text-red-300 text-[11px] px-1.5 py-0 h-5 shrink-0">
                No Stock
              </Badge>
            )}
          </div>
        ),
        size: 260,
      });
    }

    if (columnVisibility.productType && columnHasVisibleValue(paginatedRows, (row) => row.product_type)) cols.push({ accessorKey: "product_type", header: "Product Type", cell: ({ getValue }) => <span className="text-slate-700">{getValue() || "—"}</span>, size: 130 });
    if (columnVisibility.category && showCategoryField && columnHasVisibleValue(paginatedRows, (row) => row.category)) cols.push({ accessorKey: "category", header: fieldLabels.category, cell: ({ getValue }) => <span className="text-slate-700">{getValue() || "—"}</span>, size: 130 });
    if (columnVisibility.brand && showBrandField && columnHasVisibleValue(paginatedRows, (row) => row.brand)) cols.push({ accessorKey: "brand", header: fieldLabels.brand, cell: ({ getValue }) => <span className="text-slate-700">{getValue() || "—"}</span>, size: 130 });
    if (columnVisibility.style && showStyleField && columnHasVisibleValue(paginatedRows, (row) => row.style)) cols.push({ accessorKey: "style", header: fieldLabels.style, cell: ({ getValue }) => getValue() || "—", size: 110 });
    if (columnVisibility.color && showColorField && (paginatedRows.length === 0 || !colorLabelsFetched || paginatedRows.some((row) => {
      const fromVariants = row.variants.length ? distinctColorLabels(row.variants.map((variant) => variant.color)) : [];
      const labels = fromVariants.length ? fromVariants : (variantColorLabels[row.product_id] ?? distinctColorLabels([row.color]));
      return labels.length > 0;
    }))) cols.push({
      id: "color",
      header: fieldLabels.color,
      cell: ({ row }) => {
        const fromVariants = row.original.variants.length
          ? distinctColorLabels(row.original.variants.map((variant) => variant.color))
          : [];
        const labels = fromVariants.length
          ? fromVariants
          : (variantColorLabels[row.original.product_id] ?? distinctColorLabels([row.original.color]));
        return <ColorLabelRow labels={labels} />;
      },
      size: 220,
    });
    if (columnVisibility.sizeGroup && columnHasVisibleValue(paginatedRows, (row) => sizeGroups.find((group) => group.id === row.size_group_id)?.group_name)) cols.push({
      id: "sizeGroup",
      header: "Size Group",
      cell: ({ row }) => {
        const name = sizeGroups.find((group) => group.id === row.original.size_group_id)?.group_name;
        return <span className="text-slate-700">{name || "—"}</span>;
      },
      size: 140,
    });
    if (columnVisibility.hsn && showHsnField && columnHasVisibleValue(paginatedRows, (row) => row.hsn_code)) cols.push({ accessorKey: "hsn_code", header: fieldLabels.hsn_code, cell: ({ getValue }) => <span>{getValue() || "—"}</span>, size: 100 });
    if (columnVisibility.gst && columnHasVisibleValue(paginatedRows, (row) => (row.gst_per ? row.gst_per : ""))) cols.push({ accessorKey: "gst_per", header: "GST%", cell: ({ getValue }) => <span className="text-right block tabular-nums">{getValue()}%</span>, size: 80 });
    if (columnVisibility.purPrice) cols.push({ accessorKey: "default_pur_price", header: "Pur Price", cell: ({ getValue }) => <span className="text-right block text-orange-700 dark:text-orange-400 font-semibold tabular-nums">₹{(getValue() as number).toFixed(2)}</span>, size: 120 });
    if (columnVisibility.salePrice) cols.push({ accessorKey: "default_sale_price", header: "Selling Price", cell: ({ getValue }) => <span className="text-right block text-emerald-700 dark:text-emerald-400 font-semibold tabular-nums">₹{(getValue() as number).toFixed(2)}</span>, size: 120 });
    if (columnVisibility.mrp && showMrp && (paginatedRows.length === 0 || paginatedRows.some((row) => row.variants.some((variant) => variant.mrp > 0)) || paginatedRows.some((row) => (row.variant_count ?? 0) > 0 && row.variants.length === 0))) cols.push({
      id: "mrp",
      header: "MRP",
      cell: ({ row }) => {
        const prices = [...new Set(row.original.variants.map((variant) => variant.mrp).filter((price) => price > 0))];
        if (prices.length === 0) return <span className="block text-right text-slate-400">—</span>;
        const label = prices.length === 1
          ? `₹${prices[0].toFixed(2)}`
          : `₹${Math.min(...prices).toFixed(2)}–${Math.max(...prices).toFixed(2)}`;
        return <span className="block text-right tabular-nums">{label}</span>;
      },
      size: 120,
    });
    if (columnVisibility.status) cols.push({ accessorKey: "status", header: "Status", cell: ({ getValue }) => { const status = getValue() as string; const isActive = status === "active"; return (<Badge className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide", isActive ? "bg-emerald-500 text-white border-0 hover:bg-emerald-500" : "bg-slate-200 text-slate-600 border-0")}>{isActive ? "Active" : status || "Inactive"}</Badge>); }, size: 100 });
    if (columnVisibility.totalQty) cols.push({ accessorKey: "total_stock", header: "Qty", cell: ({ row, getValue }) => { const qty = getValue() as number; const isService = isServiceProduct(row.original.product_type); return (<span className={`text-right block font-bold tabular-nums text-base ${isService ? "text-slate-600" : qty === 0 ? 'text-red-500' : qty <= 5 ? 'text-orange-500' : 'text-foreground'}`}>{qty}</span>); }, size: 95 });
    if (columnVisibility.variants) cols.push({ id: "variants", header: "Variants", cell: ({ row }) => (<Badge className="bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-900 dark:text-sky-200 font-semibold tabular-nums">{row.original.variant_count || row.original.variants.length}</Badge>), size: 90 });

    cols.push({
      id: "actions",
      header: "",
      cell: ({ row }) => (
        <div onClick={(e) => e.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => navigate(`/product-entry?id=${row.original.product_id}`)}>
                Edit Product
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() =>
                  setExtraBarcodesFor({
                    productId: row.original.product_id,
                    productName: String(row.original.product_name ?? ""),
                  })
                }
              >
                Extra barcodes
              </DropdownMenuItem>
              <DropdownMenuItem
                className="text-destructive"
                onClick={() => {
                  void runDeletePrecheck([row.original.product_id]);
                }}
              >
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
      size: 60,
    });

    return cols;
  }, [
    columnVisibility,
    selectedProducts,
    paginatedRows,
    startIndex,
    galleryRefreshKey,
    showMrp,
    showCategoryField,
    showBrandField,
    showStyleField,
    showColorField,
    showHsnField,
    fieldLabels.category,
    fieldLabels.brand,
    fieldLabels.style,
    fieldLabels.color,
    fieldLabels.hsn_code,
    variantColorLabels,
    colorLabelsFetched,
    sizeGroups,
    runDeletePrecheck,
  ]);

  const renderProductSubRow = useCallback((row: ProductRow) => {
    const variantsLoaded = row.product_id in variantCache;
    const isLoadingVariants =
      variantsLoading.has(row.product_id) ||
      (!variantsLoaded && (row.variant_count ?? 0) > 0);

    if (isLoadingVariants) {
      return (
        <div className="p-4 flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span className="text-sm">Loading variants...</span>
        </div>
      );
    }

    if (row.variants.length === 0) {
      return (
        <div className="p-4 text-sm text-muted-foreground">
          No variants found for this product.
        </div>
      );
    }
    
    // Compute duplicate barcodes within all productRows
    const barcodeCount = new Map<string, number>();
    filteredRows.forEach(pr => {
      pr.variants.forEach(v => {
        if (v.barcode && v.barcode.length > 6) {
          barcodeCount.set(v.barcode, (barcodeCount.get(v.barcode) || 0) + 1);
        }
      });
    });

    const term = normalizeProductSearchTerm(debouncedSearch);
    const variants = [...row.variants].sort((a, b) => {
      if (!term) return 0;
      const aHit =
        a.barcode === term ||
        (a.barcode?.toLowerCase().includes(term.toLowerCase()) ?? false);
      const bHit =
        b.barcode === term ||
        (b.barcode?.toLowerCase().includes(term.toLowerCase()) ?? false);
      if (aHit && !bHit) return -1;
      if (!aHit && bHit) return 1;
      return 0;
    });

    return (
      <div className="p-4 bg-slate-50/80">
        <h4 className="font-semibold text-base mb-3 text-slate-700">Product Variants Details</h4>
        <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
          <Table>
            <TableHeader>
              <TableRow className="bg-slate-800 hover:bg-slate-800">
                <TableHead className="text-white text-sm font-semibold h-11">Size</TableHead>
                <TableHead className="text-white text-sm font-semibold h-11">Barcode</TableHead>
                {showColorField && (
                  <TableHead className="text-white text-sm font-semibold h-11">{fieldLabels.color}</TableHead>
                )}
                <TableHead className="text-white text-sm font-semibold h-11 text-right">Purchase Price</TableHead>
                <TableHead className="text-white text-sm font-semibold h-11 text-right">Selling Price</TableHead>
                {showMrp && <TableHead className="text-white text-sm font-semibold h-11 text-right">MRP</TableHead>}
                <TableHead className="text-white text-sm font-semibold h-11 text-right">Remain Qty</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {variants.map((variant, vIdx) => {
                const isBarcodeHit =
                  !!term &&
                  !!variant.barcode &&
                  (variant.barcode === term ||
                    variant.barcode.toLowerCase().includes(term.toLowerCase()));
                return (
                <TableRow
                  key={variant.variant_id}
                  className={cn(
                    "h-11",
                    vIdx % 2 === 1 && "bg-slate-50/80",
                    isBarcodeHit && "bg-primary/10 ring-1 ring-inset ring-primary/25",
                  )}
                >
                  <TableCell className="text-base font-medium py-2.5">{variant.size}</TableCell>
                  <TableCell className="py-2.5">
                    <span className={cn("font-mono text-sm", isBarcodeHit && "font-semibold text-primary")}>
                      {variant.barcode || "—"}
                    </span>
                    {variant.barcode && variant.barcode.length > 6 && (barcodeCount.get(variant.barcode) || 0) > 1 && (
                      <div className="flex items-start gap-1.5 mt-1 text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded px-2 py-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>Duplicate barcode — used by {barcodeCount.get(variant.barcode)! - 1} other variant(s)</span>
                      </div>
                    )}
                  </TableCell>
                  {showColorField && (
                    <TableCell className="py-2.5 align-middle">
                      <ColorLabelRow labels={distinctColorLabels([variant.color || row.color])} />
                    </TableCell>
                  )}
                  <TableCell className="text-right text-base tabular-nums py-2.5">₹{variant.pur_price.toFixed(2)}</TableCell>
                  <TableCell className="text-right text-base tabular-nums py-2.5">₹{variant.sale_price.toFixed(2)}</TableCell>
                  {showMrp && <TableCell className="text-right text-base tabular-nums py-2.5">₹{variant.mrp.toFixed(2)}</TableCell>}
                  <TableCell className="text-right text-base font-bold tabular-nums py-2.5">
                    {displayVariantDashboardStock(row.product_type, variant.stock_qty)}
                  </TableCell>
                </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </div>
    );
  }, [showMrp, showColorField, fieldLabels.color, filteredRows, variantCache, variantsLoading, debouncedSearch]);

  const totalStockQty = dashboardStats.total_stock_qty;
  const totalItems = dashboardStats.total_items;
  const totalPurchaseValue = dashboardStats.purchase_value;
  const totalSaleValue = dashboardStats.sale_value;

  const productColumnOptions = [
    { key: "image", label: "Image" },
    { key: "productName", label: "Name" },
    { key: "productType", label: "Product Type" },
    ...(showCategoryField ? [{ key: "category", label: fieldLabels.category }] : []),
    ...(showBrandField ? [{ key: "brand", label: fieldLabels.brand }] : []),
    ...(showStyleField ? [{ key: "style", label: fieldLabels.style }] : []),
    ...(showColorField ? [{ key: "color", label: fieldLabels.color }] : []),
    { key: "sizeGroup", label: "Size Group" },
    ...(showHsnField ? [{ key: "hsn", label: fieldLabels.hsn_code }] : []),
    { key: "gst", label: "GST%" },
    { key: "purPrice", label: "Pur Price" },
    { key: "salePrice", label: "Selling Price" },
    ...(showMrp ? [{ key: "mrp", label: "MRP" }] : []),
    { key: "status", label: "Status" },
    { key: "totalQty", label: "Qty" },
    { key: "variants", label: "Variants" },
  ];

  const extraFilterCount = [
    selectedCategory !== "all",
    selectedProductType !== "all",
    selectedSizeGroup !== "all",
    minPrice !== "",
    maxPrice !== "",
  ].filter(Boolean).length;

  return (
    <>
    {extraBarcodesFor && currentOrganization?.id ? (
      <ExtraBarcodesDialog
        open
        onOpenChange={(open) => {
          if (!open) setExtraBarcodesFor(null);
        }}
        organizationId={currentOrganization.id}
        productId={extraBarcodesFor.productId}
        productName={extraBarcodesFor.productName}
      />
    ) : null}
    <div className="product-dashboard-workspace flex h-full min-h-0 w-full flex-col overflow-hidden bg-slate-50 px-2 py-2 sm:px-3">
      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-2">
        <div className="grid shrink-0 grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-3">
          <ProductKpiCard
            title="Remaining Stock"
            subtitle="Units on hand"
            value={totalStockQty.toLocaleString("en-IN")}
            shellClass="bg-sky-50 border-sky-200/70 hover:bg-sky-100/80"
            valueClass="text-sky-800"
          />
          <ProductKpiCard
            title="Active Products"
            subtitle="In catalog"
            value={totalItems.toLocaleString("en-IN")}
            shellClass="bg-violet-50 border-violet-200/70 hover:bg-violet-100/80"
            valueClass="text-violet-800"
          />
          <ProductKpiCard
            title="Remain Value (Pur)"
            subtitle="At purchase price"
            value={`₹${Math.round(totalPurchaseValue).toLocaleString("en-IN")}`}
            shellClass="bg-orange-50 border-orange-200/70 hover:bg-orange-100/80"
            valueClass="text-orange-800"
          />
          <ProductKpiCard
            title="Remain Value (Sale)"
            subtitle="At selling price"
            value={`₹${Math.round(totalSaleValue).toLocaleString("en-IN")}`}
            shellClass="bg-emerald-50 border-emerald-200/70 hover:bg-emerald-100/80"
            valueClass="text-emerald-800"
          />
        </div>
        <Card className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-200 shadow-sm p-0">
          <div className="flex shrink-0 flex-nowrap items-center gap-2 overflow-x-auto border-b border-slate-100 bg-white px-3 py-2">
            <Button
              variant={showFilters ? "default" : "outline"}
              className="h-9 text-sm gap-2 border-slate-200"
              onClick={() => setShowFilters(!showFilters)}
            >
              <Filter className="h-4 w-4" />
              Filter
              {extraFilterCount > 0 && (
                <Badge variant="secondary" className="ml-1 h-5 w-5 p-0 flex items-center justify-center">
                  {extraFilterCount}
                </Badge>
              )}
            </Button>
            <Button
              variant="outline"
              className="h-9 text-sm gap-2 border-slate-300 text-slate-600 hover:bg-slate-100"
              onClick={handleExportToExcel}
              disabled={productRows.length === 0}
            >
              <Download className="h-4 w-4" />
              Export
            </Button>
            <div className="relative min-w-[8rem] flex-1 max-w-xs">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search name, brand, or barcode..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 pr-8 h-9 text-sm border-slate-200 bg-slate-50 focus:bg-white"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded-full hover:bg-muted transition-colors"
                >
                  <X className="h-3.5 w-3.5 text-muted-foreground" />
                </button>
              )}
            </div>
            <Select value={selectedStockLevel} onValueChange={setSelectedStockLevel}>
              <SelectTrigger
                id="stock-level-filter"
                aria-label="Stock level"
                className={cn(
                  "h-9 w-[168px] shrink-0 text-sm border-slate-200 bg-slate-50",
                  selectedStockLevel !== "all" && "border-blue-400 bg-blue-50 text-blue-800",
                )}
              >
                <SelectValue placeholder="Stock" />
              </SelectTrigger>
              <SelectContent className="bg-popover z-50">
                <SelectItem value="all">All Stock</SelectItem>
                <SelectItem value="in_stock">Stock &gt; 0</SelectItem>
                <SelectItem value="low_stock">Low Stock (≤{lowStockThreshold})</SelectItem>
                <SelectItem value="out_of_stock">Out of Stock</SelectItem>
              </SelectContent>
            </Select>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  id="product-column-picker"
                  variant="outline"
                  className="h-9 shrink-0 gap-2 border-slate-200 text-sm"
                >
                  <Columns3 className="h-4 w-4" />
                  Columns
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="z-50 w-64 p-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Product columns
                </p>
                <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                  {productColumnOptions.map((column) => (
                    <label key={column.key} className="flex cursor-pointer items-center gap-2 text-sm">
                      <Checkbox
                        checked={columnVisibility[column.key] === true}
                        onCheckedChange={(checked) => updateColumnSetting(column.key, checked === true)}
                      />
                      <span>{column.label}</span>
                    </label>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
            {searchQuery && (
              <span className="text-sm text-slate-500 whitespace-nowrap">
                {searchPending ? (
                  <span className="inline-flex items-center gap-1">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching…
                  </span>
                ) : (
                  `${totalCount.toLocaleString("en-IN")} results`
                )}
              </span>
            )}
            <div id="erp-toolbar-portal-product" className="flex items-center gap-1.5 ml-auto flex-shrink-0" />
            {industrialMode.enabled && (
              <Button
                variant="outline"
                size="sm"
                className="h-9 gap-1.5 border-red-200 text-sm text-red-700 hover:bg-red-50 shrink-0"
                onClick={() => setShowReorderLevels(true)}
              >
                <TrendingDown className="h-4 w-4" />
                Below reorder level
              </Button>
            )}
            {industrialMode.enabled && (
              <ReorderLevelDialog
                open={showReorderLevels}
                onOpenChange={setShowReorderLevels}
                organizationId={currentOrganization?.id}
                onOpenProduct={(productId) => {
                  setShowReorderLevels(false);
                  navigate(`/product-entry?id=${productId}`);
                }}
              />
            )}
            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 border-slate-200 text-sm shrink-0"
              onClick={() => void fetchProductVariants()}
              disabled={catalogFetching || statsFetching}
            >
              {(catalogFetching || statsFetching) ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              Refresh
            </Button>
            <Button
              onPointerEnter={() => void prefetchTabPage("product-entry")}
              onFocus={() => void prefetchTabPage("product-entry")}
              onClick={() => navigate("/product-entry")}
              className="h-9 px-3 text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm gap-1.5 shrink-0"
            >
              <Plus className="h-4 w-4" />
              Create New
            </Button>
          </div>

        {/* Filters Panel */}
        {showFilters && (
          <Card className="mx-3 mb-2 shrink-0 border-slate-200 shadow-none">
            <CardContent className="p-4">
              <div className="flex items-center justify-between gap-2 mb-4">
                <h3 className="text-sm font-semibold text-foreground">Filter Products</h3>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    className="h-8 text-xs gap-1.5 border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                    onClick={() => setShowStockImportDialog(true)}
                    disabled={productRows.length === 0}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Import Stock
                  </Button>
                  {hasActiveFilters && (
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    onClick={clearAllFilters}
                    className="h-8 text-xs"
                  >
                    <X className="h-3 w-3 mr-1" />
                    Clear All
                  </Button>
                  )}
                </div>
              </div>
              
              <div className="flex flex-nowrap items-end gap-3 overflow-x-auto">
                {/* Product Type Filter */}
                <div className="space-y-2 w-[160px] shrink-0">
                  <Label htmlFor="product-type-filter" className="text-xs font-medium">Product Type</Label>
                  <Select value={selectedProductType} onValueChange={setSelectedProductType}>
                    <SelectTrigger id="product-type-filter" className="h-9">
                      <SelectValue placeholder="All Types" />
                    </SelectTrigger>
                    <SelectContent className="bg-popover z-50">
                      <SelectItem value="all">All Types</SelectItem>
                      {productTypes.map((type) => (
                        <SelectItem key={type} value={type}>{type}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Category Filter */}
                {showCategoryField && (
                <div className="space-y-2 w-[160px] shrink-0">
                  <Label htmlFor="category-filter" className="text-xs font-medium">{fieldLabels.category}</Label>
                  <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                    <SelectTrigger id="category-filter" className="h-9">
                      <SelectValue placeholder={`All ${fieldLabels.category}`} />
                    </SelectTrigger>
                    <SelectContent className="bg-popover z-50">
                      <SelectItem value="all">All {fieldLabels.category}</SelectItem>
                      {categories.map((cat) => (
                        <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                )}

                {/* Size Group Filter */}
                <div className="space-y-2 w-[160px] shrink-0">
                  <Label htmlFor="size-group-filter" className="text-xs font-medium">Size Group</Label>
                  <Select value={selectedSizeGroup} onValueChange={setSelectedSizeGroup}>
                    <SelectTrigger id="size-group-filter" className="h-9">
                      <SelectValue placeholder="All Size Groups" />
                    </SelectTrigger>
                    <SelectContent className="bg-popover z-50">
                      <SelectItem value="all">All Size Groups</SelectItem>
                      {sizeGroups.map((sg) => (
                        <SelectItem key={sg.id} value={sg.id}>{sg.group_name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Min Price Filter */}
                <div className="space-y-2 w-[160px] shrink-0">
                  <Label htmlFor="min-price-filter" className="text-xs font-medium">Min Price</Label>
                  <Input
                    id="min-price-filter"
                    type="number"
                    placeholder="0"
                    value={minPrice}
                    onChange={(e) => setMinPrice(e.target.value)}
                    className="h-9"
                    min="0"
                    step="0.01"
                  />
                </div>

                {/* Max Price Filter */}
                <div className="space-y-2 w-[160px] shrink-0">
                  <Label htmlFor="max-price-filter" className="text-xs font-medium">Max Price</Label>
                  <Input
                    id="max-price-filter"
                    type="number"
                    placeholder="∞"
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                    className="h-9"
                    min="0"
                    step="0.01"
                  />
                </div>
              </div>

              {/* Active Filters Summary */}
              {hasActiveFilters && (
                <div className="mt-4 pt-4 border-t border-border">
                  <div className="flex flex-wrap gap-2">
                    {searchQuery && (
                      <Badge variant="secondary" className="gap-1">
                        Search: {searchQuery}
                        <X 
                          className="h-3 w-3 cursor-pointer" 
                          onClick={() => setSearchQuery("")}
                        />
                      </Badge>
                    )}
                    {selectedProductType !== "all" && (
                      <Badge variant="secondary" className="gap-1">
                        Type: {selectedProductType}
                        <X 
                          className="h-3 w-3 cursor-pointer" 
                          onClick={() => setSelectedProductType("all")}
                        />
                      </Badge>
                    )}
                    {showCategoryField && selectedCategory !== "all" && (
                      <Badge variant="secondary" className="gap-1">
                        {fieldLabels.category}: {selectedCategory}
                        <X 
                          className="h-3 w-3 cursor-pointer" 
                          onClick={() => setSelectedCategory("all")}
                        />
                      </Badge>
                    )}
                    {selectedSizeGroup !== "all" && (
                      <Badge variant="secondary" className="gap-1">
                        Size Group: {sizeGroups.find(sg => sg.id === selectedSizeGroup)?.group_name}
                        <X 
                          className="h-3 w-3 cursor-pointer" 
                          onClick={() => setSelectedSizeGroup("all")}
                        />
                      </Badge>
                    )}
                    {selectedStockLevel !== "all" && (
                      <Badge variant="secondary" className="gap-1">
                        Stock: {selectedStockLevel.replace("_", " ")}
                        <X 
                          className="h-3 w-3 cursor-pointer" 
                          onClick={() => setSelectedStockLevel("all")}
                        />
                      </Badge>
                    )}
                    {minPrice && (
                      <Badge variant="secondary" className="gap-1">
                        Min: ₹{minPrice}
                        <X 
                          className="h-3 w-3 cursor-pointer" 
                          onClick={() => setMinPrice("")}
                        />
                      </Badge>
                    )}
                    {maxPrice && (
                      <Badge variant="secondary" className="gap-1">
                        Max: ₹{maxPrice}
                        <X 
                          className="h-3 w-3 cursor-pointer" 
                          onClick={() => setMaxPrice("")}
                        />
                      </Badge>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Bulk Actions */}
        {selectedProducts.size > 0 && (
          <Card className="mx-3 mb-2 shrink-0 border-primary bg-primary/5 shadow-sm">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <span className="text-sm font-medium">
                    {selectedProducts.size} product(s) selected
                  </span>
                  {selectedProducts.size < totalCount && totalCount > paginatedRows.length && (
                    <Button
                      variant="link"
                      size="sm"
                      className="h-auto p-0"
                      disabled={selectingAllMatching}
                      onClick={() => void selectAllMatching()}
                      data-testid="select-all-matching-button"
                    >
                      {selectingAllMatching && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                      Select all {totalCount.toLocaleString("en-IN")} matching products
                    </Button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={async () => {
                      // Get all variants from selected products, fetching if not loaded
                      const selectedProductData = productRows.filter(p => selectedProducts.has(p.product_id));
                      const allVariants = await Promise.all(
                        selectedProductData.map(async (product) => {
                          const variants = product.variants.length > 0 
                            ? product.variants 
                            : await fetchVariantsForProduct(product.product_id);
                          return variants.map(variant => ({
                            sku_id: variant.variant_id,
                            product_name: product.product_name,
                            brand: product.brand || "",
                            category: product.category || "",
                            color: variant.color || product.color || "",
                            style: product.style || "",
                            size: variant.size,
                            sale_price: variant.sale_price,
                            mrp: variant.mrp,
                            pur_price: variant.pur_price,
                            barcode: variant.barcode,
                            qty: variant.stock_qty,
                            bill_number: "",
                            supplier_code: "",
                          }));
                        })
                      );
                      const barcodeItems = allVariants.flat();
                      if (barcodeItems.length === 0) {
                        toast({ title: "No variants found for selected products", variant: "destructive" });
                        return;
                      }
                      navigate("/barcode-printing", { state: { purchaseItems: barcodeItems } });
                    }}
                    className="gap-2"
                  >
                    <Barcode className="h-4 w-4" />
                    Generate Barcode
                  </Button>
                  {canUseWebsite && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={sendingToWebsite}
                      onClick={() => void sendSelectedToWebsite()}
                      className="gap-2"
                    >
                      {sendingToWebsite ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}
                      Send to website
                    </Button>
                  )}
                  <Button
                    size="sm"
                    onClick={() => setShowBulkEditDialog(true)}
                    title="Change name, brand, category, style, size group, HSN, GST, colour or status of the selected products"
                    data-testid="bulk-edit-selected-button"
                  >
                    Edit selected
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowHsnGstDialog(true)}
                    className="gap-2"
                    title="Set HSN code, GST % and / or colour on the selected products"
                  >
                    <Receipt className="h-4 w-4" />
                    Edit HSN / GST / Colour
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowSizeGroupDialog(true)}
                    className="gap-2"
                    title="Put the selected products in a size group (Kids / Boys / Gents …)"
                    data-testid="bulk-size-group-button"
                  >
                    <Ruler className="h-4 w-4" />
                    Change size group
                  </Button>
                  {selectedProducts.size === 2 && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setShowMergeDialog(true)}
                      className="gap-2"
                    >
                      <Merge className="h-4 w-4" />
                      Merge Selected
                    </Button>
                  )}
                  {canDelete && (
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => void runDeletePrecheck(Array.from(selectedProducts))}
                      className="gap-2"
                    >
                      <Trash2 className="h-4 w-4" />
                      Delete Selected
                    </Button>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        )}

          <div
            className={`product-dashboard-table-panel min-h-0 flex-1 overflow-y-auto overflow-x-auto transition-opacity ${
              searchPending || showingStaleCatalog ? "opacity-50 pointer-events-none" : ""
            }`}
          >
            {filteredRows.length === 0 && !loading ? (
              <div className="text-center py-16 text-muted-foreground">
                <Package className="h-14 w-14 mx-auto mb-4 opacity-50" />
                {fetchError ? (
                  <>
                    <p className="text-lg text-destructive">Failed to load products</p>
                    <p className="text-sm mb-3">{fetchError}</p>
                    <Button variant="outline" size="sm" onClick={() => fetchProductVariants()}>
                      <RefreshCw className="h-4 w-4 mr-2" /> Retry
                    </Button>
                  </>
                ) : (
                  <>
                    <p className="text-lg font-medium">No products found</p>
                    <p className="text-sm">Add your first product to get started</p>
                  </>
                )}
              </div>
            ) : (
              <ERPTable<ProductRow>
                tableId="product_list"
                columns={productColumns}
                data={paginatedRows}
                isLoading={loading && productRows.length === 0}
                emptyMessage="No products found"
                defaultDensity="comfortable"
                className="product-dashboard-table"
                showDensityToggle={false}
                showColumnToggle={false}
                renderSubRow={renderProductSubRow}
                expandedRows={expandedRows}
                onToggleExpand={toggleExpanded}
                getRowId={(row) => row.product_id}
                onRowContextMenu={handleRowContextMenu}
                showToolbar={false}
                renderToolbar={(toolbar) => {
                  const el = document.getElementById("erp-toolbar-portal-product");
                  return el ? createPortal(toolbar, el) : toolbar;
                }}
              />
            )}
          </div>

          {filteredRows.length > 0 && (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-white px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <span className="text-sm text-slate-500">Show:</span>
                  <Select value={itemsPerPage.toString()} onValueChange={handlePageSizeChange}>
                    <SelectTrigger className="w-20 h-9 text-sm border-slate-200">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="10">10</SelectItem>
                      <SelectItem value="25">25</SelectItem>
                      <SelectItem value="50">50</SelectItem>
                      <SelectItem value="100">100</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="text-sm text-slate-500 tabular-nums">
                  Showing {((currentPage - 1) * itemsPerPage) + 1}–{Math.min(currentPage * itemsPerPage, totalCount)} of {totalCount} products
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" className="h-9 text-sm border-slate-200" onClick={handlePreviousPage} disabled={currentPage === 1}>
                  Previous
                </Button>
                <span className="text-sm text-slate-600 font-medium tabular-nums px-1">Page {currentPage} of {totalPages}</span>
                <Button variant="outline" size="sm" className="h-9 text-sm border-slate-200" onClick={handleNextPage} disabled={currentPage >= totalPages}>
                  Next
                </Button>
              </div>
            </div>
          )}
        </Card>

        {/* Bulk Delete Confirmation Dialog */}
        <AlertDialog open={showBulkDeleteDialog} onOpenChange={setShowBulkDeleteDialog}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Move Selected Products to Recycle Bin?</AlertDialogTitle>
              <AlertDialogDescription>
                This soft-deletes {selectedProducts.size} orphaned product(s) with zero stock and no live bills or sales. Product master and variants can be restored from Recycle Bin.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleBulkDelete}
                disabled={isDeleting}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Deleting...
                  </>
                ) : (
                  "Delete"
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>

      {/* Product History Dialog */}
      {selectedProductForHistory && currentOrganization && (
        <ProductHistoryDialog
          isOpen={showProductHistory}
          onClose={() => setShowProductHistory(false)}
          productId={selectedProductForHistory.id}
          productName={selectedProductForHistory.name}
          organizationId={currentOrganization.id}
        />
      )}

      {/* Product Relation Dialog (blocked deletion) */}
      <ProductRelationDialog
        open={relationDialog.open}
        onOpenChange={(open) => {
          if (!open) {
            setRelationDialog({
              open: false,
              productName: "",
              productId: "",
              relations: [],
              stockOnHand: [],
            });
          } else {
            setRelationDialog((prev) => ({ ...prev, open: true }));
          }
        }}
        productName={relationDialog.productName}
        relations={relationDialog.relations}
        stockOnHand={relationDialog.stockOnHand}
        onMarkInactive={relationDialog.productId ? handleMarkProductInactive : undefined}
        isMarkingInactive={isMarkingInactive}
        onMergeIntoAnother={
          relationDialog.productId && productRows.some((p) => p.product_id === relationDialog.productId)
            ? () => {
                const row = productRows.find((p) => p.product_id === relationDialog.productId);
                if (!row) return;
                setMergeIntoSource({
                  product_id: row.product_id,
                  product_name: row.product_name,
                  category: row.category,
                  brand: row.brand,
                  style: row.style,
                  color: row.color,
                  total_stock: row.total_stock,
                  variants: row.variants,
                });
                setRelationDialog({ open: false, productName: "", productId: "", relations: [], stockOnHand: [] });
              }
            : undefined
        }
      />

      {currentOrganization?.id && (
        <MergeIntoProductPicker
          open={!!mergeIntoSource}
          onOpenChange={(open) => {
            if (!open) setMergeIntoSource(null);
          }}
          organizationId={currentOrganization.id}
          source={mergeIntoSource}
          onPick={(target) => {
            if (!mergeIntoSource) return;
            setMergePair([target, mergeIntoSource]);
            setMergeIntoSource(null);
            setShowMergeDialog(true);
          }}
        />
      )}

      {/* Desktop Context Menus */}
      {isDesktop && (
        <>
          <DesktopContextMenu
            isOpen={rowContextMenu.isOpen}
            position={rowContextMenu.position}
            items={rowContextMenu.contextData ? getProductContextMenuItems(rowContextMenu.contextData) : []}
            onClose={rowContextMenu.closeMenu}
          />
          <PageContextMenu
            isOpen={pageContextMenu.isOpen}
            position={pageContextMenu.position}
            items={getPageContextMenuItems()}
            onClose={pageContextMenu.closeMenu}
            title="Quick Actions"
          />
        </>
      )}

      {/* Product Image Viewer */}
      <ProductImageViewer
        open={imageViewerOpen}
        onOpenChange={setImageViewerOpen}
        images={selectedProductImages.images}
        productName={selectedProductImages.productName}
      />

      {/* Product Image Uploader */}
      <ProductImageUploader
        open={imageUploaderOpen}
        onOpenChange={setImageUploaderOpen}
        productId={selectedProductImages.productId}
        productName={selectedProductImages.productName}
        existingImages={selectedProductImages.images}
        onImagesUpdated={handleImagesUpdated}
      />

      <BulkHsnGstDialog
        open={showHsnGstDialog}
        onOpenChange={setShowHsnGstDialog}
        organizationId={currentOrganization?.id}
        productIds={Array.from(selectedProducts)}
        onUpdated={({ updated, colorSkipped }) => {
          toast({
            title: "Products updated",
            description:
              `${updated} product${updated === 1 ? "" : "s"} updated. New bills use the new values.` +
              (colorSkipped > 0
                ? ` ${colorSkipped} kept their colours (more than one colour) — change those per size in Product Entry.`
                : ""),
          });
          setSelectedProducts(new Set());
          void refreshProductDashboard();
        }}
        onError={(message) => toast({ title: "Could not update", description: message, variant: "destructive" })}
      />

      <BulkEditProductsDialog
        open={showBulkEditDialog}
        onOpenChange={setShowBulkEditDialog}
        organizationId={currentOrganization?.id}
        productIds={Array.from(selectedProducts)}
        sizeGroups={sizeGroups}
        categories={categories}
        onUpdated={({ updated, colorUpdated, colorSkipped, failed, undo }) => {
          const parts = [`${updated} product${updated === 1 ? "" : "s"} updated.`];
          if (colorUpdated > 0) parts.push(`Colour set on ${colorUpdated}.`);
          if (colorSkipped > 0) parts.push(`${colorSkipped} kept their colours (more than one colour).`);
          if (failed.length > 0) {
            parts.push(
              `Not changed: ${failed.slice(0, 3).map((f) => `${f.name} (${f.message})`).join(", ")}${failed.length > 3 ? ` and ${failed.length - 3} more` : ""}.`,
            );
          }
          toast({
            title: failed.length > 0 ? "Some products not updated" : "Products updated",
            description: parts.join(" "),
            variant: failed.length > 0 && updated === 0 ? "destructive" : undefined,
            duration: 15000,
            action: undo ? (
              <ToastAction
                altText="Undo the change"
                onClick={() => {
                  void undo()
                    .then(({ restored, failed: undoFailed }) => {
                      toast({
                        title: "Change undone",
                        description: `${restored} product${restored === 1 ? "" : "s"} put back${undoFailed ? `, ${undoFailed} could not be` : ""}.`,
                      });
                      void refreshProductDashboard();
                    })
                    .catch((e) => toast({ title: "Could not undo", description: e instanceof Error ? e.message : String(e), variant: "destructive" }));
                }}
              >
                Undo
              </ToastAction>
            ) : undefined,
          });
          setSelectedProducts(new Set());
          void refreshProductDashboard();
        }}
        onError={(message) => toast({ title: "Could not update", description: message, variant: "destructive" })}
      />

      <BulkSizeGroupDialog
        open={showSizeGroupDialog}
        onOpenChange={setShowSizeGroupDialog}
        organizationId={currentOrganization?.id}
        products={Array.from(selectedProducts).map((id) => ({
          id,
          name: productRows.find((p) => p.product_id === id)?.product_name || "",
        }))}
        onUpdated={({ updated, groupName }) => {
          toast({
            title: "Size group changed",
            description: `${updated} product${updated === 1 ? "" : "s"} ${groupName ? `now in ${groupName}` : "have no size group now"}.`,
          });
          setSelectedProducts(new Set());
          void refreshProductDashboard();
        }}
        onError={(message) => toast({ title: "Could not change the size group", description: message, variant: "destructive" })}
      />

      {/* Merge Products Dialog */}
      <MergeProductsDialog
        open={showMergeDialog}
        onOpenChange={(open) => {
          setShowMergeDialog(open);
          if (!open) setMergePair(null);
        }}
        defaultTargetId={mergePair?.[0]?.product_id}
        products={mergePair ?? productRows
          .filter((p) => selectedProducts.has(p.product_id))
          .map((p) => ({
            product_id: p.product_id,
            product_name: p.product_name,
            category: p.category,
            brand: p.brand,
            style: p.style,
            color: p.color,
            total_stock: p.total_stock,
            variants: p.variants,
          }))}
        onMergeComplete={() => {
          setSelectedProducts(new Set());
          fetchProductVariants();
        }}
      />

      {/* Stock Import Dialog */}
      <Dialog open={showStockImportDialog} onOpenChange={(o) => {
        setShowStockImportDialog(o);
        if (!o) { setStockImportPreview([]); setStockImportFile(null); }
      }}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Upload className="h-5 w-5 text-emerald-600" />
              Import Closing Stock
            </DialogTitle>
            <DialogDescription>
              Export the stock template (all products of the shop), fill in the "New Stock Qty" column,
              then import. Your own file works too: it needs a Barcode column and a stock column
              (New Stock Qty, Stock Qty, Closing Stock or Qty). Only changed quantities are updated.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 flex-1 overflow-y-auto py-2">
            <div className="flex items-center gap-3 p-3 bg-blue-50 dark:bg-blue-950/30 rounded-lg border border-blue-200">
              <div className="w-7 h-7 rounded-full bg-blue-600 text-white flex items-center justify-center text-sm font-bold shrink-0">1</div>
              <div className="flex-1">
                <p className="text-sm font-medium">Download Stock Template</p>
                <p className="text-xs text-muted-foreground">Get Excel with all products. Edit "New Stock Qty" column only.</p>
              </div>
              <Button size="sm" variant="outline" className="shrink-0 gap-1.5" onClick={handleExportStockTemplate}>
                <Download className="h-3.5 w-3.5" /> Download
              </Button>
            </div>

            <div className="flex items-center gap-3 p-3 bg-amber-50 dark:bg-amber-950/30 rounded-lg border border-amber-200">
              <div className="w-7 h-7 rounded-full bg-amber-600 text-white flex items-center justify-center text-sm font-bold shrink-0">2</div>
              <div className="flex-1">
                <p className="text-sm font-medium">Upload Filled Template</p>
                <p className="text-xs text-muted-foreground">
                  {stockImportFile ? `📄 ${stockImportFile.name}` : "Upload the Excel file after filling stock quantities."}
                </p>
              </div>
              <Button size="sm" variant="outline" className="shrink-0 gap-1.5" onClick={() => stockImportFileRef.current?.click()}>
                <Upload className="h-3.5 w-3.5" /> Choose File
              </Button>
              <input
                ref={stockImportFileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) handleStockImportFile(f); e.target.value = ''; }}
              />
            </div>

            {stockImportPreview.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-emerald-700">{stockImportPreview.length} variants to update</p>
                  <p className="text-xs text-muted-foreground">Only changed quantities shown</p>
                </div>
                <div className="border rounded-lg overflow-hidden max-h-64 overflow-y-auto">
                  <Table>
                    <TableHeader className="sticky top-0 bg-background">
                      <TableRow>
                        <TableHead className="text-xs">Barcode</TableHead>
                        <TableHead className="text-xs">Product</TableHead>
                        <TableHead className="text-xs text-center">Size</TableHead>
                        <TableHead className="text-xs text-right">Current</TableHead>
                        <TableHead className="text-xs text-right text-emerald-700">New Qty</TableHead>
                        <TableHead className="text-xs text-right">Change</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {stockImportPreview.slice(0, 200).map((item, i) => {
                        const diff = item.new_qty - item.current_qty;
                        return (
                          <TableRow key={i}>
                            <TableCell className="text-xs font-mono">{item.barcode}</TableCell>
                            <TableCell className="text-xs font-medium truncate max-w-[150px]">{item.product_name}</TableCell>
                            <TableCell className="text-xs text-center">{item.size}</TableCell>
                            <TableCell className="text-xs text-right text-muted-foreground">{item.current_qty}</TableCell>
                            <TableCell className="text-xs text-right font-bold text-emerald-700">{item.new_qty}</TableCell>
                            <TableCell className={`text-xs text-right font-semibold ${diff > 0 ? 'text-green-600' : 'text-red-600'}`}>
                              {diff > 0 ? '+' : ''}{diff}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
                {stockImportPreview.length > 200 && (
                  <p className="text-xs text-muted-foreground text-center">Showing first 200 of {stockImportPreview.length}</p>
                )}
              </div>
            )}

            {stockImporting && (
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Updating stock...</span>
                  <span>{stockImportProgress.done} / {stockImportProgress.total}</span>
                </div>
                <div className="w-full bg-muted rounded-full h-2">
                  <div
                    className="bg-emerald-600 h-2 rounded-full transition-all"
                    style={{ width: `${stockImportProgress.total > 0 ? (stockImportProgress.done / stockImportProgress.total) * 100 : 0}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-between items-center pt-3 border-t">
            <p className="text-xs text-muted-foreground">
              ⚠️ This sets closing/opening stock. Stock movements will be recorded for audit.
            </p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setShowStockImportDialog(false)}>Cancel</Button>
              <Button
                size="sm"
                className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                disabled={stockImportPreview.length === 0 || stockImporting}
                onClick={handleApplyStockImport}
              >
                {stockImporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                Apply {stockImportPreview.length > 0 ? `(${stockImportPreview.length})` : ''} Updates
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
    </>
  );
};

export default ProductDashboard;
