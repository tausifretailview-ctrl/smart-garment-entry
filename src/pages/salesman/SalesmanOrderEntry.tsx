import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useParams, useSearchParams } from "react-router-dom";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useFieldSalesBack } from "@/hooks/useFieldSalesBack";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import {
  isMissingSaleOrderNumberRpc,
  isSaleOrderNumberConflict,
  saleOrderFyPrefixIst,
} from "@/utils/saleOrderNumber";
import {
  fetchCustomerFinancialSnapshot,
  fetchCustomerFinancialSnapshotMap,
} from "@/utils/customerFinancialSnapshot";
import { toast } from "sonner";
import {
  Search,
  Trash2,
  User,
  Save,
  Share2,
  ArrowLeft,
  Package,
  Pencil,
  ChevronRight,
  X,
  StickyNote,
  Loader2,
  PauseCircle,
  PlayCircle,
  Plus,
} from "lucide-react";
import { useWhatsAppSend } from "@/hooks/useWhatsAppSend";
import { cn } from "@/lib/utils";
import { sortFieldSalesSearchResults } from "@/lib/fieldSalesSearchRank";
import { ProductThumb } from "@/components/ProductThumb";
import { ProductPhotoViewer } from "@/components/ProductPhotoViewer";
import { isUsableImageUrl } from "@/lib/productImages";
import { colorKey, fetchColorImageMap } from "@/lib/data/productColorImages";
import { SalesmanSizeGridDialog } from "@/components/SalesmanSizeGridDialog";
import {
  missingSizeCells,
  readFieldSalesSearchByBrand,
  readFieldSalesSearchShowMrp,
  fieldSalesMrpLabel,
  readFieldSalesSizeSheetByGroup,
  variantsForSalesmanSizeGrid,
  salesmanSizeBoxCount,
} from "@/utils/salesmanOrderSizeGrid";
import { useSettings } from "@/hooks/useSettings";
import { sizeLotQtyKey, type MergedSizeGridVariant } from "@/utils/mergeSizeColorVariantsForGrid";
import { compareSizes } from "@/utils/sizeSort";
import { articleKeyOf, articleNameOf, articleNamePrefixPattern, sameProductName } from "@/utils/salesmanArticle";
import {
  fieldSalesNameGroupKey,
  groupSizeKey,
  joinBrands,
  splitSizesBySizeGroup,
  type SizeGroupDef,
} from "@/utils/stockSearchGrouping";
import { useSizeGroups } from "@/lib/data/sizeGroups";
import {
  FIELD_SALES_CUSTOMER_SCOPE_QUERY_KEY,
  customerInScope,
  useFieldSalesCustomerScope,
} from "@/lib/fieldSalesCustomerScope";
import { useFreshSizeGroupData } from "@/hooks/useFreshSizeGroupData";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { FieldSheet } from "@/components/fieldSales/FieldSheet";
import { FieldSalesNewCustomerForm } from "@/components/fieldSales/FieldSalesNewCustomerForm";
import { FIELD_SALES_SAFE_BOTTOM, FIELD_SALES_SAFE_TOP } from "@/hooks/useFieldSalesShell";
import { useDraftSave } from "@/hooks/useDraftSave";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import {
  SALESMAN_EDIT_ORDER_RIGHT,
  saveSalesmanOrderEdit,
  salesmanOrderEditBlock,
  type SalesmanOrderEditLine,
} from "@/lib/data/salesmanOrderEdit";
import {
  finishPendingSalesmanOrder,
  pendingOrderToFinish,
  salesmanOrderCartFingerprint,
  type PendingSalesmanOrder,
  type SalesmanOrderItemRow,
} from "@/lib/data/salesmanOrderCreate";
import { DraftResumeDialog } from "@/components/DraftResumeDialog";
import {
  readDismissedSalesmanDraft,
  salesmanDraftSignature,
  shouldOfferSalesmanDraft,
  writeDismissedSalesmanDraft,
} from "@/utils/salesmanDraft";
import {
  addHeldOrder,
  HELD_ORDERS_CHANGED_EVENT,
  heldOrderSummary,
  readHeldOrders,
  takeHeldOrder,
  type HeldSalesmanOrder,
} from "@/utils/salesmanHeldOrders";

interface Customer {
  id: string;
  customer_name: string;
  phone: string | null;
  address: string | null;
  /** Bills still unpaid; undefined while it is being worked out (the name shows first). */
  balance?: number;
}

interface Product {
  id: string;
  product_name: string;
  brand: string | null;
  category: string | null;
  gst_per: number;
  purchase_gst_percent?: number;
  sale_gst_percent?: number;
  size_group_id?: string | null;
  /** Product photo (shown in search, size grid and order lines). */
  image_url?: string | null;
  /** Colour photos (Product Master → Photos), keyed by lower-case colour. */
  colorImages?: Record<string, string>;
  /**
   * Each size saved as its own product ("1990 (2945) 8 BROWN"): the article these products make
   * up ("1990"), shown as one search result, one size sheet and one order card. Unset otherwise.
   */
  articleKey?: string;
  articleName?: string;
  /** The article's products found by the search (the size sheet also looks for the rest). */
  articleProductIds?: string[];
  /**
   * Settings → Field Sales "Search by article and size group": this result is the name's
   * products of one size group (size_group_id), all brands. The size sheet keeps to them.
   */
  groupBySizeGroup?: boolean;
  /** Brands in a size-group result (shown under its name). */
  groupBrands?: string[];
  /**
   * Settings → Field Sales "a separate row for each brand": this result is the name's products of
   * one brand (`brand`). The size sheet and the order card keep to that brand.
   */
  groupByBrand?: boolean;
}

interface Variant {
  id: string;
  product_id: string;
  /** Its own product's name (an article's sizes are different products). */
  product_name?: string;
  size: string;
  color: string | null;
  barcode: string | null;
  mrp: number;
  sale_price: number;
  stock_qty: number;
  isCustomSize?: boolean;
  /**
   * A size box the sheet added for a size the colour has no size line for (never imported): saved
   * like a custom size, but it is one of the sheet's own boxes when the order is edited.
   */
  missingSize?: boolean;
  /** Size group of its own product (a price lot can be its own product). */
  size_group_id?: string | null;
}

interface OrderItem {
  id: string;
  product: Product;
  variant: Variant;
  quantity: number;
  unit_price: number;
  discount_percent: number;
  gst_percent: number;
  line_total: number;
  isCustomSize?: boolean;
}

function asOrderVariants(cells: Array<MergedSizeGridVariant & { isCustomSize?: boolean; missingSize?: boolean }>): Variant[] {
  return cells.map((cell) => ({
    id: cell.id,
    product_id: cell.product_id || "",
    product_name: cell.product_name,
    size: cell.size,
    color: cell.color || null,
    barcode: cell.barcode ?? null,
    mrp: cell.mrp || 0,
    sale_price: cell.sale_price || 0,
    stock_qty: cell.stock_qty || 0,
    size_group_id: cell.size_group_id ?? null,
    ...(cell.missingSize ? { isCustomSize: true, missingSize: true } : {}),
  }));
}

type OrderGroup = {
  /** Article key, else the product name. */
  key: string;
  name: string;
  imageUrl: string | null;
  quantity: number;
  amount: number;
  items: OrderItem[];
  colors: Array<{ color: string; items: OrderItem[] }>;
};

/**
 * The order card a line belongs to: its article, else its product name — and its size group when
 * it was picked from a size-group result ("SHOES-KS-2026 · 1-6" and "· 7-11" are two cards, so
 * editing one never drops the other's lines).
 */
const orderGroupKey = (item: OrderItem) =>
  item.product.articleKey ||
  (item.product.groupBySizeGroup
    ? `${item.product.product_name}|sg:${item.product.size_group_id ?? ""}`
    : item.product.groupByBrand
    ? `${item.product.product_name}|brand:${sameProductName(item.product.brand)}`
    : item.product.product_name);

/** Order lines as one group per article / product name, sizes in garment order within each colour. */
/** How many MRPs a merged search result has (one article at several MRPs). */
function mrpCount(variants: ReadonlyArray<{ mrp?: number | null }>): number {
  return new Set(variants.map((v) => Number(v.mrp) || 0).filter((m) => m > 0)).size;
}

function groupOrderItems(items: OrderItem[], sizeGroupName?: (id: string) => string | undefined): OrderGroup[] {
  const groups = new Map<string, OrderGroup>();
  for (const item of items) {
    const key = orderGroupKey(item);
    let group = groups.get(key);
    if (!group) {
      const groupLabel =
        item.product.groupBySizeGroup && item.product.size_group_id ? sizeGroupName?.(item.product.size_group_id) : undefined;
      const baseName = item.product.articleName || item.product.product_name;
      group = { key, name: groupLabel ? `${baseName} · ${groupLabel}` : baseName, imageUrl: null, quantity: 0, amount: 0, items: [], colors: [] };
      groups.set(key, group);
    }
    group.items.push(item);
    group.quantity += item.quantity;
    group.amount += item.line_total;
    if (!group.imageUrl && isUsableImageUrl(item.product.image_url)) group.imageUrl = item.product.image_url!;
    const color = item.variant.color || "";
    let row = group.colors.find((c) => c.color === color);
    if (!row) {
      row = { color, items: [] };
      group.colors.push(row);
    }
    row.items.push(item);
  }
  for (const group of groups.values()) {
    // Price lots (the same size at two prices): cheapest lot first, sizes in order within it.
    for (const row of group.colors) row.items.sort((a, b) => a.unit_price - b.unit_price || compareSizes(a.variant.size, b.variant.size));
  }
  return [...groups.values()];
}

