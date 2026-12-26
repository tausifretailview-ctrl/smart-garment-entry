import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { useOrganization } from "@/contexts/OrganizationContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { format } from "date-fns";
import type * as XLSXType from "xlsx";
/** Lazily loaded on export — keeps the xlsx bundle off this page's initial chunk. */
let xlsxModulePromise: Promise<typeof XLSXType> | null = null;
const loadXlsx = (): Promise<typeof XLSXType> => (xlsxModulePromise ??= import("xlsx"));

import { useDashboardFilterPersistence } from "@/hooks/useDashboardFilterPersistence";
import { restoreDashboardFilters, WINDOW_FILTER_IDS } from "@/lib/dashboardFilterPersistence";
import { fetchAllCustomers, fetchAllSuppliers } from "@/utils/fetchAllRows";
import {
  ArrowLeft,
  Search,
  Download,
  Printer,
  Package,
  TrendingUp,
  TrendingDown,
  Minus,
  FileText,
  RefreshCw,
  X,
  ShoppingCart,
  Edit,
  History,
  ArrowUpDown,
  Plus,
  Trash2,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ReportPageSkeleton } from "@/components/skeletons/ReportPageSkeleton";
import { multiTokenMatch } from "@/utils/multiTokenSearch";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { cn } from "@/lib/utils";
import {
  INSIGHTS_BODY_ROW,
  INSIGHTS_SUB_TAB_LIST,
  INSIGHTS_SUB_TAB_TRIGGER,
  InsightsKpiCard,
  InsightsPanel,
  InsightsStaticTh,
  InsightsTableHeader,
} from "@/components/business-insights/insightsLayout";
import { movementLabelKey } from "@/utils/stockSettlementMovement";

interface PurchaseHistoryItem {
  id: string;
  barcode: string;
  product_name: string;
  brand: string;
  category: string;
  size: string;
  pur_price: number;
  sale_price: number;
  qty: number;
  bill_number: string;
  software_bill_no: string;
  supplier_name: string;
  bill_date: string;
  created_at: string;
  current_sale_price: number | null;
  current_pur_price: number | null;
}

interface SalesHistoryItem {
  id: string;
  barcode: string;
  product_name: string;
  size: string;
  quantity: number;
  unit_price: number;
  mrp: number;
  gst_percent: number;
  discount_percent: number;
  line_total: number;
  sale_number: string;
  sale_date: string;
  customer_name: string;
}

interface PriceEditItem {
  id: string;
  created_at: string;
  user_email: string;
  barcode: string;
  size: string;
  old_pur_price: number | null;
  new_pur_price: number | null;
  old_sale_price: number | null;
  new_sale_price: number | null;
}

interface StockMovementItem {
  id: string;
  created_at: string;
  movement_type: string;
  quantity: number;
  bill_number: string | null;
  notes: string | null;
  barcode: string;
  product_name: string;
  size: string;
}

interface ProductChangeItem {
  id: string;
  created_at: string;
  action: string;
  user_email: string;
  product_name: string;
  brand: string | null;
  category: string | null;
  old_values: any;
  new_values: any;
}

interface Supplier {
  id: string;
  supplier_name: string;
}

interface Customer {
  id: string;
  customer_name: string;
}

const REPORT_CACHE = {
  staleTime: 5 * 60 * 1000,
  gcTime: 30 * 60 * 1000,
  refetchOnWindowFocus: false as const,
  refetchOnMount: false as const,
  refetchOnReconnect: false as const,
};

const KPI_CLICKABLE =
  "text-left w-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer transition-shadow hover:shadow-md";