const SalesmanOrderEntry = () => {
  const [searchParams] = useSearchParams();
  const { navigate } = useOrgNavigation();
  const { currentOrganization, organizationRole } = useOrganization();
  const { data: settingsData } = useSettings();
  const sizeSheetByGroup = readFieldSalesSizeSheetByGroup(
    (settingsData as { sale_settings?: Record<string, unknown> } | null)?.sale_settings,
  );
  // Settings → Field Sales "a separate row for each brand" (read by the search through a ref).
  const searchByBrandRef = useRef(false);
  searchByBrandRef.current = readFieldSalesSearchByBrand(
    (settingsData as { sale_settings?: Record<string, unknown> } | null)?.sale_settings,
  );
  // Settings → Field Sales "search: show MRP" (off: no price in the search list).
  const searchShowMrp = readFieldSalesSearchShowMrp(
    (settingsData as { sale_settings?: Record<string, unknown> } | null)?.sale_settings,
  );
  // Field Sales search: one result per article, all brands, size groups and MRPs together; the size
  // sheet shows each size group and MRP as its own section (Dec 2026).
  const { data: fsSizeGroups } = useSizeGroups();
  const shopSizeGroups = useMemo(() => (fsSizeGroups || []) as SizeGroupDef[], [fsSizeGroups]);
  // A size group or the split option changed on another device: read both again on open.
  useFreshSizeGroupData(true);
  // Settings → Sale → "Salesmen see only their own customers" (SQL 168): any customer can be picked,
  // but another salesman's customer shows no dues. Unknown yet (loading): no dues shown.
  const { scope: customerScope } = useFieldSalesCustomerScope();
  const queryClient = useQueryClient();
  const customerScopeRef = useRef(customerScope);
  customerScopeRef.current = customerScope;
  const canSeeDue = useCallback(
    (customerId: string | null | undefined) => !!customerScope && customerInScope(customerScope, customerId),
    [customerScope],
  );
  const sizeGroupNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of (fsSizeGroups || []) as Array<{ id: string; group_name: string | null }>) {
      if (g.group_name) map.set(g.id, g.group_name);
    }
    return map;
  }, [fsSizeGroups]);
  const { user } = useAuth();
  const { hasSpecialPermission } = useUserPermissions();
  // Edit a saved order (/salesman/order/:orderId/edit) until the shop accepts or bills it (SQL 110).
  const { orderId: editOrderId } = useParams<{ orderId?: string }>();
  const isEdit = !!editOrderId;
  const goBack = useFieldSalesBack(isEdit ? `/salesman/order/${editOrderId}` : "/salesman");
  const [editLoading, setEditLoading] = useState(isEdit);
  const { sendWhatsApp } = useWhatsAppSend();

  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [customerSearch, setCustomerSearch] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [showCustomerSearch, setShowCustomerSearch] = useState(false);
  // "+ New customer" inside the customer picker: the sheet shows the add form instead of the list.
  const [addingCustomer, setAddingCustomer] = useState(false);

  const [productSearch, setProductSearch] = useState("");
  const [products, setProducts] = useState<{ product: Product; variants: Variant[] }[]>([]);
  const [showProductSearch, setShowProductSearch] = useState(false);

  const [orderItems, setOrderItems] = useState<OrderItem[]>([]);
  // Photos only when a product has one (layout unchanged for shops without photos).
  const productsHaveImages = products.some((p) => isUsableImageUrl(p.product.image_url));
  const orderHasImages = orderItems.some((i) => isUsableImageUrl(i.product.image_url));
  const [orderNumber, setOrderNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const savingLockRef = useRef(false);
  const pendingOrderRef = useRef<PendingSalesmanOrder | null>(null);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Field Sales speed (Dec 2026): searches run when typing pauses, and an answer to an older
  // search (it can arrive after a newer one on mobile data) is dropped.
  const customerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const customerSearchSeqRef = useRef(0);
  const productSearchSeqRef = useRef(0);
  const productSearchAbortRef = useRef<AbortController | null>(null);
  const sizeGridLoadRef = useRef(0);
  const [showDraftDialog, setShowDraftDialog] = useState(false);
  // Hold (Dec 2026): park the order being booked on this phone, book another, start it again later.
  const [heldOrders, setHeldOrders] = useState<HeldSalesmanOrder<Customer, OrderItem>[]>([]);
  const [showHeldSheet, setShowHeldSheet] = useState(false);

  // Size Grid state
  const [showSizeGrid, setShowSizeGrid] = useState(false);
  // Full-screen photo (tap a product photo in the search list or an order line).
  const [photo, setPhoto] = useState<{ url: string; name: string } | null>(null);
  const openPhoto = (url: string | null | undefined, name: string) => (e: React.MouseEvent) => {
    if (!isUsableImageUrl(url)) return; // no photo: the tap opens the sizes as before
    e.stopPropagation();
    e.preventDefault();
    setPhoto({ url, name });
  };
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [selectedProductVariants, setSelectedProductVariants] = useState<Variant[]>([]);
  /** "Edit sizes" on a product already on the order: its quantities (size+colour → qty). */
  const [editingQty, setEditingQty] = useState<Record<string, number> | null>(null);
  const [editingName, setEditingName] = useState<string | null>(null);
  const [showNotes, setShowNotes] = useState(false);

  // Draft save hook for mobile resilience
  const {
    hasDraft,
    draftData,
    lastSaved,
    saveDraft,
    deleteDraft,
    updateCurrentData,
    startAutoSave,
    stopAutoSave,
  } = useDraftSave('salesman_sale_order');
  /** The "Unsaved Sale Order" question is asked once, for the draft found on opening. */
  const draftAskedRef = useRef(false);
  /** Resume / Start fresh was tapped (the dialog then closes by itself; that is not "Back"). */
  const draftChoiceRef = useRef(false);

  // Calculate totals
  const grossAmount = orderItems.reduce((sum, item) => sum + item.line_total, 0);
  const gstAmount = orderItems.reduce((sum, item) => {
    const baseAmount = item.line_total / (1 + item.gst_percent / 100);
    return sum + (item.line_total - baseAmount);
  }, 0);
  const netAmount = grossAmount;

  // A draft found on opening: ask once. The page's own auto-saves (every 30 s, and when the
  // phone screen turns off) also change the draft: they used to bring the question back over the
  // order being typed, again and again (Jindal Trading, Dec 2026).
  useEffect(() => {
    if (draftAskedRef.current) return;
    if (isEdit) {
      draftAskedRef.current = true; // editing a saved order: the new-order draft is not offered
      return;
    }
    if (lastSaved) {
      draftAskedRef.current = true; // this visit already saved its own draft
      return;
    }
    if (!hasDraft || !draftData) return;
    draftAskedRef.current = true;
    const items = Array.isArray(draftData.orderItems) ? draftData.orderItems : [];
    if (!shouldOfferSalesmanDraft(draftData, orderItems.length, readDismissedSalesmanDraft(currentOrganization?.id, user?.id))) {
      // Only a customer picked (no products), or a new order already started: nothing to ask.
      if (items.length === 0) void deleteDraft();
      return;
    }
    setShowDraftDialog(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asked once, on the draft found at opening
  }, [hasDraft, draftData, lastSaved]);

  // Start auto-save on mount (a new order only: an edit is saved to the order itself)
  useEffect(() => {
    if (isEdit) return;
    startAutoSave();
    return () => stopAutoSave();
  }, [startAutoSave, stopAutoSave, isEdit]);

  // Save draft when app goes to background (mobile-specific)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (isEdit) return;
      if (document.visibilityState === 'hidden' && orderItems.length > 0) {
        saveDraft({
          selectedCustomer,
          orderItems,
          notes,
          orderNumber,
        }, false);
      }
    };
    
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [orderItems, selectedCustomer, notes, orderNumber, saveDraft, isEdit]);

  // Keep a draft only of an order with products: a customer picked and Back pressed is not an
  // unsaved order (it used to ask "Unsaved Sale Order Found" on every next order). Removing
  // every product removes the draft too.
  const hadItemsRef = useRef(false);
  useEffect(() => {
    if (isEdit) return; // the new-order draft is left alone while a saved order is edited
    if (orderItems.length === 0 && hadItemsRef.current) {
      hadItemsRef.current = false;
      void deleteDraft();
    }
    if (orderItems.length > 0) {
      hadItemsRef.current = true;
      updateCurrentData({
        selectedCustomer,
        orderItems,
        notes,
        orderNumber,
      });
    } else {
      updateCurrentData(null);
    }
  }, [selectedCustomer, orderItems, notes, orderNumber, updateCurrentData, deleteDraft, isEdit]);

  useEffect(() => {
    if (currentOrganization?.id && !isEdit) {
      peekOrderNumberPreview();
    }
  }, [currentOrganization?.id, isEdit]);

  // Edit: load the saved order (lines, customer, notes). One the shop already accepted or
  // billed goes back to its page with the reason.
  useEffect(() => {
    if (!isEdit || !currentOrganization?.id || !editOrderId) return;
    let cancelled = false;
    void (async () => {
      try {
        const orgId = currentOrganization.id;
        const { data: order, error } = await supabase
          .from("sale_orders")
          .select("*")
          .eq("id", editOrderId)
          .eq("organization_id", orgId)
          .maybeSingle();
        if (error) throw error;
        const { data: lines, error: linesError } = await supabase
          .from("sale_order_items")
          .select("product_id, variant_id, product_name, size, color, barcode, order_qty, unit_price, mrp, discount_percent, gst_percent, line_total, fulfilled_qty")
          .eq("order_id", editOrderId)
          .is("deleted_at", null);
        if (linesError) throw linesError;
        if (cancelled) return;
        const block = salesmanOrderEditBlock(order, lines ?? [], {
          userId: user?.id,
          isManager: organizationRole === "admin" || organizationRole === "manager",
          hasRight: hasSpecialPermission(SALESMAN_EDIT_ORDER_RIGHT),
        });
        if (block || !order) {
          toast.error(block || "This order was not found.");
          navigate(`/salesman/order/${editOrderId}`, { replace: true });
          return;
        }
        const productIds = [...new Set((lines ?? []).map((l) => l.product_id).filter(Boolean))] as string[];
        const variantIds = [...new Set((lines ?? []).map((l) => l.variant_id).filter(Boolean))] as string[];
        const [productRows, variantRows] = await Promise.all([
          fetchInIdBatches<Product>(productIds, (ids) =>
            supabase
              .from("products")
              .select("id, product_name, brand, category, gst_per, purchase_gst_percent, sale_gst_percent, size_group_id, image_url")
              .eq("organization_id", orgId)
              .in("id", ids)
              .order("id") as never,
          ),
          fetchInIdBatches<Variant>(variantIds, (ids) =>
            supabase
              .from("product_variants")
              .select("id, product_id, size, color, barcode, mrp, sale_price, stock_qty")
              .eq("organization_id", orgId)
              .in("id", ids)
              .order("id") as never,
          ),
        ]);
        if (cancelled) return;
        const productById = new Map(productRows.map((p) => [p.id, p]));
        const variantById = new Map(variantRows.map((v) => [v.id, v]));
        setOrderItems(
          (lines ?? []).map((l) => {
            const qty = Number(l.order_qty) || 0;
            const unitPrice = Number(l.unit_price) || 0;
            const product: Product = productById.get(l.product_id) ?? {
              id: l.product_id,
              product_name: l.product_name,
              brand: null,
              category: null,
              gst_per: Number(l.gst_percent) || 0,
            };
            const known = l.variant_id ? variantById.get(l.variant_id) : undefined;
            const variant: Variant = known
              ? { ...known, product_name: product.product_name }
              : {
                  id: l.variant_id || crypto.randomUUID(),
                  product_id: l.product_id,
                  size: l.size,
                  color: l.color,
                  barcode: l.barcode,
                  mrp: Number(l.mrp) || 0,
                  sale_price: unitPrice,
                  stock_qty: 0,
                  isCustomSize: !l.variant_id,
                };
            return {
              id: crypto.randomUUID(),
              product,
              variant,
              quantity: qty,
              unit_price: unitPrice,
              discount_percent: Number(l.discount_percent) || 0,
              gst_percent: Number(l.gst_percent) || 0,
              line_total: Number(l.line_total) || unitPrice * qty,
              isCustomSize: !l.variant_id,
            };
          }),
        );
        setNotes(order.notes || "");
        setOrderNumber(order.order_number || "");
        if (order.customer_id) {
          await fetchCustomerById(order.customer_id);
        } else {
          setSelectedCustomer({
            id: "",
            customer_name: order.customer_name || "",
            phone: order.customer_phone ?? null,
            address: order.customer_address ?? null,
          });
        }
      } catch (err) {
        if (!cancelled) toast.error(err instanceof Error ? err.message : "Could not open this order");
      } finally {
        if (!cancelled) setEditLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per order
  }, [isEdit, editOrderId, currentOrganization?.id]);

  useEffect(() => {
    const customerId = searchParams.get("customerId");
    if (currentOrganization?.id && customerId) {
      fetchCustomerById(customerId);
    }
  }, [currentOrganization?.id, searchParams]);

  // Load draft data
  const loadDraftData = useCallback(() => {
    if (!draftData) return;
    draftChoiceRef.current = true;
    writeDismissedSalesmanDraft(currentOrganization?.id, user?.id, null);
    setSelectedCustomer(draftData.selectedCustomer || null);
    setOrderItems(draftData.orderItems || []);
    setNotes(draftData.notes || "");
    if (draftData.orderNumber) setOrderNumber(draftData.orderNumber);
    toast.success("Previous order restored");
    setShowDraftDialog(false);
  }, [draftData, currentOrganization?.id, user?.id]);

  // Start fresh - delete draft
  const handleStartFresh = useCallback(async () => {
    draftChoiceRef.current = true;
    writeDismissedSalesmanDraft(currentOrganization?.id, user?.id, null);
    await deleteDraft();
    setShowDraftDialog(false);
  }, [deleteDraft, currentOrganization?.id, user?.id]);

  const fyOrderPrefix = () => saleOrderFyPrefixIst();

  // Fallback when the atomic RPC is unavailable or its sequence has drifted
  // behind numbers already inserted by the old client-side max+1 path.
  const nextOrderNumberFromExisting = async (): Promise<string> => {
    const prefix = fyOrderPrefix();
    let maxSeq = 0;
    const pageSize = 1000;
    let offset = 0;

    while (currentOrganization?.id) {
      const { data: orders } = await supabase
        .from("sale_orders")
        .select("order_number")
        .eq("organization_id", currentOrganization.id)
        .ilike("order_number", `${prefix}%`)
        .range(offset, offset + pageSize - 1);

      if (!orders?.length) break;

      for (const order of orders) {
        const match = order.order_number?.match(/\/(\d+)$/);
        if (match) {
          const seq = parseInt(match[1], 10);
          if (seq > maxSeq) maxSeq = seq;
        }
      }

      if (orders.length < pageSize) break;
      offset += pageSize;
    }

    return `${prefix}${maxSeq + 1}`;
  };

  const peekOrderNumberPreview = async () => {
    if (!currentOrganization?.id) return;
    const { data, error } = await supabase.rpc("peek_sale_order_number", {
      p_organization_id: currentOrganization.id,
    });
    if (!error && data) {
      setOrderNumber(data);
      return;
    }
    if (error && !isMissingSaleOrderNumberRpc(error)) {
      console.warn("peek_sale_order_number failed, falling back:", error);
    }
    await generateOrderNumber();
  };

  const generateOrderNumber = async (): Promise<string> => {
    if (currentOrganization?.id) {
      const { data, error } = await supabase.rpc("generate_sale_order_number", {
        p_organization_id: currentOrganization.id,
      });
      if (!error && data) {
        setOrderNumber(data);
        return data;
      }
      if (error) {
        console.warn("generate_sale_order_number failed, falling back:", error);
      }
    }

    const fallback = await nextOrderNumberFromExisting();
    setOrderNumber(fallback);
    return fallback;
  };

  const fetchCustomerById = async (customerId: string) => {
    const { data } = await supabase
      .from("customers")
      .select("id, customer_name, phone, address, opening_balance")
      .eq("id", customerId)
      .single();

    if (data && currentOrganization?.id) {
      const scopeNow = customerScopeRef.current;
      if (scopeNow?.restricted && !customerInScope(scopeNow, customerId)) {
        setSelectedCustomer({ ...data, balance: undefined });
        return;
      }
      const snap = await fetchCustomerFinancialSnapshot(
        supabase,
        currentOrganization.id,
        customerId,
      );
      // Bills still unpaid (shop rule, Nov 2026: advance is not subtracted).
      setSelectedCustomer({ ...data, balance: snap.grossOutstandingDr });
    }
  };

  const searchCustomers = useCallback(async (term: string) => {
    const seq = ++customerSearchSeqRef.current;
    if (!term || term.length < 2) {
      setCustomers([]);
      return;
    }
    const orgId = currentOrganization?.id;
    if (!orgId) return;

    const { data } = await supabase
      .from("customers")
      .select("id, customer_name, phone, address, opening_balance")
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .or(`customer_name.ilike.${pgFilterValue(`%${term}%`)},phone.ilike.${pgFilterValue(`%${term}%`)}`)
      .limit(20);
    if (seq !== customerSearchSeqRef.current || !data) return;

    // Names first; the dues (a heavier calculation) fill in when they arrive.
    setCustomers(data.map((c) => ({ ...c, balance: undefined })));
    const scopeNow = customerScopeRef.current;
    const dueIds = data.map((c) => c.id).filter((id) => !scopeNow?.restricted || customerInScope(scopeNow, id));
    if (dueIds.length === 0) return;
    const snapMap = await fetchCustomerFinancialSnapshotMap(orgId, dueIds).catch(() => null);
    if (seq !== customerSearchSeqRef.current || !snapMap) return;
    setCustomers(data.map((c) => ({ ...c, balance: snapMap.get(c.id)?.grossOutstandingDr ?? 0 })));
  }, [currentOrganization?.id]);

  /** A customer picked before their dues arrived: work them out for the order card. */
  const pickCustomer = useCallback(
    (customer: Customer) => {
      setSelectedCustomer(customer);
      const orgId = currentOrganization?.id;
      if (customer.balance !== undefined || !orgId) return;
      const scopeNow = customerScopeRef.current;
      if (scopeNow?.restricted && !customerInScope(scopeNow, customer.id)) return;
      void fetchCustomerFinancialSnapshot(supabase, orgId, customer.id)
        .then((snap) =>
          setSelectedCustomer((cur) => (cur?.id === customer.id ? { ...cur, balance: snap.grossOutstandingDr } : cur)),
        )
        .catch(() => undefined);
    },
    [currentOrganization?.id],
  );

  // ---- Hold / start again (held orders are kept on this phone) ----
  const orgIdForHold = currentOrganization?.id;
  const userIdForHold = user?.id;
  const refreshHeldOrders = useCallback(() => {
    setHeldOrders(readHeldOrders<Customer, OrderItem>(orgIdForHold, userIdForHold));
  }, [orgIdForHold, userIdForHold]);
  useEffect(() => {
    if (isEdit) return;
    refreshHeldOrders();
    window.addEventListener(HELD_ORDERS_CHANGED_EVENT, refreshHeldOrders);
    window.addEventListener("storage", refreshHeldOrders);
    return () => {
      window.removeEventListener(HELD_ORDERS_CHANGED_EVENT, refreshHeldOrders);
      window.removeEventListener("storage", refreshHeldOrders);
    };
  }, [isEdit, refreshHeldOrders]);
  // My Orders → "Held orders": open the list straight away.
  const heldParamOpenedRef = useRef(false);
  useEffect(() => {
    if (isEdit || heldParamOpenedRef.current || searchParams.get("held") !== "1") return;
    if (!orgIdForHold || !userIdForHold) return;
    heldParamOpenedRef.current = true;
    if (readHeldOrders(orgIdForHold, userIdForHold).length > 0) setShowHeldSheet(true);
  }, [isEdit, searchParams, orgIdForHold, userIdForHold]);

  /** Puts the order on screen on hold and clears the screen for the next order. */
  const holdCurrentOrder = useCallback(
    (quiet = false): boolean => {
      if (isEdit || orderItems.length === 0) return false;
      const held = addHeldOrder<Customer, OrderItem>(orgIdForHold, userIdForHold, {
        selectedCustomer,
        orderItems,
        notes,
      });
      if (!held) {
        toast.error("Could not hold the order on this phone. Save it instead.");
        return false;
      }
      draftChoiceRef.current = true;
      setSelectedCustomer(null);
      setOrderItems([]);
      setNotes("");
      setShowNotes(false);
      void deleteDraft();
      if (!quiet) {
        toast.success(
          `Order${selectedCustomer ? ` for ${selectedCustomer.customer_name}` : ""} is on hold. Tap "Held" at the top to start it again.`,
        );
      }
      return true;
    },
    [isEdit, orderItems, selectedCustomer, notes, orgIdForHold, userIdForHold, deleteDraft],
  );

  /** Brings a held order back on screen; the order on screen (if any) goes on hold in its place. */
  const resumeHeldOrder = useCallback(
    (id: string) => {
      if (orderItems.length > 0 && !holdCurrentOrder(true)) return;
      const held = takeHeldOrder<Customer, OrderItem>(orgIdForHold, userIdForHold, id);
      if (!held) {
        refreshHeldOrders();
        return;
      }
      draftChoiceRef.current = true;
      setShowDraftDialog(false);
      setOrderItems(held.orderItems || []);
      setNotes(held.notes || "");
      setShowHeldSheet(false);
      // The customer's dues may have changed since the order was held: work them out again.
      if (held.selectedCustomer) pickCustomer({ ...held.selectedCustomer, balance: undefined });
      else setSelectedCustomer(null);
      toast.success(
        orderItems.length > 0 ? "Order started again. The order you were booking is now on hold." : "Order started again",
      );
    },
    [orderItems.length, holdCurrentOrder, orgIdForHold, userIdForHold, refreshHeldOrders, pickCustomer],
  );

  const deleteHeldOrder = useCallback(
    (id: string) => {
      takeHeldOrder(orgIdForHold, userIdForHold, id);
      refreshHeldOrders();
    },
    [orgIdForHold, userIdForHold, refreshHeldOrders],
  );

  const searchProducts = useCallback(async (rawTerm: string) => {
    const term = rawTerm.trim();
    // One letter matched nearly every item (a slow full read over mobile data); two at least,
    // same as the Sale Bill search.
    if (!term || term.length < 2) {
      productSearchAbortRef.current?.abort();
      ++productSearchSeqRef.current;
      setProducts([]);
      return;
    }

    if (!currentOrganization?.id) return;
    const seq = ++productSearchSeqRef.current;
    const stale = () => seq !== productSearchSeqRef.current;
    // The search for the text typed before is cancelled, not left to finish on a slow line.
    productSearchAbortRef.current?.abort();
    const abort = new AbortController();
    productSearchAbortRef.current = abort;

    try {
      // Products by name / style / brand / category, and variants by barcode / colour, at the same
      // time (they used to wait for each other: one more trip over mobile data per search).
      // Same active + not-deleted gate on both.
      const [{ data: matchingProducts, error: productsError }, { data: barcodeVariants }] = await Promise.all([
        supabase
          .from("products")
          .select("id, product_name, brand, category, gst_per, style, size_group_id, image_url")
          .eq("organization_id", currentOrganization.id)
          .eq("status", "active")
          .is("deleted_at", null)
          .or(`product_name.ilike.${pgFilterValue(`%${term}%`)},style.ilike.${pgFilterValue(`%${term}%`)},brand.ilike.${pgFilterValue(`%${term}%`)},category.ilike.${pgFilterValue(`%${term}%`)}`)
          .limit(50)
          .abortSignal(abort.signal),
        supabase
          .from("product_variants")
          .select(`
            id, size, color, barcode, mrp, sale_price, stock_qty, product_id,
            products!inner(id, product_name, brand, category, gst_per, organization_id, size_group_id, image_url, color, style)
          `)
          .eq("organization_id", currentOrganization.id)
          .eq("products.organization_id", currentOrganization.id)
          .eq("products.status", "active")
          .is("deleted_at", null)
          .is("products.deleted_at", null)
          .or(`barcode.ilike.${pgFilterValue(`%${term}%`)},color.ilike.${pgFilterValue(`%${term}%`)}`)
          .eq("active", true)
          .order("stock_qty", { ascending: false })
          .limit(50)
          .abortSignal(abort.signal),
      ]);
      if (stale()) return;

      if (productsError) {
        console.error("Product search error:", productsError);
        return;
      }

      const productIds = matchingProducts?.map(p => p.id) || [];

      // Fetch variants for matching products
      let productVariants: any[] = [];
      if (productIds.length > 0) {
        const { data: variants, error: variantsError } = await supabase
          .from("product_variants")
          .select(`
            id, size, color, barcode, mrp, sale_price, stock_qty, product_id,
            products!inner(id, product_name, brand, category, gst_per, organization_id, size_group_id, image_url, color, style)
          `)
          .eq("organization_id", currentOrganization.id)
          .eq("products.organization_id", currentOrganization.id)
          .eq("products.status", "active")
          .is("deleted_at", null)
          .is("products.deleted_at", null)
          .in("product_id", productIds)
          .eq("active", true)
          .order("stock_qty", { ascending: false })
          .limit(300)
          .abortSignal(abort.signal);

        if (!variantsError && variants) {
          productVariants = variants;
        }
        if (stale()) return;
      }

      // Combine and dedupe results
      const allVariants = [...(barcodeVariants || []), ...productVariants];
      const uniqueVariants = allVariants.filter((v, i, arr) => 
        arr.findIndex(x => x.id === v.id) === i
      );

      // Group variants by product name (merge products with same name but different MRPs). A size
      // saved as its own product (its size is a word of its name) goes under its article instead,
      // so "1990 (2945) 8 BROWN" and "1990 (2845) 6 TAN" are one result, like the Windows search.
      const productMap = new Map<string, { product: Product; variants: Variant[]; names: Set<string> }>();
      const byBrand = searchByBrandRef.current;
      const groupKeyOf = (v: any): { key: string; article: string | null } => {
        const name = String(v.products.product_name ?? "");
        const sizeless = articleNameOf(name, [v.size], []);
        if (sizeless === name) {
          // One result per article, whatever its size groups and MRPs: the size sheet shows each
          // size group and MRP as its own section (Dec 2026). With "a separate row for each
          // brand", one result per article and brand.
          const key = fieldSalesNameGroupKey(name, null, false);
          return { key: byBrand ? `${key}|brand:${sameProductName(v.products.brand)}` : key, article: null };
        }
        const article = articleNameOf(name, [v.size], [v.color, v.products.color]);
        return { key: `article:${articleKeyOf(article, v.products.brand, v.products.category)}`, article };
      };
      uniqueVariants.forEach((v: any) => {
        const { key: groupKey, article } = groupKeyOf(v);
        if (!productMap.has(groupKey)) {
          productMap.set(groupKey, {
            product: {
              ...(v.products as Product),
              ...(article
                ? { articleKey: groupKey, articleName: article, articleProductIds: [] }
                : { groupBrands: [], ...(byBrand ? { groupByBrand: true } : {}) }),
            },
            variants: [],
            names: new Set(),
          });
        }
        const existing = productMap.get(groupKey)!;
        existing.names.add(String(v.products.product_name ?? ""));
        if (existing.product.groupBrands && v.products.brand && !existing.product.groupBrands.includes(v.products.brand)) {
          existing.product.groupBrands.push(v.products.brand);
        }
        if (existing.product.articleProductIds && !existing.product.articleProductIds.includes(v.product_id)) {
          existing.product.articleProductIds.push(v.product_id);
        }
        // Same-name products (different MRP): show the first photo any of them has.
        if (!existing.product.image_url && v.products?.image_url) {
          existing.product = { ...existing.product, image_url: v.products.image_url };
        }
        // Avoid duplicate variants when merging
        if (!existing.variants.some(ev => ev.id === v.id)) {
          existing.variants.push({
            id: v.id,
            product_id: v.product_id,
            product_name: v.products?.product_name,
            size: v.size,
            color: v.color,
            barcode: v.barcode,
            mrp: v.mrp,
            sale_price: v.sale_price,
            // Oversold (negative) rows count as 0 so totals match the old in-stock-only list
            stock_qty: Math.max(0, v.stock_qty || 0),
          } as Variant);
        }
      });

      type VariantWithProduct = { id: string; product_id: string; color: string | null; products: { product_name: string; color?: string | null } };
      const variantsWithProduct = uniqueVariants as VariantWithProduct[];

      // The typed article first: exact name / barcode, then name starts with, then barcode starts
      // with (an article sorts and shows by its article name). See fieldSalesSearchRank.ts.
      const sortedProducts = sortFieldSalesSearchResults(
        Array.from(productMap.values()).map(({ product, variants, names }) => ({
          product: product.articleName && names.size > 1 ? { ...product, product_name: product.articleName } : product,
          variants,
        })),
        term,
      );

      // Multi-term client-side filtering
      const searchTerms = term.toLowerCase().split(/\s+/).filter(Boolean);
      const filtered = searchTerms.length > 1
        ? sortedProducts.filter(({ product, variants }) => {
            const haystack = `${product.product_name} ${product.brand || ''} ${product.category || ''}`.toLowerCase();
            const variantHaystack = variants.map(v => `${v.color} ${v.size} ${v.barcode}`).join(' ').toLowerCase();
            const combined = `${haystack} ${variantHaystack}`;
            return searchTerms.every(t => combined.includes(t));
          })
        : sortedProducts;

      // Results on screen now; colour photos (for products with no main photo) follow.
      setProducts(filtered);
      const colorMap = await fetchColorImageMap(
        currentOrganization.id,
        [...new Set(variantsWithProduct.map((v) => v.product_id))],
      );
      if (stale() || colorMap.size === 0) return;
      const productColor = new Map(variantsWithProduct.map((v) => [v.product_id, v.products?.color || ""]));
      let changed = false;
      const withPhotos = filtered.map((entry) => {
        if (entry.product.image_url) return entry;
        const url = entry.variants
          .map((v) => colorMap.get(colorKey(v.product_id, v.color || productColor.get(v.product_id) || "")))
          .find(Boolean);
        if (!url) return entry;
        changed = true;
        return { ...entry, product: { ...entry.product, image_url: url } };
      });
      if (changed) setProducts(withPhotos);
    } catch (error) {
      console.error("Product search error:", error);
      if (!stale()) setProducts([]);
    }
  }, [currentOrganization?.id]);

  const addItem = (product: Product, variant: Variant, qty: number = 1) => {
    setOrderItems((prevItems) => {
      const existingIndex = prevItems.findIndex(item => item.variant.id === variant.id);

      if (existingIndex >= 0) {
        const updated = [...prevItems];
        const currentItem = updated[existingIndex];
        const newQty = currentItem.quantity + qty;

        updated[existingIndex] = {
          ...currentItem,
          quantity: newQty,
          line_total: newQty * currentItem.unit_price,
        };

        return updated;
      }

      const unitPrice = variant.sale_price || variant.mrp || 0;
      const newItem: OrderItem = {
        id: crypto.randomUUID(),
        product,
        variant,
        quantity: qty,
        unit_price: unitPrice,
        discount_percent: 0,
        gst_percent: product.sale_gst_percent || product.gst_per || 0,
        line_total: unitPrice * qty,
        isCustomSize: variant.isCustomSize || false,
      };

      return [...prevItems, newItem];
    });
  };

  const openSizeGrid = (product: Product, variants: Variant[]) => {
    const loadId = ++sizeGridLoadRef.current;
    setEditingQty(null);
    setEditingName(null);
    setSelectedProduct(product);
    setSelectedProductVariants(asOrderVariants(variantsForSalesmanSizeGrid(variants)));
    setShowSizeGrid(true);
    setProductSearch("");
    setProducts([]);
    setShowProductSearch(false);
    void loadFullSizeGrid(product, loadId);
  };

  /** Reopen the size sheet for a product on the order, with its quantities filled in. */
  const editSizes = (group: OrderGroup) => {
    // A booked "No stock" box (size never imported) is one of the sheet's boxes again.
    const gridItems = group.items.filter((item) => !item.isCustomSize || item.variant.missingSize);
    const first = (gridItems[0] ?? group.items[0]).product;
    const qty: Record<string, number> = {};
    for (const item of gridItems) {
      // Size + colour + price: the same size can be on the order from two price lots.
      const key = sizeLotQtyKey(item.variant.size, item.variant.color || "", item.variant.sale_price || item.unit_price);
      qty[key] = (qty[key] || 0) + item.quantity;
    }
    const loadId = ++sizeGridLoadRef.current;
    setEditingQty(qty);
    setEditingName(group.key);
    setSelectedProduct(first);
    setSelectedProductVariants(gridItems.map((item) => item.variant));
    setShowSizeGrid(true);
    // Stock as it is on the shelf: this product's own lines are being replaced, not added to.
    void loadFullSizeGrid(first, loadId, true);
  };

  const removeGroup = (group: OrderGroup) => {
    const ids = new Set(group.items.map((item) => item.id));
    setOrderItems((prev) => prev.filter((item) => !ids.has(item.id)));
  };

  const loadFullSizeGrid = async (product: Product, loadId: number, editing = false) => {
    const orgId = currentOrganization?.id;
    if (!orgId) return;
    try {
      type ProductRow = { id: string; product_name: string; color: string | null; size_group_id: string | null; brand?: string | null; category?: string | null };
      let siblingRows: ProductRow[] = [];
      if (product.articleKey && product.articleName) {
        // Each size its own product: every product of the article (the search may have shown
        // only some). Names start with the article; the article check below drops the rest.
        let q = supabase
          .from("products")
          .select("id, product_name, color, size_group_id, brand, category")
          .eq("organization_id", orgId)
          .eq("status", "active")
          .is("deleted_at", null)
          .ilike("product_name", articleNamePrefixPattern(product.articleName));
        q = product.brand ? q.eq("brand", product.brand) : q.is("brand", null);
        const { data, error } = await q.order("id").limit(1000);
        if (error) throw error;
        siblingRows = (data || []) as ProductRow[];
      } else {
        // The same name saved again at another price (a new lot): every size of every lot. Names
        // that differ only by capitals or spaces ("959" / "959 ") are the same article.
        const { data: siblings, error: siblingError } = await supabase
          .from("products")
          .select("id, product_name, color, size_group_id, brand")
          .eq("organization_id", orgId)
          .eq("status", "active")
          .is("deleted_at", null)
          .ilike("product_name", articleNamePrefixPattern(product.product_name.trim()))
          .order("id")
          .limit(1000);
        if (siblingError) throw siblingError;
        const want = sameProductName(product.product_name);
        // Grouped by size group: every brand's product of the name; only this group's sizes are
        // kept once the sizes are loaded (below).
        siblingRows = ((siblings || []) as ProductRow[]).filter(
          (row) =>
            sameProductName(row.product_name) === want &&
            // A brand's own result: that brand's products only (G&D SPUNK, not WELCOME SPUNK).
            (!product.groupByBrand || sameProductName(row.brand) === sameProductName(product.brand)),
        );
      }

      let productRows: ProductRow[] = siblingRows.length
        ? siblingRows
        : [{ id: product.id, product_name: product.product_name, color: null, size_group_id: product.size_group_id ?? null }];
      const productIds = [
        ...new Set(productRows.map((row) => row.id).concat(product.id, product.articleProductIds ?? [])),
      ];

      type RawVariant = {
        id: string;
        size: string | null;
        color: string | null;
        barcode: string | null;
        mrp: number | null;
        sale_price: number | null;
        pur_price: number | null;
        stock_qty: number | null;
        product_id: string;
      };
      // All sizes, out-of-stock included, so salesmen can book any size (in id batches: an
      // article can be many products).
      let raw: RawVariant[] = (
        await fetchInIdBatches<RawVariant>(productIds, (ids) =>
          supabase
            .from("product_variants")
            .select("id, size, color, barcode, mrp, sale_price, pur_price, stock_qty, product_id")
            .eq("organization_id", orgId)
            .in("product_id", ids)
            .eq("active", true)
            .is("deleted_at", null)
            .order("id") as never,
        )
      ).map((row) => ({ ...row, stock_qty: Math.max(0, row.stock_qty || 0) })); // oversold rows count as 0

      if (product.articleKey) {
        // Keep the products whose own name makes the same article (not "19905 …" for "1990").
        const rowById = new Map(productRows.map((row) => [row.id, row]));
        const keep = new Set<string>();
        for (const v of raw) {
          const row = rowById.get(v.product_id);
          if (!row) {
            keep.add(v.product_id); // found by the search itself
            continue;
          }
          const article = articleNameOf(row.product_name, [v.size], [v.color, row.color]);
          if (`article:${articleKeyOf(article, row.brand, row.category)}` === product.articleKey) keep.add(v.product_id);
        }
        raw = raw.filter((v) => keep.has(v.product_id));
        productRows = productRows.filter((row) => keep.has(row.id));
      } else if (product.groupBySizeGroup) {
        // A size-group result: the sizes of this size group only, from every product of the name
        // (a product's own group, or the group its sizes belong to — stockSearchGrouping.ts).
        const wantGroup = product.size_group_id ?? null;
        const ownGroup = new Map(productRows.map((row) => [row.id, row.size_group_id ?? null]));
        const sizesOf = new Map<string, string[]>();
        for (const v of raw) sizesOf.set(v.product_id, [...(sizesOf.get(v.product_id) ?? []), v.size ?? ""]);
        const splitOf = new Map<string, Map<string, string | null>>();
        raw = raw.filter((v) => {
          const own = ownGroup.get(v.product_id) ?? null;
          let split = splitOf.get(v.product_id);
          if (!split) {
            split = splitSizesBySizeGroup(own, sizesOf.get(v.product_id) ?? [], shopSizeGroups);
            splitOf.set(v.product_id, split);
          }
          return (split.get(groupSizeKey(v.size)) ?? own) === wantGroup;
        });
        const kept = new Set(raw.map((v) => v.product_id));
        // Each box is labelled and ordered by this result's size group.
        productRows = productRows.filter((row) => kept.has(row.id)).map((row) => ({ ...row, size_group_id: wantGroup }));
      }
      if (sizeGridLoadRef.current !== loadId || raw.length === 0) return;

      const cartQtyByVariant = new Map<string, number>();
      for (const item of orderItems) {
        if (editing || !item.variant?.id || item.isCustomSize) continue;
        cartQtyByVariant.set(item.variant.id, (cartQtyByVariant.get(item.variant.id) || 0) + item.quantity);
      }
      const sizeGroupId =
        product.size_group_id ||
        productRows.find((row) => row.size_group_id)?.size_group_id ||
        null;
      // Each colour card in the sheet shows that colour's photo.
      const colorMap = await fetchColorImageMap(orgId, productIds);
      if (sizeGridLoadRef.current !== loadId) return;
      const productColor = new Map(productRows.map((row) => [row.id, row.color ?? ""]));
      const colorImages: Record<string, string> = {};
      for (const v of raw) {
        const col = (v.color || productColor.get(v.product_id) || "").trim();
        const url = colorMap.get(colorKey(v.product_id, col));
        if (url && !colorImages[col.toLowerCase()]) colorImages[col.toLowerCase()] = url;
      }
      const firstColorPhoto = Object.values(colorImages)[0] ?? null;
      setSelectedProduct((current) =>
        current?.id === product.id
          ? {
              ...current,
              size_group_id: sizeGroupId,
              colorImages,
              image_url: current.image_url || firstColorPhoto,
            }
          : current,
      );
      let cells = variantsForSalesmanSizeGrid(raw, {
        cartQtyByVariant,
        products: productRows,
      });
      if (!product.groupBySizeGroup && shopSizeGroups.length > 0) {
        // A product saved with sizes of two size groups ("1-6" holding 1-11): each size goes to
        // its own group's section of the sheet (stockSearchGrouping.ts).
        const ownGroup = new Map(productRows.map((row) => [row.id, row.size_group_id ?? null]));
        const sizesOf = new Map<string, string[]>();
        for (const v of raw) sizesOf.set(v.product_id, [...(sizesOf.get(v.product_id) ?? []), v.size ?? ""]);
        const splitOf = new Map<string, Map<string, string | null>>();
        cells = cells.map((cell) => {
          const pid = cell.product_id;
          if (!pid || !ownGroup.get(pid)) return cell;
          let split = splitOf.get(pid);
          if (!split) {
            split = splitSizesBySizeGroup(ownGroup.get(pid), sizesOf.get(pid) ?? [], shopSizeGroups);
            splitOf.set(pid, split);
          }
          const group = split.get(groupSizeKey(cell.size));
          return group && group !== cell.size_group_id ? { ...cell, size_group_id: group } : cell;
        });
      }
      // Sizes never imported (an Excel import of only the sizes in stock): a "No stock" box from the
      // size group and from the article's other colours, booked like "Add another size".
      const brandById = new Map(productRows.map((row) => [row.id, row.brand ?? null]));
      const groupSizesById = new Map(
        shopSizeGroups.map((g) => [
          g.id,
          Array.isArray(g.sizes) ? g.sizes.filter((s): s is string | number => typeof s === "string" || typeof s === "number").map(String) : [],
        ]),
      );
      const missing = missingSizeCells(cells, {
        groupSizes: (id) => groupSizesById.get(id),
        brandOf: (id) => brandById.get(id),
      });
      setSelectedProductVariants(asOrderVariants([...cells, ...missing]));
    } catch (error) {
      console.error("Salesman size grid load failed", error);
    }
  };

  const handleSizeGridConfirm = (items: Array<{ variant: Variant; qty: number }>) => {
    if (!selectedProduct) return;

    // Editing: the sheet's quantities replace this product's size lines (extra sizes typed in
    // for the order are kept).
    if (editingName) {
      const key = editingName;
      setOrderItems((prev) =>
        prev.filter((item) => (item.isCustomSize && !item.variant.missingSize) || orderGroupKey(item) !== key),
      );
    }

    items.forEach(({ variant, qty }) => {
      // For custom sizes, variant already has isCustomSize flag
      const fullVariant: Variant = {
        ...variant,
        product_id: variant.product_id || selectedProduct.id,
        mrp: variant.mrp || variant.sale_price || 0,
        sale_price: variant.sale_price || 0,
        stock_qty: variant.stock_qty || 0,
        isCustomSize: variant.isCustomSize || false,
      };
      addItem(
        {
          ...selectedProduct,
          id: fullVariant.product_id || selectedProduct.id,
          // An article's sizes are different products: each line keeps its own product name.
          product_name: variant.product_name || selectedProduct.product_name,
        },
        fullVariant,
        qty,
      );
    });
    
    setShowSizeGrid(false);
    setSelectedProduct(null);
    setSelectedProductVariants([]);
    setEditingQty(null);
    setEditingName(null);
  };

  const removeItem = (itemId: string) => {
    setOrderItems(orderItems.filter(item => item.id !== itemId));
  };

  const saveOrder = async (shareAfter: boolean = false) => {
    if (editLoading) return; // the saved order is still loading
    if (savingLockRef.current) return;
    savingLockRef.current = true;

    if (!selectedCustomer) {
      savingLockRef.current = false;
      toast.error("Please select a customer");
      return;
    }
    if (orderItems.length === 0) {
      savingLockRef.current = false;
      toast.error("Please add at least one item");
      return;
    }

    // Validate no items have zero quantity
    const zeroQtyItems = orderItems.filter(item => item.quantity <= 0);
    if (zeroQtyItems.length > 0) {
      savingLockRef.current = false;
      const itemNames = zeroQtyItems.map(item => 
        `${item.product.product_name} (${item.variant.size})`
      ).join(", ");
      toast.error(`Invalid quantity for: ${itemNames}`);
      return;
    }
    // No internet: say so plainly. The order stays on the phone as a draft (saved as he types).
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      savingLockRef.current = false;
      if (!isEdit) void saveDraft({ selectedCustomer, orderItems, notes, orderNumber }, false);
      toast.error(
        isEdit
          ? "No internet. Stay on this page and tap Save again when you are online."
          : "No internet. The order is kept as a draft on this phone — tap Save again when you are online.",
      );
      return;
    }

    // Validate total quantity is greater than zero
    const totalQuantity = orderItems.reduce((sum, item) => sum + item.quantity, 0);
    if (totalQuantity <= 0) {
      savingLockRef.current = false;
      toast.error("Order must have at least one item with quantity greater than 0");
      return;
    }

    setSaving(true);
    if (isEdit && editOrderId) {
      try {
        const lines: SalesmanOrderEditLine[] = orderItems.map((item) => ({
          product_id: item.product.id,
          variant_id: item.isCustomSize ? null : item.variant.id,
          product_name: item.product.product_name,
          size: item.variant.size,
          color: item.variant.color,
          barcode: item.isCustomSize ? null : item.variant.barcode,
          order_qty: item.quantity,
          unit_price: item.unit_price,
          mrp: item.variant.mrp || item.unit_price,
          discount_percent: item.discount_percent,
          gst_percent: item.gst_percent,
          line_total: item.line_total,
        }));
        await saveSalesmanOrderEdit(
          supabase as never,
          editOrderId,
          { gross_amount: grossAmount, discount_amount: 0, gst_amount: gstAmount, net_amount: netAmount, notes },
          lines,
        );
        toast.success("Order updated");
        if (shareAfter && selectedCustomer.phone) {
          const itemsList = orderItems
            .map((i) => `• ${i.product.product_name}${i.variant.color ? ` - ${i.variant.color}` : ""} (${i.variant.size}) x ${i.quantity} = ₹${i.line_total.toLocaleString("en-IN")}`)
            .join("\n");
          await sendWhatsApp(
            selectedCustomer.phone,
            `🛒 *Sales Order (updated)*\n\nOrder No: ${orderNumber}\nCustomer: ${selectedCustomer.customer_name}\n\n*Items:*\n${itemsList}\n\n*Total: ₹${netAmount.toLocaleString("en-IN")}*`,
          );
        }
        navigate(`/salesman/order/${editOrderId}`, { replace: true });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "The order was not saved");
      } finally {
        savingLockRef.current = false;
        setSaving(false);
      }
      return;
    }
    try {
      const cartLines = orderItems.map((item) => ({
        product_id: item.product.id,
        variant_id: item.isCustomSize ? null : item.variant.id,
        product_name: item.product.product_name,
        size: item.variant.size,
        color: item.variant.color,
        barcode: item.isCustomSize ? null : item.variant.barcode,
        order_qty: item.quantity,
        unit_price: item.unit_price,
        mrp: item.variant.mrp || item.unit_price,
        discount_percent: item.discount_percent,
        gst_percent: item.gst_percent,
        line_total: item.line_total,
      }));
      const cartFingerprint = salesmanOrderCartFingerprint(cartLines, netAmount);
      const buildItems = (orderId: string): SalesmanOrderItemRow[] =>
        cartLines.map((line) => ({
          ...line,
          order_id: orderId,
          pending_qty: line.order_qty,
          fulfilled_qty: 0,
          hsn_code: null,
        }));

      let freshOrderNumber: string;
      const pending = pendingOrderToFinish(pendingOrderRef.current, selectedCustomer.id);
      if (pending) {
        // The last Save made the order row but its lines did not arrive: finish that order.
        freshOrderNumber = pending.orderNumber;
        await finishPendingSalesmanOrder(
          supabase as never,
          pending,
          cartFingerprint,
          { gross_amount: grossAmount, discount_amount: 0, gst_amount: gstAmount, net_amount: netAmount, notes },
          buildItems(pending.id),
        );
      } else {
        pendingOrderRef.current = null;
        freshOrderNumber = await generateOrderNumber();
        let order: { id: string } | null = null;
        let insertError: { code?: string; message?: string } | null = null;

        // Match desktop SaleOrderEntry: retry on unique order_number collisions.
        // After a couple of RPC attempts, jump to max(existing)+1 in case the
        // bill_number sequence lagged behind salesman orders created the old way.
        for (let attempt = 0; attempt < 5; attempt++) {
          if (attempt > 0) {
            freshOrderNumber = attempt >= 2
              ? await nextOrderNumberFromExisting()
              : await generateOrderNumber();
          }

          const { data, error: orderError } = await supabase
            .from("sale_orders")
            .insert({
              organization_id: currentOrganization!.id,
              order_number: freshOrderNumber,
              order_date: new Date().toISOString(),
              customer_id: selectedCustomer.id,
              customer_name: selectedCustomer.customer_name,
              customer_phone: selectedCustomer.phone,
              customer_address: selectedCustomer.address,
              gross_amount: grossAmount,
              discount_amount: 0,
              gst_amount: gstAmount,
              net_amount: netAmount,
              status: "pending",
              notes,
              created_by: user!.id,
              salesman: user!.email,
            })
            .select("id")
            .single();

          if (!orderError && data) {
            order = data;
            break;
          }

          insertError = orderError;
          if (!isSaleOrderNumberConflict(orderError)) throw orderError;
        }

        if (!order) throw insertError;

        // Remember the order row until its lines are in: a Save after a failure finishes it.
        pendingOrderRef.current = {
          id: order.id,
          orderNumber: freshOrderNumber,
          customerId: selectedCustomer.id,
          cartFingerprint,
        };

        const { error: itemsError } = await supabase
          .from("sale_order_items")
          .insert(buildItems(order.id));

        if (itemsError) throw itemsError;
      }
      pendingOrderRef.current = null;

      // Clear draft after successful save
      await deleteDraft();

      toast.success("Order saved successfully!");
      // The customer is now one of this salesman's (own-customers rule, SQL 168).
      void queryClient.invalidateQueries({ queryKey: [FIELD_SALES_CUSTOMER_SCOPE_QUERY_KEY, currentOrganization?.id] });

      if (shareAfter && selectedCustomer.phone) {
        const itemsList = orderItems.map(i => {
          const colorPart = i.variant.color ? ` - ${i.variant.color}` : '';
          return `• ${i.product.product_name}${colorPart} (${i.variant.size}) x ${i.quantity} = ₹${i.line_total.toLocaleString("en-IN")}`;
        }).join("\n");

        const message = `🛒 *Sales Order Confirmation*\n\n` +
          `Order No: ${freshOrderNumber}\n` +
          `Customer: ${selectedCustomer.customer_name}\n\n` +
          `*Items:*\n${itemsList}\n\n` +
          `*Total: ₹${netAmount.toLocaleString("en-IN")}*\n\n` +
          `Thank you for your order!`;

        await sendWhatsApp(selectedCustomer.phone, message);
      }

      navigate("/salesman/orders", { replace: true });
    } catch (error: any) {
      console.error("Error saving order:", error);
      toast.error(
        isSaleOrderNumberConflict(error)
          ? "Order number already used. Please tap Save again."
          : (error.message || "Failed to save order")
      );
    } finally {
      savingLockRef.current = false;
      setSaving(false);
    }
  };

  // One card per product: its sizes grouped by colour, like the order is spoken ("PUL206, black, 6 of size 4…").
  const orderGroups = useMemo(
    () => groupOrderItems(orderItems, (id) => sizeGroupNameById.get(id)),
    [orderItems, sizeGroupNameById],
  );
  const totalPieces = orderItems.reduce((sum, item) => sum + item.quantity, 0);
  // A draft saved by an older app may lack a figure (the customer's due): show ₹0, never crash.
  const rupees = (n: number | null | undefined) => `₹${(Number(n) || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

  return (
    <div className="flex min-h-full flex-col bg-slate-50" data-testid="fs-order-entry" data-editing={isEdit ? "1" : undefined}>
      {editLoading ? (
        <div className="fixed inset-x-0 top-1/3 z-30 mx-auto w-fit rounded-full bg-slate-900/85 px-4 py-2 text-sm text-white" data-testid="fs-order-edit-loading">
          Opening the order…
        </div>
      ) : null}
      {/* App bar + customer */}
      <div
        className="sticky top-0 z-20 bg-gradient-to-r from-orange-700 to-orange-600 text-white shadow-sm"
        style={{ paddingTop: FIELD_SALES_SAFE_TOP }}
      >
        <div className="flex h-14 items-center gap-1 px-1.5">
          <button
            type="button"
            onClick={goBack}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full active:bg-white/20"
            aria-label="Back"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[17px] font-semibold leading-tight">{isEdit ? "Edit Order" : "New Order"}</h1>
            <p className="truncate text-xs leading-tight text-white/80">{orderNumber || "…"}</p>
          </div>
          {totalPieces > 0 && (
            <span className="mr-2 shrink-0 rounded-full bg-white/20 px-3 py-1 text-xs font-bold tabular-nums">
              {totalPieces} pcs
            </span>
          )}
          {!isEdit && heldOrders.length > 0 && (
            <button
              type="button"
              onClick={() => setShowHeldSheet(true)}
              className="mr-1.5 flex h-8 shrink-0 items-center gap-1 rounded-full bg-amber-300 px-3 text-xs font-bold text-amber-950 shadow-sm active:bg-amber-400"
              data-testid="fs-held-orders-button"
            >
              <PauseCircle className="h-4 w-4" />
              Held {heldOrders.length}
            </button>
          )}
        </div>

        <div className="px-3 pb-3">
          <button
            type="button"
            // An order being edited keeps its customer (a new customer is a new order).
            onClick={() => {
              if (!isEdit) setShowCustomerSearch(true);
            }}
            className={cn(
              "flex w-full items-center gap-3 rounded-2xl bg-white px-3 py-2.5 text-left text-slate-900 shadow-sm active:bg-slate-50",
              !selectedCustomer && "ring-2 ring-white/60",
            )}
            data-testid="fs-customer-card"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-orange-100 text-orange-600">
              <User className="h-5 w-5" />
            </span>
            {selectedCustomer ? (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold leading-tight">{selectedCustomer.customer_name}</span>
                  <span className="block truncate text-xs leading-tight text-slate-500">
                    {selectedCustomer.phone || "No phone"}
                    {canSeeDue(selectedCustomer.id) && " · "}
                    {canSeeDue(selectedCustomer.id) && <span
                      className={
                        selectedCustomer.balance === undefined
                          ? "font-semibold text-slate-400"
                          : selectedCustomer.balance > 0
                            ? "font-semibold text-red-600"
                            : "font-semibold text-emerald-600"
                      }
                    >
                      Due {selectedCustomer.balance === undefined ? "…" : rupees(selectedCustomer.balance)}
                    </span>}
                  </span>
                </span>
                {!isEdit && <span className="shrink-0 text-xs font-semibold text-orange-700">Change</span>}
              </>
            ) : (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold leading-tight">Select customer</span>
                  <span className="block text-xs leading-tight text-slate-500">Who is this order for?</span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* Product search */}
      <div className="px-3 pt-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
          <input
            placeholder="Search product or barcode"
            value={productSearch}
            onChange={(e) => {
              const val = e.target.value;
              setProductSearch(val);
              setShowProductSearch(true);
              if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
              searchTimerRef.current = setTimeout(() => searchProducts(val), 300);
            }}
            onFocus={() => setShowProductSearch(true)}
            enterKeyHint="search"
            autoCapitalize="characters"
            className="h-12 w-full rounded-2xl border border-slate-200 bg-white pl-11 pr-11 text-base font-medium text-slate-900 shadow-sm outline-none placeholder:font-normal placeholder:text-slate-400 focus:border-orange-400 focus:ring-2 focus:ring-orange-200"
            data-testid="fs-product-search"
          />
          {productSearch && (
            <button
              type="button"
              onClick={() => {
                setProductSearch("");
                setProducts([]);
                setShowProductSearch(false);
              }}
              className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 active:bg-slate-100"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {showProductSearch && products.length > 0 && (
          <div className="mt-2 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg" data-testid="fs-product-results">
            <div className="max-h-[52dvh] divide-y divide-slate-100 overflow-y-auto overscroll-contain">
              {products.map(({ product, variants }) => {
                const stock = variants.reduce((sum, v) => sum + v.stock_qty, 0);
                return (
                  <button
                    key={`${product.articleKey ?? product.id}|${product.groupBySizeGroup ? product.size_group_id ?? "" : ""}`}
                    data-testid="fs-product-result"
                    type="button"
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left active:bg-orange-50"
                    onClick={() => openSizeGrid(product, variants)}
                  >
                    {productsHaveImages && (
                      <ProductThumb
                        url={product.image_url}
                        alt={product.product_name}
                        size={48}
                        onClick={openPhoto(product.image_url, product.product_name)}
                      />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold leading-tight">{product.product_name}</span>
                      <span className="mt-0.5 block truncate text-xs leading-tight text-slate-500">
                        {(product.groupBySizeGroup
                          ? [
                              joinBrands(product.groupBrands?.length ? product.groupBrands : [product.brand]),
                              product.size_group_id ? sizeGroupNameById.get(product.size_group_id) : "No size group",
                              `${salesmanSizeBoxCount(variants)} sizes`,
                            ]
                          : [
                              joinBrands(product.groupBrands?.length ? product.groupBrands : [product.brand]),
                              product.category,
                              `${salesmanSizeBoxCount(variants)} sizes`,
                              mrpCount(variants) > 1 ? `${mrpCount(variants)} MRPs` : null,
                            ]
                        ).filter(Boolean).join(" · ")}
                      </span>
                      <span className="mt-0.5 flex items-center gap-2 text-xs font-semibold leading-tight">
                        <span className={stock > 0 ? "text-emerald-600" : "text-red-500"}>
                          {stock > 0 ? `${stock} in stock` : "No stock"}
                        </span>
                        {searchShowMrp && fieldSalesMrpLabel(variants) && (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700" data-testid="fs-product-mrp">
                            {fieldSalesMrpLabel(variants)}
                          </span>
                        )}
                      </span>
                    </span>
                    {/* No price in the search list unless Settings → "Field Sales search: show MRP" is on. */}
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Order items, one card per product */}
      <div className="flex-1 space-y-2.5 px-3 py-3">
        {orderGroups.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-orange-100 text-orange-500">
              <Package className="h-8 w-8" />
            </span>
            <p className="mt-3 text-[15px] font-semibold text-slate-800">No items yet</p>
            <p className="mt-1 text-sm text-slate-500">Search a product above, then enter the quantity for each size.</p>
          </div>
        ) : (
          orderGroups.map((group) => (
            <div key={group.key} className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm" data-testid="fs-order-group">
              <div className="flex items-center gap-2.5">
                {orderHasImages && (
                  <ProductThumb url={group.imageUrl} alt={group.name} size={44} onClick={openPhoto(group.imageUrl, group.name)} />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold leading-tight">{group.name}</p>
                  <p className="mt-0.5 truncate text-xs leading-tight text-slate-500 tabular-nums">
                    {group.quantity} pcs · {rupees(group.amount)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => editSizes(group)}
                  className="flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-3 text-xs font-semibold text-orange-700 active:bg-orange-100"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit sizes
                </button>
                <button
                  type="button"
                  onClick={() => removeGroup(group)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-red-500 active:bg-red-50"
                  aria-label={`Remove ${group.name}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-2.5 space-y-1.5">
                {group.colors.map(({ color, items }) => {
                  // More than one price in this colour (price lots): each size shows its price.
                  const mixedPrices = new Set(items.filter((i) => !i.isCustomSize).map((i) => i.unit_price)).size > 1;
                  return (
                  <div key={color || "-"} className="flex items-start gap-2">
                    {items[0]?.product.colorImages?.[color.trim().toLowerCase()] ? (
                      <ProductThumb
                        url={items[0].product.colorImages[color.trim().toLowerCase()]}
                        alt={`${group.name} ${color}`}
                        size={32}
                        onClick={openPhoto(items[0].product.colorImages[color.trim().toLowerCase()], `${group.name} ${color}`)}
                      />
                    ) : null}
                    {(color || group.colors.length > 1) && (
                      <span className="mt-1 w-16 shrink-0 truncate text-[11px] font-bold uppercase tracking-wide text-slate-500">
                        {color || "—"}
                      </span>
                    )}
                    <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                      {items.map((item) => (
                        <span
                          key={item.id}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs tabular-nums",
                            item.isCustomSize ? "border-amber-300 bg-amber-50 text-amber-900" : "border-slate-200 bg-slate-50 text-slate-800",
                          )}
                        >
                          <span className="font-semibold">{item.variant.size}</span>
                          <span className="text-slate-400">×</span>
                          <span className="font-bold">{item.quantity}</span>
                          {mixedPrices && !item.isCustomSize && (
                            <span className="text-[10px] text-slate-500" data-testid="order-line-price">
                              · ₹{item.unit_price.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                            </span>
                          )}
                          {item.isCustomSize && (
                            <button
                              type="button"
                              onClick={() => removeItem(item.id)}
                              className="-mr-1 flex h-5 w-5 items-center justify-center rounded-full text-amber-700 active:bg-amber-200"
                              aria-label={`Remove size ${item.variant.size}`}
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Totals + Save, always on screen once there is an item */}
      {orderItems.length > 0 && (
        <div
          className="sticky bottom-0 z-20 border-t border-slate-200 bg-white px-3 pt-2.5 shadow-[0_-4px_12px_rgba(15,23,42,0.06)]"
          style={{ paddingBottom: `calc(${FIELD_SALES_SAFE_BOTTOM} + 10px)` }}
          data-testid="fs-order-footer"
        >
          {showNotes || notes ? (
            <textarea
              placeholder="Note for this order (optional)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="no-uppercase mb-2 w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-orange-400 focus:ring-2 focus:ring-orange-200"
            />
          ) : null}

          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs leading-tight text-slate-500 tabular-nums">
                {orderGroups.length} {orderGroups.length === 1 ? "product" : "products"} · {totalPieces} pcs
                {gstAmount > 0 ? ` · GST ${rupees(Math.round(gstAmount * 100) / 100)}` : ""}
              </p>
              <p className="truncate text-2xl font-bold leading-tight tabular-nums text-slate-900" data-testid="fs-order-total">
                {rupees(netAmount)}
              </p>
            </div>
            {!showNotes && !notes && (
              <button
                type="button"
                onClick={() => setShowNotes(true)}
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-slate-600 active:bg-slate-100"
              >
                <StickyNote className="h-4 w-4" />
                Add note
              </button>
            )}
          </div>

          <div className="mt-2.5 flex gap-2">
            {!isEdit && (
              <button
                type="button"
                onClick={() => holdCurrentOrder()}
                disabled={saving}
                className="flex h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 text-[15px] font-semibold text-amber-900 active:bg-amber-100 disabled:opacity-60"
                data-testid="fs-hold-order"
              >
                <PauseCircle className="h-4 w-4" />
                Hold
              </button>
            )}
            <button
              type="button"
              onClick={() => saveOrder(false)}
              disabled={saving}
              className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white text-[15px] font-semibold text-slate-800 active:bg-slate-50 disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save
            </button>
            <button
              type="button"
              onClick={() => saveOrder(true)}
              disabled={saving}
              className="flex h-12 flex-[1.4] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-600 to-orange-700 text-[15px] font-bold text-white shadow-md shadow-orange-500/30 active:scale-[0.99] disabled:opacity-60"
            >
              <Share2 className="h-4 w-4" />
              Save &amp; Share
            </button>
          </div>
        </div>
      )}

      {/* Customer picker */}
      <ProductPhotoViewer url={photo?.url} name={photo?.name} onClose={() => setPhoto(null)} />

      <FieldSheet
        open={showCustomerSearch}
        onOpenChange={(open) => {
          setShowCustomerSearch(open);
          if (!open) setAddingCustomer(false);
        }}
        title={addingCustomer ? "New customer" : "Select customer"}
        testId="fs-customer-sheet"
      >
        {addingCustomer ? (
          <FieldSalesNewCustomerForm
            initialText={customerSearch}
            onCancel={() => setAddingCustomer(false)}
            onCreated={(customer) => {
              pickCustomer({ ...customer, balance: 0 } as Customer);
              setAddingCustomer(false);
              setShowCustomerSearch(false);
              setCustomerSearch("");
              setCustomers([]);
            }}
          />
        ) : (
        <>
        <div className="shrink-0 px-4 pb-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <input
              placeholder="Name or phone number"
              value={customerSearch}
              onChange={(e) => {
                const val = e.target.value;
                setCustomerSearch(val);
                // Search when typing pauses (each search also works out the customers' dues).
                if (customerTimerRef.current) clearTimeout(customerTimerRef.current);
                customerTimerRef.current = setTimeout(() => void searchCustomers(val), 300);
              }}
              autoFocus
              className="h-12 w-full rounded-2xl border border-slate-200 bg-slate-50 pl-11 pr-3 text-base text-slate-900 outline-none placeholder:text-slate-400 focus:border-orange-400 focus:bg-white focus:ring-2 focus:ring-orange-200"
            />
          </div>
          <button
            type="button"
            onClick={() => setAddingCustomer(true)}
            className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-orange-300 bg-orange-50 text-sm font-semibold text-orange-700 active:bg-orange-100"
            data-testid="fs-add-customer"
          >
            <Plus className="h-4 w-4" />
            New customer
          </button>
        </div>
        <div className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto overscroll-contain px-2">
          {customers.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500">
              {customerSearch.trim().length < 2 ? "Type at least 2 letters of the name, or the phone number." : "No customer found."}
            </p>
          ) : (
            customers.map((customer) => (
              <button
                key={customer.id}
                type="button"
                className="flex w-full items-center gap-3 rounded-xl px-2 py-3 text-left active:bg-orange-50"
                onClick={() => {
                  pickCustomer(customer);
                  setShowCustomerSearch(false);
                  setCustomerSearch("");
                  setCustomers([]);
                }}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-bold uppercase text-slate-600">
                  {customer.customer_name.trim().charAt(0) || "?"}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold leading-tight">{customer.customer_name}</span>
                  <span className="block truncate text-xs leading-tight text-slate-500">{customer.phone || "No phone"}</span>
                </span>
                {canSeeDue(customer.id) && <span
                  className={cn(
                    "shrink-0 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums",
                    customer.balance === undefined
                      ? "bg-slate-100 text-slate-400"
                      : customer.balance > 0
                        ? "bg-red-50 text-red-600"
                        : "bg-emerald-50 text-emerald-600",
                  )}
                  data-testid="fs-customer-due"
                >
                  {customer.balance === undefined ? "₹ …" : rupees(customer.balance)}
                </span>}
              </button>
            ))
          )}
        </div>
        </>
        )}
      </FieldSheet>

      {/* Size-wise quantity */}
      <SalesmanSizeGridDialog
        open={showSizeGrid}
        onClose={() => {
          setShowSizeGrid(false);
          setSelectedProduct(null);
          setSelectedProductVariants([]);
          setEditingQty(null);
          setEditingName(null);
        }}
        product={
          selectedProduct?.articleName ? { ...selectedProduct, product_name: selectedProduct.articleName } : selectedProduct
        }
        variants={selectedProductVariants}
        onConfirm={handleSizeGridConfirm}
        showStock={true}
        validateStock={false}
        title="Enter size-wise quantity"
        initialQty={editingQty ?? undefined}
        colorImages={selectedProduct?.colorImages}
        bySizeGroupOnly={sizeSheetByGroup}
      />

      {/* Held orders: start one again, or delete it */}
      <FieldSheet open={showHeldSheet} onOpenChange={setShowHeldSheet} title="Orders on hold" testId="fs-held-orders-sheet">
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 pb-4">
          {heldOrders.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">No orders on hold.</p>
          ) : (
            heldOrders.map((held) => {
              const { pieces, amount } = heldOrderSummary(held);
              return (
                <div key={held.id} className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm" data-testid="fs-held-order">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[15px] font-semibold text-slate-900">
                        {held.selectedCustomer?.customer_name || "No customer picked"}
                      </p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {pieces} pcs · {rupees(amount)} · held {new Date(held.heldAt).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                      </p>
                      {held.notes ? <p className="mt-0.5 truncate text-xs text-slate-600">{held.notes}</p> : null}
                    </div>
                  </div>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => resumeHeldOrder(held.id)}
                      className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-orange-600 text-sm font-bold text-white active:bg-orange-700"
                      data-testid="fs-held-order-resume"
                    >
                      <PlayCircle className="h-4 w-4" />
                      Start again
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm("Delete this held order?")) deleteHeldOrder(held.id);
                      }}
                      className="flex h-10 w-12 items-center justify-center rounded-xl border border-slate-200 text-slate-500 active:bg-slate-50"
                      aria-label="Delete held order"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </FieldSheet>

      {/* Draft Resume Dialog */}
      <DraftResumeDialog
        open={showDraftDialog}
        onOpenChange={(open) => {
          // Closed with the phone's Back (no choice): the draft is kept, and not asked about
          // again in this app session.
          if (!open && showDraftDialog && !draftChoiceRef.current) {
            writeDismissedSalesmanDraft(currentOrganization?.id, user?.id, salesmanDraftSignature(draftData));
          }
          setShowDraftDialog(open);
        }}
        onResume={loadDraftData}
        onStartFresh={handleStartFresh}
        draftType="salesman_sale_order"
        lastSaved={draftData?.updated_at}
      />
    </div>
  );
};

export default SalesmanOrderEntry;