const PriceHistoryReport = () => {
  const navigate = useNavigate();
  const { currentOrganization } = useOrganization();
  const reduceMotion = usePrefersReducedMotion();
  
  const [activeTab, setActiveTab] = useState("all");
  const [purchaseHistory, setPurchaseHistory] = useState<PurchaseHistoryItem[]>([]);
  const [salesHistory, setSalesHistory] = useState<SalesHistoryItem[]>([]);
  const [priceEdits, setPriceEdits] = useState<PriceEditItem[]>([]);
  const [stockMovements, setStockMovements] = useState<StockMovementItem[]>([]);
  const [productChanges, setProductChanges] = useState<ProductChangeItem[]>([]);
  const [loading, setLoading] = useState(true);

  const { data: filterOptions } = useQuery({
    queryKey: ["price-history-filter-options", currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization?.id) return { suppliers: [] as Supplier[], customers: [] as Customer[] };
      const [suppliers, customers] = await Promise.all([
        fetchAllSuppliers(currentOrganization.id),
        fetchAllCustomers(currentOrganization.id),
      ]);
      return {
        suppliers: (suppliers || []).map((s: { id: string; supplier_name: string }) => ({
          id: s.id,
          supplier_name: s.supplier_name,
        })),
        customers: (customers || []).map((c: { id: string; customer_name: string }) => ({
          id: c.id,
          customer_name: c.customer_name,
        })),
      };
    },
    enabled: !!currentOrganization?.id,
    ...REPORT_CACHE,
  });
  const suppliers = filterOptions?.suppliers ?? [];
  const customers = filterOptions?.customers ?? [];
  // The sales filter matches by customer name; one option per name.
  const customerNameOptions = useMemo(
    () => [...new Set(customers.map((c) => c.customer_name).filter(Boolean))],
    [customers],
  );
  
  // Filters
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedSupplier, setSelectedSupplier] = useState<string>("all");
  const [selectedCustomer, setSelectedCustomer] = useState<string>("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [showPriceChangesOnly, setShowPriceChangesOnly] = useState(false);
  const [movementTypeFilter, setMovementTypeFilter] = useState<string>("all");

  const priceHistoryFilterSnapshot = useMemo(
    () => ({
      activeTab,
      searchTerm,
      selectedSupplier,
      selectedCustomer,
      startDate,
      endDate,
      showPriceChangesOnly,
      movementTypeFilter,
    }),
    [
      activeTab,
      searchTerm,
      selectedSupplier,
      selectedCustomer,
      startDate,
      endDate,
      showPriceChangesOnly,
      movementTypeFilter,
    ],
  );

  useDashboardFilterPersistence(
    WINDOW_FILTER_IDS.priceHistory,
    currentOrganization?.id,
    priceHistoryFilterSnapshot,
    (saved) => {
      restoreDashboardFilters(saved, {
        strings: [
          ["activeTab", setActiveTab],
          ["searchTerm", setSearchTerm],
          ["startDate", setStartDate],
          ["endDate", setEndDate],
          ["movementTypeFilter", setMovementTypeFilter],
        ],
        entityIds: [
          ["selectedSupplier", setSelectedSupplier],
          ["selectedCustomer", setSelectedCustomer],
        ],
        booleans: [["showPriceChangesOnly", setShowPriceChangesOnly]],
      });
    },
  );

  useEffect(() => {
    if (currentOrganization?.id) {
      fetchAllData();
    }
  }, [currentOrganization?.id]);

  // Re-fetch when user types a search term (barcode/product/bill) so we bypass row caps
  // and pull EVERY historical record for that specific item across all tables.
  useEffect(() => {
    if (!currentOrganization?.id) return;
    const term = searchTerm.trim();
    if (term.length < 2) return;
    const handle = setTimeout(() => {
      fetchAllData(term);
    }, 400);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchTerm, currentOrganization?.id]);

  const fetchAllData = async (focusTerm?: string) => {
    if (!currentOrganization?.id) return;
    
    setLoading(true);
    try {
      // When a focus term is supplied (typed barcode / product), resolve matching
      // variant ids first so we can fetch ALL related rows without 500-row caps
      // and across joined tables (sale_items, stock_movements, audit_logs).
      let focusVariantIds: string[] | null = null;
      let focusBarcodes: string[] | null = null;
      let focusProductIds: string[] | null = null;
      if (focusTerm && focusTerm.length >= 2) {
        const t = focusTerm.trim();
        const esc = t.replace(/[%_,]/g, "");
        const { data: matchedVariants } = await supabase
          .from("product_variants")
          .select("id, barcode, product_id, products!inner(product_name, brand)")
          .eq("organization_id", currentOrganization.id)
          .or(`barcode.ilike.${pgFilterValue(`%${esc}%`)},size.ilike.${pgFilterValue(`%${esc}%`)}`)
          .limit(500);
        const { data: matchedProducts } = await supabase
          .from("products")
          .select("id, product_variants(id, barcode)")
          .eq("organization_id", currentOrganization.id)
          .or(`product_name.ilike.${pgFilterValue(`%${esc}%`)},brand.ilike.${pgFilterValue(`%${esc}%`)},style.ilike.${pgFilterValue(`%${esc}%`)},category.ilike.${pgFilterValue(`%${esc}%`)}`)
          .limit(200);
        const vIds = new Set<string>();
        const bcs = new Set<string>();
        const pIds = new Set<string>();
        (matchedVariants || []).forEach((v: any) => {
          vIds.add(v.id);
          if (v.barcode) bcs.add(v.barcode);
          if (v.product_id) pIds.add(v.product_id);
        });
        (matchedProducts || []).forEach((p: any) => {
          pIds.add(p.id);
          (p.product_variants || []).forEach((v: any) => {
            vIds.add(v.id);
            if (v.barcode) bcs.add(v.barcode);
          });
        });
        if (vIds.size > 0 || bcs.size > 0 || pIds.size > 0) {
          focusVariantIds = Array.from(vIds);
          focusBarcodes = Array.from(bcs);
          focusProductIds = Array.from(pIds);
        }
      }

      const saleLineColumns = `
        id, barcode, product_name, size, quantity,
        unit_price, mrp, gst_percent, discount_percent, line_total,
        sale_id, created_at`;
      const focusSaleLines = focusVariantIds && focusVariantIds.length > 0
        ? await fetchInIdBatches<any>(focusVariantIds, (ids) =>
            supabase
              .from("sale_items")
              .select(saleLineColumns)
              .eq("organization_id", currentOrganization.id)
              .in("variant_id", ids)
              .order("id"),
            { size: 100 },
          )
        : null;

      // Fetch all data in parallel
      const [
        purchaseResult,
        salesResult,
        stockMovementsResult,
        auditLogsResult,
      ] = await Promise.all([
        // Fetch purchase items with bill info
        (focusBarcodes && focusBarcodes.length > 0
          // Every purchase line of the searched item, newest first.
          ? fetchInIdBatches<any>(focusBarcodes, (codes) => supabase
              .from("purchase_items")
              .select(`
                id, barcode, product_name, brand, category, size,
                pur_price, sale_price, qty, bill_number, created_at,
                purchase_bills!inner (
                  software_bill_no, supplier_name, bill_date, organization_id
                )
              `)
              .eq("purchase_bills.organization_id", currentOrganization.id)
              .in("barcode", codes)
              .order("created_at", { ascending: false })
              .order("id"), { size: 100 }).then((rows) => ({
                data: rows.sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || ""))),
              }))
          : supabase
          .from("purchase_items")
          .select(`
            id, barcode, product_name, brand, category, size,
            pur_price, sale_price, qty, bill_number, created_at,
            purchase_bills!inner (
              software_bill_no, supplier_name, bill_date, organization_id
            )
          `)
          .eq("purchase_bills.organization_id", currentOrganization.id)
          .order("created_at", { ascending: false })
        ),
        
        // Fetch sales. Searched item: its own sale lines first, then only their bills (reading
        // 1,000 bills in no order missed the item's older or newer sales). No search: the
        // latest 1,000 bills.
        focusSaleLines
          ? fetchInIdBatches<any>(focusSaleLines.map((l) => l.sale_id), (ids) => supabase
              .from("sales")
              .select("id, sale_number, sale_date, customer_name, organization_id")
              .in("id", ids)
              .order("id")).then((rows) => ({ data: rows }))
          : supabase
              .from("sales")
              .select("id, sale_number, sale_date, customer_name, organization_id")
              .eq("organization_id", currentOrganization.id)
              .order("sale_date", { ascending: false })
              .limit(1000),
        
        // Fetch stock movements
        (focusVariantIds && focusVariantIds.length > 0
          ? supabase
              .from("stock_movements")
              .select(`
                id, movement_type, quantity, bill_number, notes, created_at,
                product_variants!inner (
                  barcode, size,
                  products!inner (product_name)
                )
              `)
              .eq("organization_id", currentOrganization.id)
              .in("variant_id", focusVariantIds)
              .order("created_at", { ascending: false })
          : supabase
          .from("stock_movements")
          .select(`
            id, movement_type, quantity, bill_number, notes, created_at,
            product_variants!inner (
              barcode, size,
              products!inner (product_name)
            )
          `)
          .eq("organization_id", currentOrganization.id)
          .order("created_at", { ascending: false })
          .limit(500)
        ),
        
        // Fetch audit logs for price edits and product changes
        (focusVariantIds && (focusVariantIds.length > 0 || (focusProductIds && focusProductIds.length > 0))
          ? supabase
              .from("audit_logs")
              .select("*")
              .eq("organization_id", currentOrganization.id)
              .in("entity_type", ["product_variant", "product"])
              .in("entity_id", [
                ...(focusVariantIds || []),
                ...(focusProductIds || []),
              ])
              .order("created_at", { ascending: false })
          : supabase
          .from("audit_logs")
          .select("*")
          .eq("organization_id", currentOrganization.id)
          .in("entity_type", ["product_variant", "product"])
          .order("created_at", { ascending: false })
          .limit(500)
        ),
      ]);

      // Process purchase data
      const purchaseItems = purchaseResult.data || [];
      const barcodes = [...new Set(purchaseItems.map(p => p.barcode).filter(Boolean))];
      
      let currentPricesMap = new Map<string, { sale_price: number; pur_price: number }>();
      if (barcodes.length > 0) {
        const currentPrices = await fetchInIdBatches<any>(barcodes as string[], (codes) => supabase
          .from("product_variants")
          .select("barcode, sale_price, pur_price")
          .eq("organization_id", currentOrganization.id)
          .in("barcode", codes)
          .order("id"));
        
        currentPrices.forEach(p => {
          if (p.barcode) {
            currentPricesMap.set(p.barcode, {
              sale_price: p.sale_price || 0,
              pur_price: p.pur_price || 0,
            });
          }
        });
      }

      const mergedPurchaseData: PurchaseHistoryItem[] = purchaseItems.map(item => {
        const bills = item.purchase_bills as any;
        const currentPrice = currentPricesMap.get(item.barcode || "");
        
        return {
          id: item.id,
          barcode: item.barcode || "",
          product_name: item.product_name || "",
          brand: item.brand || "",
          category: item.category || "",
          size: item.size || "",
          pur_price: item.pur_price || 0,
          sale_price: item.sale_price || 0,
          qty: item.qty || 0,
          bill_number: item.bill_number || "",
          software_bill_no: bills?.software_bill_no || "",
          supplier_name: bills?.supplier_name || "",
          bill_date: bills?.bill_date || "",
          created_at: item.created_at,
          current_sale_price: currentPrice?.sale_price ?? null,
          current_pur_price: currentPrice?.pur_price ?? null,
        };
      });
      setPurchaseHistory(mergedPurchaseData);

      // Fetch and process sale items
      const sales = salesResult.data || [];
      const salesMap = new Map(sales.map(s => [s.id, s]));
      const saleIds = sales.map(s => s.id);
      // In batches of 200 bill ids, every line (one request with a period's bills failed, and
      // lines past 1,000 were dropped). Newest first, as before.
      const orgSaleItems = (
        focusSaleLines ?? await fetchInIdBatches<any>(saleIds, (ids) =>
          supabase.from("sale_items").select(saleLineColumns).in("sale_id", ids).order("id"),
        )
      ).sort((a: any, b: any) => String(b.created_at || "").localeCompare(String(a.created_at || "")));

      const mergedSalesData: SalesHistoryItem[] = orgSaleItems.map(item => {
        const sale = salesMap.get(item.sale_id);
        return {
          id: item.id,
          barcode: item.barcode || "",
          product_name: item.product_name || "",
          size: item.size || "",
          quantity: item.quantity || 0,
          unit_price: item.unit_price || 0,
          mrp: item.mrp || 0,
          gst_percent: item.gst_percent || 0,
          discount_percent: item.discount_percent || 0,
          line_total: item.line_total || 0,
          sale_number: sale?.sale_number || "",
          sale_date: sale?.sale_date || "",
          customer_name: sale?.customer_name || "",
        };
      });
      setSalesHistory(mergedSalesData);

      // Process stock movements
      const stockMovementsData: StockMovementItem[] = (stockMovementsResult.data || []).map(item => {
        const variant = item.product_variants as any;
        return {
          id: item.id,
          created_at: item.created_at,
          movement_type: item.movement_type,
          quantity: item.quantity,
          bill_number: item.bill_number,
          notes: item.notes,
          barcode: variant?.barcode || "",
          product_name: variant?.products?.product_name || "",
          size: variant?.size || "",
        };
      });
      setStockMovements(stockMovementsData);

      // Process audit logs
      const auditLogs = auditLogsResult.data || [];
      
      const priceEditData: PriceEditItem[] = auditLogs
        .filter(log => log.entity_type === "product_variant" && log.action === "PRICE_CHANGE")
        .map(log => ({
          id: log.id,
          created_at: log.created_at || "",
          user_email: log.user_email || "System",
          barcode: (log.old_values as any)?.barcode || "",
          size: (log.old_values as any)?.size || "",
          old_pur_price: (log.old_values as any)?.pur_price ?? null,
          new_pur_price: (log.new_values as any)?.pur_price ?? null,
          old_sale_price: (log.old_values as any)?.sale_price ?? null,
          new_sale_price: (log.new_values as any)?.sale_price ?? null,
        }));
      setPriceEdits(priceEditData);

      const productChangeData: ProductChangeItem[] = auditLogs
        .filter(log => log.entity_type === "product" && ["CREATE", "UPDATE", "DELETE"].includes(log.action))
        .map(log => ({
          id: log.id,
          created_at: log.created_at || "",
          action: log.action,
          user_email: log.user_email || "System",
          product_name: (log.new_values as any)?.product_name || (log.old_values as any)?.product_name || "",
          brand: (log.new_values as any)?.brand || (log.old_values as any)?.brand || null,
          category: (log.new_values as any)?.category || (log.old_values as any)?.category || null,
          old_values: log.old_values,
          new_values: log.new_values,
        }));
      setProductChanges(productChangeData);

    } catch (error) {
      console.error("Error fetching price history:", error);
      toast.error("Failed to load price history");
    } finally {
      setLoading(false);
    }
  };

  // Filter purchase data
  const filteredPurchaseData = useMemo(() => {
    return purchaseHistory.filter(item => {
      if (searchTerm) {
        if (!multiTokenMatch(searchTerm, item.barcode, item.product_name, item.brand, item.bill_number, item.software_bill_no)) return false;
      }

      if (selectedSupplier !== "all" && item.supplier_name !== selectedSupplier) return false;
      if (startDate && item.bill_date < startDate) return false;
      if (endDate && item.bill_date > endDate) return false;

      if (showPriceChangesOnly) {
        if (item.current_sale_price === null) return false;
        if (item.sale_price === item.current_sale_price) return false;
      }

      return true;
    });
  }, [purchaseHistory, searchTerm, selectedSupplier, startDate, endDate, showPriceChangesOnly]);

  // Filter sales data
  const filteredSalesData = useMemo(() => {
    return salesHistory.filter(item => {
      if (searchTerm) {
        if (!multiTokenMatch(searchTerm, item.barcode, item.product_name, item.sale_number)) return false;
      }

      if (selectedCustomer !== "all" && item.customer_name !== selectedCustomer) return false;
      
      const saleDate = item.sale_date?.split("T")[0] || "";
      if (startDate && saleDate < startDate) return false;
      if (endDate && saleDate > endDate) return false;

      return true;
    });
  }, [salesHistory, searchTerm, selectedCustomer, startDate, endDate]);

  // Filter price edit data
  const filteredPriceEdits = useMemo(() => {
    return priceEdits.filter(item => {
      if (searchTerm) {
        if (!multiTokenMatch(searchTerm, item.barcode)) return false;
      }

      const editDate = item.created_at?.split("T")[0] || "";
      if (startDate && editDate < startDate) return false;
      if (endDate && editDate > endDate) return false;

      return true;
    });
  }, [priceEdits, searchTerm, startDate, endDate]);

  // Filter stock movements
  const filteredStockMovements = useMemo(() => {
    return stockMovements.filter(item => {
      if (searchTerm) {
        if (!multiTokenMatch(searchTerm, item.barcode, item.product_name, item.bill_number, item.notes)) return false;
      }

      if (movementTypeFilter !== "all" && item.movement_type !== movementTypeFilter) return false;

      const moveDate = item.created_at?.split("T")[0] || "";
      if (startDate && moveDate < startDate) return false;
      if (endDate && moveDate > endDate) return false;

      return true;
    });
  }, [stockMovements, searchTerm, movementTypeFilter, startDate, endDate]);

  // Filter product changes
  const filteredProductChanges = useMemo(() => {
    return productChanges.filter(item => {
      if (searchTerm) {
        if (!multiTokenMatch(searchTerm, item.product_name, item.brand)) return false;
      }

      const changeDate = item.created_at?.split("T")[0] || "";
      if (startDate && changeDate < startDate) return false;
      if (endDate && changeDate > endDate) return false;

      return true;
    });
  }, [productChanges, searchTerm, startDate, endDate]);

  // Combined history for "All" tab
  const combinedHistory = useMemo(() => {
    const combined: Array<{
      type: "purchase" | "sale" | "edit" | "stock" | "product";
      date: string;
      reference: string;
      barcode: string;
      product_name: string;
      size: string;
      qty: number | null;
      price: string;
      party: string;
    }> = [];

    filteredPurchaseData.forEach(item => {
      combined.push({
        type: "purchase",
        date: item.bill_date,
        reference: item.software_bill_no || item.bill_number,
        barcode: item.barcode,
        product_name: item.product_name,
        size: item.size,
        qty: item.qty,
        price: `₹${item.pur_price} / ₹${item.sale_price}`,
        party: item.supplier_name,
      });
    });

    filteredSalesData.forEach(item => {
      combined.push({
        type: "sale",
        date: item.sale_date?.split("T")[0] || "",
        reference: item.sale_number,
        barcode: item.barcode,
        product_name: item.product_name,
        size: item.size,
        qty: item.quantity,
        price: `₹${item.unit_price}`,
        party: item.customer_name,
      });
    });

    filteredPriceEdits.forEach(item => {
      combined.push({
        type: "edit",
        date: item.created_at?.split("T")[0] || "",
        reference: "-",
        barcode: item.barcode,
        product_name: "-",
        size: item.size,
        qty: null,
        price: `₹${item.old_sale_price || 0} → ₹${item.new_sale_price || 0}`,
        party: item.user_email,
      });
    });

    filteredStockMovements.forEach(item => {
      combined.push({
        type: "stock",
        date: item.created_at?.split("T")[0] || "",
        reference: item.bill_number || "-",
        barcode: item.barcode,
        product_name: item.product_name,
        size: item.size,
        qty: item.quantity,
        price: item.movement_type,
        party: item.notes || "-",
      });
    });

    filteredProductChanges.forEach(item => {
      combined.push({
        type: "product",
        date: item.created_at?.split("T")[0] || "",
        reference: item.action,
        barcode: "-",
        product_name: item.product_name,
        size: "-",
        qty: null,
        price: "-",
        party: item.user_email,
      });
    });

    return combined.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [filteredPurchaseData, filteredSalesData, filteredPriceEdits, filteredStockMovements, filteredProductChanges]);

  // Summary statistics
  const stats = useMemo(() => {
    const uniqueProducts = new Set(filteredPurchaseData.map(d => d.barcode)).size;
    const productsWithPriceChange = new Set(
      filteredPurchaseData
        .filter(d => d.current_sale_price !== null && d.sale_price !== d.current_sale_price)
        .map(d => d.barcode)
    ).size;
    
    const stockIn = filteredStockMovements
      .filter(m => m.quantity > 0)
      .reduce((sum, m) => sum + m.quantity, 0);
    const stockOut = filteredStockMovements
      .filter(m => m.quantity < 0)
      .reduce((sum, m) => sum + Math.abs(m.quantity), 0);

    // Total quantities and amounts
    const totalPurchaseQty = filteredPurchaseData.reduce((sum, d) => sum + (d.qty || 0), 0);
    const totalPurchaseAmount = filteredPurchaseData.reduce((sum, d) => sum + ((d.qty || 0) * (d.pur_price || 0)), 0);
    const totalSalesQty = filteredSalesData.reduce((sum, d) => sum + (d.quantity || 0), 0);
    const totalSalesAmount = filteredSalesData.reduce((sum, d) => sum + (d.line_total || 0), 0);
    
    // MRP and savings calculations
    const totalMRPAmount = filteredSalesData.reduce((sum, d) => sum + ((d.mrp || d.unit_price) * (d.quantity || 0)), 0);
    const totalSavings = totalMRPAmount - filteredSalesData.reduce((sum, d) => sum + ((d.unit_price || 0) * (d.quantity || 0)), 0);

    return { 
      uniqueProducts, 
      productsWithPriceChange, 
      totalPurchases: filteredPurchaseData.length,
      totalSales: filteredSalesData.length,
      totalEdits: filteredPriceEdits.length,
      totalMovements: filteredStockMovements.length,
      totalProductChanges: filteredProductChanges.length,
      stockIn,
      stockOut,
      totalPurchaseQty,
      totalPurchaseAmount,
      totalSalesQty,
      totalSalesAmount,
      totalMRPAmount,
      totalSavings,
    };
  }, [filteredPurchaseData, filteredSalesData, filteredPriceEdits, filteredStockMovements, filteredProductChanges]);

  const stockFlowChart = useMemo(
    () => [
      { name: "Stock In", value: stats.stockIn, fill: "#10b981" },
      { name: "Stock Out", value: stats.stockOut, fill: "#ef4444" },
    ],
    [stats.stockIn, stats.stockOut],
  );

  const clearFilters = () => {
    setSearchTerm("");
    setSelectedSupplier("all");
    setSelectedCustomer("all");
    setStartDate("");
    setEndDate("");
    setShowPriceChangesOnly(false);
    setMovementTypeFilter("all");
  };

  const getPriceChangeIndicator = (batchPrice: number, currentPrice: number | null) => {
    if (currentPrice === null) return { icon: <Minus className="h-4 w-4" />, color: "text-muted-foreground" };
    if (currentPrice > batchPrice) return { icon: <TrendingUp className="h-4 w-4" />, color: "text-green-600" };
    if (currentPrice < batchPrice) return { icon: <TrendingDown className="h-4 w-4" />, color: "text-red-600" };
    return { icon: <Minus className="h-4 w-4" />, color: "text-muted-foreground" };
  };

  const getMovementTypeBadge = (type: string) => {
    const badges: Record<string, { bg: string; text: string; label: string }> = {
      purchase: { bg: "bg-blue-100 dark:bg-blue-900/30", text: "text-blue-700 dark:text-blue-300", label: "Purchase" },
      sale: { bg: "bg-green-100 dark:bg-green-900/30", text: "text-green-700 dark:text-green-300", label: "Sale" },
      purchase_return: { bg: "bg-orange-100 dark:bg-orange-900/30", text: "text-orange-700 dark:text-orange-300", label: "Pur Return" },
      sale_return: { bg: "bg-purple-100 dark:bg-purple-900/30", text: "text-purple-700 dark:text-purple-300", label: "Sale Return" },
      purchase_increase: { bg: "bg-cyan-100 dark:bg-cyan-900/30", text: "text-cyan-700 dark:text-cyan-300", label: "Pur Increase" },
      purchase_decrease: { bg: "bg-amber-100 dark:bg-amber-900/30", text: "text-amber-700 dark:text-amber-300", label: "Pur Decrease" },
      purchase_delete: { bg: "bg-red-100 dark:bg-red-900/30", text: "text-red-700 dark:text-red-300", label: "Pur Delete" },
      sale_delete: { bg: "bg-pink-100 dark:bg-pink-900/30", text: "text-pink-700 dark:text-pink-300", label: "Sale Delete" },
      reconciliation: { bg: "bg-violet-100 dark:bg-violet-900/30", text: "text-violet-700 dark:text-violet-300", label: "Stock Adjustment" },
      stock_settlement: { bg: "bg-indigo-100 dark:bg-indigo-900/30", text: "text-indigo-700 dark:text-indigo-300", label: "Stock Settlement" },
    };
    const badge = badges[type] || { bg: "bg-gray-100 dark:bg-gray-800", text: "text-gray-700 dark:text-gray-300", label: type };
    return <span className={`px-2 py-1 rounded text-xs font-medium ${badge.bg} ${badge.text}`}>{badge.label}</span>;
  };

  const getActionBadge = (action: string) => {
    const badges: Record<string, { bg: string; text: string; icon: any }> = {
      CREATE: { bg: "bg-green-100 dark:bg-green-900/30", text: "text-green-700 dark:text-green-300", icon: Plus },
      UPDATE: { bg: "bg-blue-100 dark:bg-blue-900/30", text: "text-blue-700 dark:text-blue-300", icon: Edit },
      DELETE: { bg: "bg-red-100 dark:bg-red-900/30", text: "text-red-700 dark:text-red-300", icon: Trash2 },
    };
    const badge = badges[action] || { bg: "bg-gray-100", text: "text-gray-700", icon: Edit };
    const Icon = badge.icon;
    return (
      <span className={`px-2 py-1 rounded text-xs font-medium flex items-center gap-1 ${badge.bg} ${badge.text}`}>
        <Icon className="h-3 w-3" />
        {action}
      </span>
    );
  };

  const movementTypes = useMemo(() => {
    const types = [...new Set(stockMovements.map(m => m.movement_type))];
    return types;
  }, [stockMovements]);

  const exportToExcel = async () => {
    const XLSX = await loadXlsx();
    const wb = XLSX.utils.book_new();

    // Purchase Sheet
    const purchaseData = filteredPurchaseData.map(item => ({
      "Date": item.bill_date ? format(new Date(item.bill_date), "dd/MM/yyyy") : "",
      "Bill No": item.software_bill_no || item.bill_number,
      "Barcode": item.barcode,
      "Product Name": item.product_name,
      "Brand": item.brand,
      "Size": item.size,
      "Supplier": item.supplier_name,
      "Qty": item.qty,
      "Purchase Price": item.pur_price,
      "Batch Sale Price": item.sale_price,
      "Current Price": item.current_sale_price ?? "-",
    }));
    const purchaseWs = XLSX.utils.json_to_sheet(purchaseData);
    XLSX.utils.book_append_sheet(wb, purchaseWs, "Purchases");

    // Sales Sheet
    const salesData = filteredSalesData.map(item => ({
      "Date": item.sale_date ? format(new Date(item.sale_date), "dd/MM/yyyy") : "",
      "Sale No": item.sale_number,
      "Barcode": item.barcode,
      "Product Name": item.product_name,
      "Size": item.size,
      "Customer": item.customer_name,
      "Qty": item.quantity,
      "Unit Price": item.unit_price,
      "MRP": item.mrp,
      "Discount %": item.discount_percent,
      "Line Total": item.line_total,
    }));
    const salesWs = XLSX.utils.json_to_sheet(salesData);
    XLSX.utils.book_append_sheet(wb, salesWs, "Sales");

    // Price Edits Sheet
    const editsData = filteredPriceEdits.map(item => ({
      "Date": item.created_at ? format(new Date(item.created_at), "dd/MM/yyyy HH:mm") : "",
      "Barcode": item.barcode,
      "Size": item.size,
      "Old Pur Price": item.old_pur_price ?? "-",
      "New Pur Price": item.new_pur_price ?? "-",
      "Old Sale Price": item.old_sale_price ?? "-",
      "New Sale Price": item.new_sale_price ?? "-",
      "Changed By": item.user_email,
    }));
    const editsWs = XLSX.utils.json_to_sheet(editsData);
    XLSX.utils.book_append_sheet(wb, editsWs, "Price Edits");

    // Stock Movements Sheet
    const movementsData = filteredStockMovements.map(item => ({
      "Date": item.created_at ? format(new Date(item.created_at), "dd/MM/yyyy HH:mm") : "",
      "Type": item.movement_type,
      "Bill No": item.bill_number || "-",
      "Barcode": item.barcode,
      "Product": item.product_name,
      "Size": item.size,
      "Qty Change": item.quantity,
      "Notes": item.notes || "-",
    }));
    const movementsWs = XLSX.utils.json_to_sheet(movementsData);
    XLSX.utils.book_append_sheet(wb, movementsWs, "Stock Movements");

    // Product Changes Sheet
    const productData = filteredProductChanges.map(item => ({
      "Date": item.created_at ? format(new Date(item.created_at), "dd/MM/yyyy HH:mm") : "",
      "Action": item.action,
      "Product Name": item.product_name,
      "Brand": item.brand || "-",
      "Category": item.category || "-",
      "Changed By": item.user_email,
    }));
    const productWs = XLSX.utils.json_to_sheet(productData);
    XLSX.utils.book_append_sheet(wb, productWs, "Product Changes");

    XLSX.writeFile(wb, `Price_History_Report_${format(new Date(), "yyyyMMdd")}.xlsx`);
    toast.success("Exported to Excel");
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="business-insights-workspace min-h-screen bg-slate-50 p-4 md:p-6 print:p-2 print:bg-white">
      {/* Header */}
      <div className="flex items-center justify-between mb-6 print:hidden">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => navigate("/")} className="text-slate-600">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-xl font-bold text-teal-700 tracking-tight leading-none flex items-center gap-2">
              <History className="h-5 w-5 shrink-0" />
              Price & Stock History
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Track prices, stock movements & product changes
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => fetchAllData()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button variant="outline" onClick={exportToExcel}>
            <Download className="h-4 w-4 mr-2" />
            Excel
          </Button>
          <Button variant="outline" onClick={handlePrint}>
            <Printer className="h-4 w-4 mr-2" />
            Print
          </Button>
        </div>
      </div>

      {/* Summary Cards - Clickable with Tooltips */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-2 mb-4 print:hidden">
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" className={KPI_CLICKABLE} onClick={() => setActiveTab("purchases")}>
              <InsightsKpiCard
                label="Purchases"
                value={stats.totalPurchases}
                valueFormat="int"
                tone="neutral"
                sub={`Qty: ${stats.totalPurchaseQty.toLocaleString("en-IN")} · ₹${stats.totalPurchaseAmount.toLocaleString("en-IN")}`}
              />
            </button>
          </TooltipTrigger>
          <TooltipContent>
            <p>View all purchase entries with prices and quantities</p>
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" className={KPI_CLICKABLE} onClick={() => setActiveTab("sales")}>
              <InsightsKpiCard
                label="Sales"
                value={stats.totalSales}
                valueFormat="int"
                tone="neutral"
                sub={`Qty: ${stats.totalSalesQty.toLocaleString("en-IN")} · ₹${stats.totalSalesAmount.toLocaleString("en-IN")}`}
              />
            </button>
          </TooltipTrigger>
          <TooltipContent>
            <p>View all sales transactions with customer details</p>
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" className={KPI_CLICKABLE} onClick={() => setActiveTab("edits")}>
              <InsightsKpiCard
                label="Price Edits"
                value={stats.totalEdits}
                valueFormat="int"
                tone="neutral"
              />
            </button>
          </TooltipTrigger>
          <TooltipContent>
            <p>View price change history (old → new prices)</p>
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" className={KPI_CLICKABLE} onClick={() => setActiveTab("movements")}>
              <InsightsKpiCard
                label="Movements"
                value={stats.totalMovements}
                valueFormat="int"
                tone="neutral"
              />
            </button>
          </TooltipTrigger>
          <TooltipContent>
            <p>View all stock movements (purchases, sales, returns)</p>
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" className={KPI_CLICKABLE} onClick={() => setActiveTab("products")}>
              <InsightsKpiCard
                label="Prod Changes"
                value={stats.totalProductChanges}
                valueFormat="int"
                tone="neutral"
              />
            </button>
          </TooltipTrigger>
          <TooltipContent>
            <p>View product create/update/delete history</p>
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className={KPI_CLICKABLE}
              onClick={() => {
                setActiveTab("movements");
                setMovementTypeFilter("purchase");
              }}
            >
              <InsightsKpiCard
                label="Stock In"
                value={stats.stockIn}
                valueFormat="int"
                tone="positive"
              />
            </button>
          </TooltipTrigger>
          <TooltipContent>
            <p>View stock additions (purchases, returns received)</p>
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className={KPI_CLICKABLE}
              onClick={() => {
                setActiveTab("movements");
                setMovementTypeFilter("sale");
              }}
            >
              <InsightsKpiCard
                label="Stock Out"
                value={stats.stockOut}
                valueFormat="int"
                tone="critical"
              />
            </button>
          </TooltipTrigger>
          <TooltipContent>
            <p>View stock deductions (sales, returns sent)</p>
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className={KPI_CLICKABLE}
              onClick={() => {
                setActiveTab("purchases");
                setShowPriceChangesOnly(true);
              }}
            >
              <InsightsKpiCard
                label="Price Changed"
                value={stats.productsWithPriceChange}
                valueFormat="int"
                tone="attention"
              />
            </button>
          </TooltipTrigger>
          <TooltipContent>
            <p>View products where purchase price changed over time</p>
          </TooltipContent>
        </Tooltip>
      </div>

      {/* Stock flow mini chart */}
      <div className="mb-6 print:hidden max-w-xs">
        <InsightsPanel title="Stock In vs Out" subtitle="Filtered movement quantities" className="h-[180px]">
          <div className="h-[130px] px-2 py-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stockFlowChart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} width={40} />
                <RechartsTooltip contentStyle={{ borderRadius: 8, border: "1px solid #e2e8f0", fontSize: 12 }} />
                <Bar
                  dataKey="value"
                  name="Qty"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={!reduceMotion}
                  animationDuration={900}
                >
                  {stockFlowChart.map((entry) => (
                    <Cell key={entry.name} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </InsightsPanel>
      </div>

      {/* Filters */}
      <Card className="mb-6 print:hidden">
        <CardContent className="p-4">
          <div className="flex flex-wrap items-end gap-4">
            <div className="flex-1 min-w-[200px]">
              <Label className="text-xs mb-1">Search</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search name, barcode, bill... (multi-word AND)"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-9 no-uppercase"
                />
              </div>
            </div>
            
            {activeTab === "purchases" && (
              <div className="w-[180px]">
                <Label className="text-xs mb-1">Supplier</Label>
                <Select value={selectedSupplier} onValueChange={setSelectedSupplier}>
                  <SelectTrigger>
                    <SelectValue placeholder="All Suppliers" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Suppliers</SelectItem>
                    {suppliers.map(s => (
                      <SelectItem key={s.id} value={s.supplier_name}>
                        {s.supplier_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {activeTab === "sales" && (
              <div className="w-[180px]">
                <Label className="text-xs mb-1">Customer</Label>
                {/* Searchable, and draws 100 rows at most: a Select listed every customer at once. */}
                <SearchableSelect
                  value={selectedCustomer}
                  onValueChange={setSelectedCustomer}
                  options={customerNameOptions}
                  allLabel="All Customers"
                  triggerClassName="h-10"
                />
              </div>
            )}

            {activeTab === "movements" && (
              <div className="w-[180px]">
                <Label className="text-xs mb-1">Movement Type</Label>
                <Select value={movementTypeFilter} onValueChange={setMovementTypeFilter}>
                  <SelectTrigger>
                    <SelectValue placeholder="All Types" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Types</SelectItem>
                    {movementTypes.map(type => (
                      <SelectItem key={type} value={type}>
                        {type.replace(/_/g, " ")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="w-[140px]">
              <Label className="text-xs mb-1">From Date</Label>
              <Input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>

            <div className="w-[140px]">
              <Label className="text-xs mb-1">To Date</Label>
              <Input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>

            {activeTab === "purchases" && (
              <div className="flex items-center gap-2">
                <Checkbox
                  id="priceChangesOnly"
                  checked={showPriceChangesOnly}
                  onCheckedChange={(checked) => setShowPriceChangesOnly(checked as boolean)}
                />
                <Label htmlFor="priceChangesOnly" className="text-sm cursor-pointer">
                  Price changes only
                </Label>
              </div>
            )}

            <Button variant="ghost" size="sm" onClick={clearFilters}>
              <X className="h-4 w-4 mr-1" />
              Clear
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className={cn(INSIGHTS_SUB_TAB_LIST, "print:hidden flex-wrap h-auto gap-1 w-full sm:w-fit")}>
          <TabsTrigger value="all" className={cn(INSIGHTS_SUB_TAB_TRIGGER, "gap-2")}>
            <History className="h-4 w-4" />
            All
          </TabsTrigger>
          <TabsTrigger value="purchases" className={cn(INSIGHTS_SUB_TAB_TRIGGER, "gap-2")}>
            <Package className="h-4 w-4" />
            Purchases
          </TabsTrigger>
          <TabsTrigger value="sales" className={cn(INSIGHTS_SUB_TAB_TRIGGER, "gap-2")}>
            <ShoppingCart className="h-4 w-4" />
            Sales
          </TabsTrigger>
          <TabsTrigger value="edits" className={cn(INSIGHTS_SUB_TAB_TRIGGER, "gap-2")}>
            <Edit className="h-4 w-4" />
            Price Edits
          </TabsTrigger>
          <TabsTrigger value="movements" className={cn(INSIGHTS_SUB_TAB_TRIGGER, "gap-2")}>
            <ArrowUpDown className="h-4 w-4" />
            Stock Movements
          </TabsTrigger>
          <TabsTrigger value="products" className={cn(INSIGHTS_SUB_TAB_TRIGGER, "gap-2")}>
            <FileText className="h-4 w-4" />
            Product Changes
          </TabsTrigger>
        </TabsList>

        {/* All History Tab */}
        <TabsContent value="all">
          <Card>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <InsightsTableHeader>
                    <InsightsStaticTh label="Type" />
                    <InsightsStaticTh label="Date" />
                    <InsightsStaticTh label="Reference" />
                    <InsightsStaticTh label="Barcode" />
                    <InsightsStaticTh label="Product" />
                    <InsightsStaticTh label="Size" />
                    <InsightsStaticTh label="Qty" className="text-right" />
                    <InsightsStaticTh label="Price/Info" />
                    <InsightsStaticTh label="Party/User" />
                  </InsightsTableHeader>
                  <TableBody>
                    {loading ? (
                      <TableRow>
                        <TableCell colSpan={12} className="p-3">
                          <ReportPageSkeleton
                            showFilters={false}
                            kpiCount={0}
                            chartBlocks={0}
                            tableRows={8}
                            className="p-0"
                          />
                        </TableCell>
                      </TableRow>
                    ) : combinedHistory.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                          No data found
                        </TableCell>
                      </TableRow>
                    ) : (
                      combinedHistory.slice(0, 300).map((item, idx) => (
                        <TableRow key={idx} className={INSIGHTS_BODY_ROW}>
                          <TableCell>
                            <span className={`px-2 py-1 rounded text-xs font-medium ${
                              item.type === "purchase" ? "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300" :
                              item.type === "sale" ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300" :
                              item.type === "edit" ? "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300" :
                              item.type === "stock" ? "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300" :
                              "bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-300"
                            }`}>
                              {item.type === "purchase" ? "Purchase" :
                               item.type === "sale" ? "Sale" : 
                               item.type === "edit" ? "Edit" :
                               item.type === "stock" ? "Stock" : "Product"}
                            </span>
                          </TableCell>
                          <TableCell className="font-mono text-sm">
                            {item.date ? format(new Date(item.date), "dd/MM/yy") : "-"}
                          </TableCell>
                          <TableCell className="font-mono text-sm">{item.reference}</TableCell>
                          <TableCell className="font-mono">{item.barcode}</TableCell>
                          <TableCell className="max-w-[150px] truncate">{item.product_name}</TableCell>
                          <TableCell>{item.size}</TableCell>
                          <TableCell className={`text-right font-medium ${
                            item.qty !== null && item.qty < 0 ? "text-red-600" : 
                            item.qty !== null && item.qty > 0 ? "text-green-600" : ""
                          }`}>
                            {item.qty !== null ? (item.qty > 0 ? `+${item.qty}` : item.qty) : "-"}
                          </TableCell>
                          <TableCell className="font-medium text-sm">{item.price}</TableCell>
                          <TableCell className="text-muted-foreground text-sm max-w-[150px] truncate">{item.party}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Purchases Tab */}
        <TabsContent value="purchases">
          <Card>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <InsightsTableHeader>
                    <InsightsStaticTh label="Date" className="w-[90px]" />
                    <InsightsStaticTh label="Bill No" className="w-[100px]" />
                    <InsightsStaticTh label="Barcode" className="w-[100px]" />
                    <InsightsStaticTh label="Product" />
                    <InsightsStaticTh label="Size" className="w-[80px]" />
                    <InsightsStaticTh label="Supplier" />
                    <InsightsStaticTh label="Qty" className="w-[60px] text-right" />
                    <InsightsStaticTh label="Pur ₹" className="w-[90px] text-right" />
                    <InsightsStaticTh label="Batch ₹" className="w-[90px] text-right" />
                    <InsightsStaticTh label="Current ₹" className="w-[90px] text-right" />
                    <InsightsStaticTh label="Chg" className="w-[60px] text-center" />
                  </InsightsTableHeader>
                  <TableBody>
                    {loading ? (
                      <TableRow>
                        <TableCell colSpan={12} className="p-3">
                          <ReportPageSkeleton
                            showFilters={false}
                            kpiCount={0}
                            chartBlocks={0}
                            tableRows={8}
                            className="p-0"
                          />
                        </TableCell>
                      </TableRow>
                    ) : filteredPurchaseData.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={11} className="text-center py-8 text-muted-foreground">
                          No purchase history found
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredPurchaseData.map((item) => {
                        const change = getPriceChangeIndicator(item.sale_price, item.current_sale_price);
                        return (
                          <TableRow key={item.id} className={INSIGHTS_BODY_ROW}>
                            <TableCell className="font-mono text-sm">
                              {item.bill_date ? format(new Date(item.bill_date), "dd/MM/yy") : "-"}
                            </TableCell>
                            <TableCell className="font-mono text-sm">
                              {item.software_bill_no || item.bill_number}
                            </TableCell>
                            <TableCell className="font-mono text-sm">{item.barcode}</TableCell>
                            <TableCell className="max-w-[200px] truncate">{item.product_name}</TableCell>
                            <TableCell>{item.size}</TableCell>
                            <TableCell>{item.supplier_name}</TableCell>
                            <TableCell className="text-right">{item.qty}</TableCell>
                            <TableCell className="text-right">₹{item.pur_price}</TableCell>
                            <TableCell className="text-right">₹{item.sale_price}</TableCell>
                            <TableCell className="text-right">
                              {item.current_sale_price !== null ? `₹${item.current_sale_price}` : "-"}
                            </TableCell>
                            <TableCell className={`text-center ${change.color}`}>
                              {change.icon}
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                    {filteredPurchaseData.length > 0 && (
                      <TableRow className="bg-muted/50 font-bold border-t-2">
                        <TableCell colSpan={6} className="text-right">Total:</TableCell>
                        <TableCell className="text-right">{stats.totalPurchaseQty}</TableCell>
                        <TableCell colSpan={2}></TableCell>
                        <TableCell className="text-right">₹{stats.totalPurchaseAmount.toLocaleString()}</TableCell>
                        <TableCell></TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Sales Tab */}
        <TabsContent value="sales">
          <Card>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <InsightsTableHeader>
                    <InsightsStaticTh label="Date" />
                    <InsightsStaticTh label="Sale No" />
                    <InsightsStaticTh label="Barcode" />
                    <InsightsStaticTh label="Product" />
                    <InsightsStaticTh label="Size" />
                    <InsightsStaticTh label="Customer" />
                    <InsightsStaticTh label="Qty" className="text-right" />
                    <InsightsStaticTh label="Unit ₹" className="text-right" />
                    <InsightsStaticTh label="MRP" className="text-right" />
                    <InsightsStaticTh label="Disc %" className="text-right" />
                    <InsightsStaticTh label="Total" className="text-right" />
                    <InsightsStaticTh label="Savings" className="text-right" />
                  </InsightsTableHeader>
                  <TableBody>
                    {loading ? (
                      <TableRow>
                        <TableCell colSpan={12} className="p-3">
                          <ReportPageSkeleton
                            showFilters={false}
                            kpiCount={0}
                            chartBlocks={0}
                            tableRows={8}
                            className="p-0"
                          />
                        </TableCell>
                      </TableRow>
                    ) : filteredSalesData.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={11} className="text-center py-8 text-muted-foreground">
                          No sales history found
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredSalesData.map((item) => {
                        const itemSavings = item.mrp > item.unit_price 
                          ? (item.mrp - item.unit_price) * item.quantity 
                          : 0;
                        return (
                          <TableRow key={item.id} className={INSIGHTS_BODY_ROW}>
                            <TableCell className="font-mono text-sm">
                              {item.sale_date ? format(new Date(item.sale_date), "dd/MM/yy") : "-"}
                            </TableCell>
                            <TableCell className="font-mono text-sm">{item.sale_number}</TableCell>
                            <TableCell className="font-mono text-sm">{item.barcode}</TableCell>
                            <TableCell className="max-w-[200px] truncate">{item.product_name}</TableCell>
                            <TableCell>{item.size}</TableCell>
                            <TableCell>{item.customer_name}</TableCell>
                            <TableCell className="text-right">{item.quantity}</TableCell>
                            <TableCell className="text-right">₹{item.unit_price}</TableCell>
                            <TableCell className="text-right">
                              {item.mrp > item.unit_price ? (
                                <span className="line-through text-muted-foreground">₹{item.mrp}</span>
                              ) : (
                                <span>₹{item.mrp}</span>
                              )}
                            </TableCell>
                            <TableCell className="text-right">{item.discount_percent}%</TableCell>
                            <TableCell className="text-right font-medium">₹{item.line_total}</TableCell>
                            <TableCell className="text-right text-green-600 font-medium">
                              {itemSavings > 0 ? `₹${itemSavings}` : '-'}
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                    {filteredSalesData.length > 0 && (
                      <TableRow className="bg-muted/50 font-bold border-t-2">
                        <TableCell colSpan={6} className="text-right">Total:</TableCell>
                        <TableCell className="text-right">{stats.totalSalesQty}</TableCell>
                        <TableCell colSpan={3}></TableCell>
                        <TableCell className="text-right">₹{stats.totalSalesAmount.toLocaleString()}</TableCell>
                        <TableCell className="text-right text-green-600">₹{stats.totalSavings.toLocaleString()}</TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Price Edits Tab */}
        <TabsContent value="edits">
          <Card>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <InsightsTableHeader>
                    <InsightsStaticTh label="Date & Time" />
                    <InsightsStaticTh label="Barcode" />
                    <InsightsStaticTh label="Size" />
                    <InsightsStaticTh label="Old Pur ₹" className="text-right" />
                    <InsightsStaticTh label="New Pur ₹" className="text-right" />
                    <InsightsStaticTh label="Old Sale ₹" className="text-right" />
                    <InsightsStaticTh label="New Sale ₹" className="text-right" />
                    <InsightsStaticTh label="Changed By" />
                  </InsightsTableHeader>
                  <TableBody>
                    {loading ? (
                      <TableRow>
                        <TableCell colSpan={12} className="p-3">
                          <ReportPageSkeleton
                            showFilters={false}
                            kpiCount={0}
                            chartBlocks={0}
                            tableRows={8}
                            className="p-0"
                          />
                        </TableCell>
                      </TableRow>
                    ) : filteredPriceEdits.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                          No price edit history found
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredPriceEdits.map((item) => (
                        <TableRow key={item.id} className={INSIGHTS_BODY_ROW}>
                          <TableCell className="font-mono text-sm">
                            {item.created_at ? format(new Date(item.created_at), "dd/MM/yy HH:mm") : "-"}
                          </TableCell>
                          <TableCell className="font-mono">{item.barcode}</TableCell>
                          <TableCell>{item.size}</TableCell>
                          <TableCell className="text-right">
                            {item.old_pur_price !== null ? `₹${item.old_pur_price}` : "-"}
                          </TableCell>
                          <TableCell className="text-right font-medium">
                            {item.new_pur_price !== null ? `₹${item.new_pur_price}` : "-"}
                          </TableCell>
                          <TableCell className="text-right">
                            {item.old_sale_price !== null ? `₹${item.old_sale_price}` : "-"}
                          </TableCell>
                          <TableCell className="text-right font-medium">
                            {item.new_sale_price !== null ? `₹${item.new_sale_price}` : "-"}
                          </TableCell>
                          <TableCell className="text-muted-foreground">{item.user_email}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Stock Movements Tab */}
        <TabsContent value="movements">
          <Card>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <InsightsTableHeader>
                    <InsightsStaticTh label="Date & Time" />
                    <InsightsStaticTh label="Type" />
                    <InsightsStaticTh label="Bill No" />
                    <InsightsStaticTh label="Barcode" />
                    <InsightsStaticTh label="Product" />
                    <InsightsStaticTh label="Size" />
                    <InsightsStaticTh label="Qty Change" className="text-right" />
                    <InsightsStaticTh label="Notes" />
                  </InsightsTableHeader>
                  <TableBody>
                    {loading ? (
                      <TableRow>
                        <TableCell colSpan={12} className="p-3">
                          <ReportPageSkeleton
                            showFilters={false}
                            kpiCount={0}
                            chartBlocks={0}
                            tableRows={8}
                            className="p-0"
                          />
                        </TableCell>
                      </TableRow>
                    ) : filteredStockMovements.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                          No stock movement history found
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredStockMovements.map((item) => (
                        <TableRow key={item.id} className={INSIGHTS_BODY_ROW}>
                          <TableCell className="font-mono text-sm">
                            {item.created_at ? format(new Date(item.created_at), "dd/MM/yy HH:mm") : "-"}
                          </TableCell>
                          <TableCell>{getMovementTypeBadge(movementLabelKey(item.movement_type, item.notes))}</TableCell>
                          <TableCell className="font-mono text-sm">{item.bill_number || "-"}</TableCell>
                          <TableCell className="font-mono text-sm">{item.barcode}</TableCell>
                          <TableCell className="max-w-[200px] truncate">{item.product_name}</TableCell>
                          <TableCell>{item.size}</TableCell>
                          <TableCell className={`text-right font-bold ${
                            item.quantity > 0 ? "text-green-600" : "text-red-600"
                          }`}>
                            {item.quantity > 0 ? `+${item.quantity}` : item.quantity}
                          </TableCell>
                          <TableCell className="text-muted-foreground text-sm max-w-[200px] truncate">
                            {item.notes || "-"}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                    {filteredStockMovements.length > 0 && (
                      <TableRow className="bg-muted/50 font-bold border-t-2">
                        <TableCell colSpan={6} className="text-right">Total:</TableCell>
                        <TableCell className="text-right">
                          <span className="text-green-600">+{stats.stockIn}</span>
                          {" / "}
                          <span className="text-red-600">-{stats.stockOut}</span>
                        </TableCell>
                        <TableCell></TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Product Changes Tab */}
        <TabsContent value="products">
          <Card>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <InsightsTableHeader>
                    <InsightsStaticTh label="Date & Time" />
                    <InsightsStaticTh label="Action" />
                    <InsightsStaticTh label="Product Name" />
                    <InsightsStaticTh label="Brand" />
                    <InsightsStaticTh label="Category" />
                    <InsightsStaticTh label="Changed By" />
                  </InsightsTableHeader>
                  <TableBody>
                    {loading ? (
                      <TableRow>
                        <TableCell colSpan={12} className="p-3">
                          <ReportPageSkeleton
                            showFilters={false}
                            kpiCount={0}
                            chartBlocks={0}
                            tableRows={8}
                            className="p-0"
                          />
                        </TableCell>
                      </TableRow>
                    ) : filteredProductChanges.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                          No product change history found
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredProductChanges.map((item) => (
                        <TableRow key={item.id} className={INSIGHTS_BODY_ROW}>
                          <TableCell className="font-mono text-sm">
                            {item.created_at ? format(new Date(item.created_at), "dd/MM/yy HH:mm") : "-"}
                          </TableCell>
                          <TableCell>{getActionBadge(item.action)}</TableCell>
                          <TableCell className="font-medium">{item.product_name}</TableCell>
                          <TableCell>{item.brand || "-"}</TableCell>
                          <TableCell>{item.category || "-"}</TableCell>
                          <TableCell className="text-muted-foreground">{item.user_email}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Print Styles */}
      <style>{`
        @media print {
          .print\\:hidden {
            display: none !important;
          }
          .print\\:p-2 {
            padding: 0.5rem !important;
          }
        }
      `}</style>
    </div>
  );
};

export default PriceHistoryReport;
