import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { CustomerPrintDetailsFields } from "@/components/customers/CustomerPrintDetailsFields";
import { CustomerAddressGroupFields } from "@/components/customers/CustomerAddressGroupFields";
import {
  CUSTOMER_ADDRESS_GROUP_COLUMNS,
  CUSTOMER_GROUP_MAP_QUERY_KEY,
  EMPTY_ADDRESS_GROUP,
  customerAddressGroupPatch,
  isMissingAddressGroupColumn,
  readCustomerAddressGroup,
  stateFromGstin,
  type CustomerAddressGroup,
} from "@/lib/customerAddressGroup";
import {
  CUSTOMER_PRINT_COLUMNS,
  EMPTY_PRINT_DETAILS,
  customerPrintDetailsPatch,
  readCustomerPrintDetails,
  type CustomerPrintDetails,
} from "@/lib/customerPrintDetails";
import { TransporterSelect } from "@/components/transport/TransporterSelect";
import { customerTransporterPatch, transporterInvoiceText } from "@/lib/data/transporters";
import { useEffect, useRef, useState, useMemo, useCallback, type ComponentType } from "react";
import { DashboardStatTile, type DashboardStatTone } from "@/components/dashboard/DashboardStatTile";
import { useDashboardFilterPersistence } from "@/hooks/useDashboardFilterPersistence";
import { useCreateFormDraftPersistence } from "@/hooks/useCreateFormDraftPersistence";
import { restoreDashboardFilters, WINDOW_FILTER_IDS } from "@/lib/dashboardFilterPersistence";
import { Switch } from "@/components/ui/switch";
import { createPortal } from "react-dom";
import { DASHBOARD_TAB_RETURN_QUERY_OPTIONS } from "@/lib/dashboardQueryOptions";
import { STALE_LIVE } from "@/lib/queryStaleTimes";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useAuth } from "@/contexts/AuthContext";
import { invalidateCustomerPointsRelatedQueries } from "@/utils/customerPointsQueryInvalidation";
import { useSettings } from "@/hooks/useSettings";
import { readFieldSalesOwnCustomersOnly } from "@/lib/fieldSalesCustomerScope";
import { CustomerSalesmanSelect, customerSalesmanPatch } from "@/components/customers/CustomerSalesmanSelect";
import { useDashboardInvalidation } from "@/hooks/useDashboardInvalidation";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { MobilePageHeader } from "@/components/mobile/MobilePageHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Plus,
  Pencil,
  Trash2,
  Search,
  FileSpreadsheet,
  Download,
  History,
  Link2,
  Phone,
  Tag,
  ShoppingCart,
  Wallet,
  FileText,
  RefreshCw,
  Eye,
  ArrowUpDown,
  BookOpen,
  ChevronDown,
  Settings2,
  Users,
  Crown,
  AlertTriangle,
  UserX,
  Loader2,
  Cake,
  MessageCircle,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  fetchCustomerSegmentCounts,
  fetchCustomerSegmentIndex,
  CUSTOMER_SEGMENT_HINTS,
  CUSTOMER_SEGMENT_LABELS,
  type CustomerSegment,
} from "@/utils/customerSegments";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { syncUnlinkedSalesIntoCustomerMaster } from "@/utils/salePartyCustomerMaster";
import { useSoftDelete } from "@/hooks/useSoftDelete";
import { handleEnterToNextField } from "@/lib/enterToNextField";
import { ExcelImportDialog, ImportProgress } from "@/components/ExcelImportDialog";
import { customerMasterFields, customerMasterSampleData, normalizePhoneNumber } from "@/utils/excelImportUtils";
import { prepareCustomerImportRows, splitNewCustomers } from "@/utils/customerExcelImport";
import { mobileNumberError } from "@/utils/mobileNumberValidation";
import { assertNoCustomerDuplicate, findExistingCustomerByNameOrPhone } from "@/utils/customerUtils";
import { Checkbox } from "@/components/ui/checkbox";
import { LegacyInvoiceImportDialog } from "@/components/LegacyInvoiceImportDialog";
import { useOpenCustomerAccount } from "@/hooks/useOpenCustomerAccount";
import { RelinkLegacyInvoicesDialog } from "@/components/RelinkLegacyInvoicesDialog";
import { UpdateLegacyPhonesDialog } from "@/components/UpdateLegacyPhonesDialog";
import { BrandDiscountDialog } from "@/components/BrandDiscountDialog";
import { CustomerBalanceImportDialog } from "@/components/CustomerBalanceImportDialog";
import { CustomerLocationFilter } from "@/components/CustomerLocationFilter";
import { customerLocationOrFilter, uniqueCustomerLocations } from "@/utils/customerLocationFilter";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { isBulkWhatsAppEnabled } from "@/utils/whatsappFeatureSwitches";
import { normalizeBulkPhone, type BulkContact } from "@/utils/bulkWhatsAppContacts";
import { useContextMenu, useIsDesktop } from "@/hooks/useContextMenu";
import { DesktopContextMenu, PageContextMenu, ContextMenuItem } from "@/components/DesktopContextMenu";
import { ColumnDef } from "@tanstack/react-table";
import { ERPTable } from "@/components/erp-table";
import { format } from "date-fns";
import type * as XLSXType from "xlsx";
import { CustomerSpecialDaysDialog } from "@/components/customers/CustomerSpecialDaysDialog";
import { isMissingSpecialDayColumnError, toDateInputValue } from "@/utils/customerSpecialDays";
import { CustomerShippingAddressesEditor } from "@/components/CustomerShippingAddressesEditor";
import {
  CustomerCreditTermsFields,
  EMPTY_CREDIT_TERMS_FORM,
  creditTermsToForm,
  type CustomerCreditTermsForm,
} from "@/components/customers/CustomerCreditTermsFields";
import { customerCreditTermsKey, fetchCustomerCreditTerms, useCustomerCreditControl } from "@/hooks/useIndustrialMode";
import { creditTermsPatch } from "@/utils/customerCreditControl";
import { parseCustomerCreditTermsInput, type CustomerCreditTerms } from "@/utils/industrialMode";
import { customerFssaiPatch, normalizeFssaiNumber } from "@/utils/fssai";
import {
  type CustomerShippingAddress,
  cleanCustomerShippingAddresses,
  fetchCustomerShippingAddresses,
  isMissingShippingAddressesColumnError,
  saveCustomerShippingAddresses,
} from "@/utils/customerShippingAddresses";
/** Lazily loaded on export — keeps the xlsx bundle off this page's initial chunk. */
let xlsxModulePromise: Promise<typeof XLSXType> | null = null;
const loadXlsx = (): Promise<typeof XLSXType> => (xlsxModulePromise ??= import("xlsx"));

interface Customer {
  id: string;
  customer_name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  gst_number: string | null;
  opening_balance: number | null;
  discount_percent: number | null;
  points_balance?: number | null;
  created_at: string;
}

const ITEMS_PER_PAGE = 200;

// F4: Narrow SELECT list — was SELECT * (22 cols). List row + edit dialog only
// read these fields. Cuts payload ~60% on Customer Master pagination.
const CUSTOMER_LIST_COLUMNS =
  "id, customer_name, phone, email, address, gst_number, opening_balance, discount_percent, transport_details, portal_enabled, points_balance, created_at";

/** Hidden by default; users can enable via Columns toolbar. */
const CUSTOMER_MASTER_DEFAULT_COLUMN_VISIBILITY: Record<string, boolean> = {
  email: false,
  gst_number: false,
};

/** Resolve points column visibility using the same defaults+saved merge as ERPTable. */
function isCustomerMasterPointsColumnVisible(enablePointsSystem: boolean): boolean {
  if (!enablePointsSystem) return false;
  try {
    const raw = localStorage.getItem("erp-table-customer_master");
    if (!raw) return true;
    const saved = JSON.parse(raw) as { columnVisibility?: Record<string, boolean> };
    if (saved.columnVisibility && Object.prototype.hasOwnProperty.call(saved.columnVisibility, "points_balance")) {
      return !!saved.columnVisibility.points_balance;
    }
  } catch {
    // ignore
  }
  return true;
}

type SegmentFilter = CustomerSegment | "all";

const fmtInr = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(n || 0);

const segmentBadgeClass = (seg: CustomerSegment) => {
  switch (seg) {
    case "vip":
      return "bg-amber-100 text-amber-800 border-amber-200";
    case "regular":
      return "bg-emerald-100 text-emerald-800 border-emerald-200";
    case "risk":
      return "bg-orange-100 text-orange-800 border-orange-200";
    case "lost":
      return "bg-slate-200 text-slate-700 border-slate-300";
  }
};

function parseCustomerPointsInput(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const n = Math.floor(Number(trimmed));
  if (!Number.isFinite(n) || n < 0) {
    throw new Error("Points must be a whole number of 0 or more");
  }
  return n;
}

const CustomerMaster = () => {
  const [searchQuery, setSearchQuery] = useState("");
  const [segmentFilter, setSegmentFilter] = useState<SegmentFilter>("all");
  const [locationFilter, setLocationFilter] = useState("");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [formData, setFormData] = useState({
    customer_name: "",
    phone: "",
    email: "",
    address: "",
    gst_number: "",
    fssai_number: "",
    opening_balance: "",
    discount_percent: "",
    transport_details: "",
    transporter_id: "",
    portal_enabled: false,
    points_balance: "",
    birthday: "",
    anniversary: "",
  });
  const { toast } = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const queryClient = useQueryClient();
  const creditControl = useCustomerCreditControl();
  const [creditTermsForm, setCreditTermsForm] = useState<CustomerCreditTermsForm>(EMPTY_CREDIT_TERMS_FORM);
  const { user } = useAuth();
  const { currentOrganization, organizationRole } = useOrganization();
  const { hasMenuAccess, isAdmin: isAdminPermissions } = useUserPermissions();

  useEffect(() => {
    const orgId = currentOrganization?.id;
    if (!orgId) return;
    let cancelled = false;
    void syncUnlinkedSalesIntoCustomerMaster(orgId)
      .then((result) => {
        if (cancelled || (result.created === 0 && result.linked === 0)) return;
        void queryClient.invalidateQueries({ queryKey: ["customers", orgId] });
        void queryClient.invalidateQueries({ queryKey: ["customers-count", orgId] });
        void queryClient.invalidateQueries({ queryKey: ["customer-segments", orgId] });
        void queryClient.invalidateQueries({ queryKey: ["customer-segment-counts", orgId] });
      })
      .catch((error) => {
        console.error("Customer Master could not add POS customers:", error);
        if (!cancelled) {
          toastRef.current({
            title: "Customer list incomplete",
            description: "POS customer names could not be added to Customer Master.",
            variant: "destructive",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [currentOrganization?.id, queryClient]);
  const { data: orgSettings, isLoading: settingsLoading } = useSettings();
  const ownCustomersRule = readFieldSalesOwnCustomersOnly((orgSettings as { sale_settings?: unknown } | null)?.sale_settings);
  const enablePointsSystem = !!(orgSettings as { sale_settings?: { enable_points_system?: boolean } } | null)
    ?.sale_settings?.enable_points_system;
  // Typing a points balance by hand is off unless Settings → Sale allows it (Dec 2026: a manual
  // 800 → 1100 change was then redeemed on a bill).
  const allowManualPoints =
    enablePointsSystem &&
    (orgSettings as { sale_settings?: { allow_manual_points_edit?: boolean } } | null)?.sale_settings
      ?.allow_manual_points_edit === true;
  const defaultColumnVisibility = useMemo(
    () => ({
      ...CUSTOMER_MASTER_DEFAULT_COLUMN_VISIBILITY,
      points_balance: enablePointsSystem,
    }),
    [enablePointsSystem],
  );
  const { invalidateCustomers } = useDashboardInvalidation();
  const [showExcelImport, setShowExcelImport] = useState(false);
  const [showSpecialDays, setShowSpecialDays] = useState(false);
  /** Birthday/anniversary as loaded for the customer being edited (to know when one was cleared). */
  const editingSpecialDaysRef = useRef<{ birthday: string; anniversary: string }>({ birthday: "", anniversary: "" });
  const editingFssaiRef = useRef("");
  /** Transporter saved on the customer being edited (sent again only when changed). */
  const editingTransporterRef = useRef("");
  // Customer Master → Salesman (SQL 168), shown and saved only while Settings → Sale →
  // "Salesmen see only their own customers" is on.
  const [salesmanId, setSalesmanId] = useState("");
  const editingSalesmanRef = useRef("");
  /** "Print on bill" name and address (separate state: its columns may not exist before the SQL). */
  const [printDetails, setPrintDetails] = useState<CustomerPrintDetails>(EMPTY_PRINT_DETAILS);
  const editingPrintDetailsRef = useRef<CustomerPrintDetails>(EMPTY_PRINT_DETAILS);
  const [addressGroup, setAddressGroup] = useState<CustomerAddressGroup>(EMPTY_ADDRESS_GROUP);
  const editingAddressGroupRef = useRef<CustomerAddressGroup>(EMPTY_ADDRESS_GROUP);
  /** Typing a GST number fills a blank State from its first two digits. */
  const changeGstNumber = (gst: string) => {
    setFormData((prev) => ({ ...prev, gst_number: gst }));
    const st = stateFromGstin(gst.trim());
    if (st) setAddressGroup((prev) => (prev.state.trim() ? prev : { ...prev, state: st }));
  };
  const [shippingAddresses, setShippingAddresses] = useState<CustomerShippingAddress[]>([]);
  const editingShippingAddressesRef = useRef<CustomerShippingAddress[]>([]);
  const [showLegacyImport, setShowLegacyImport] = useState(false);
  const [showBalanceImport, setShowBalanceImport] = useState(false);
  const [selectedCustomers, setSelectedCustomers] = useState<Set<string>>(new Set());
  const [currentPage, setCurrentPage] = useState(1);
  const openCustomerAccount = useOpenCustomerAccount();
  const [showRelinkDialog, setShowRelinkDialog] = useState(false);
  const [showBrandDiscountDialog, setShowBrandDiscountDialog] = useState(false);
  const [selectedCustomerForBrandDiscount, setSelectedCustomerForBrandDiscount] = useState<{ id: string; name: string } | null>(null);
  const [showUpdatePhonesDialog, setShowUpdatePhonesDialog] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const { orgNavigate: navigate } = useOrgNavigation();

  const isDesktop = useIsDesktop();
  const rowContextMenu = useContextMenu<Customer>();
  const pageContextMenu = useContextMenu<void>();

  const getCustomerContextMenuItems = (customer: Customer): ContextMenuItem[] => {
    return [
      {
        label: "View Ledger",
        icon: Eye,
        onClick: () => {
          openCustomerAccount(customer.id, customer.customer_name);
        },
      },
      {
        label: "Edit Customer",
        icon: Pencil,
        onClick: () => handleEdit(customer),
      },
      { label: "", separator: true, onClick: () => {} },
      {
        label: "POS Sale",
        icon: ShoppingCart,
        onClick: () => navigate(`/pos-sales?customerId=${customer.id}`),
      },
      {
        label: "Add Invoice",
        icon: FileText,
        onClick: () => navigate(`/sales-invoice/new?customerId=${customer.id}`),
      },
      {
        label: "Add Payment",
        icon: Wallet,
        onClick: () => navigate(`/payments-dashboard?customerId=${customer.id}`),
      },
      { label: "", separator: true, onClick: () => {} },
      {
        label: "Brand Discounts",
        icon: Tag,
        onClick: () => {
          setSelectedCustomerForBrandDiscount({ id: customer.id, name: customer.customer_name });
          setShowBrandDiscountDialog(true);
        },
      },
      { label: "", separator: true, onClick: () => {} },
      {
        label: "Delete Customer",
        icon: Trash2,
        onClick: () => handleDelete(customer.id),
        destructive: true,
      },
    ];
  };

  const getPageContextMenuItems = (): ContextMenuItem[] => [
    {
      label: "POS Billing",
      icon: ShoppingCart,
      onClick: () => navigate("/pos-sales"),
    },
    {
      label: "Stock Report",
      icon: History,
      onClick: () => navigate("/stock-report"),
    },
    { label: "", separator: true, onClick: () => {} },
    {
      label: "Add New Customer",
      icon: Plus,
      onClick: () => { resetForm(); setIsDialogOpen(true); },
    },
    {
      label: "Add Invoice",
      icon: FileText,
      onClick: () => navigate("/sales-invoice/new"),
    },
    {
      label: "Refresh List",
      icon: RefreshCw,
      onClick: () => queryClient.invalidateQueries({ queryKey: ["customers"] }),
    },
  ];

  const handleRowContextMenu = (e: React.MouseEvent, customer: Customer) => {
    if (!isDesktop) return;
    rowContextMenu.openMenu(e, customer);
  };

  const handlePageContextMenu = (e: React.MouseEvent) => {
    if (!isDesktop) return;
    const target = e.target as HTMLElement;
    if (target.closest('tr') || target.closest('button') || target.closest('a')) return;
    pageContextMenu.openMenu(e, undefined);
  };

  const [debouncedSearch, setDebouncedSearch] = useState("");
  const searchTimerRef = useState<ReturnType<typeof setTimeout> | null>(null);

  useCreateFormDraftPersistence(
    `${WINDOW_FILTER_IDS.customers}:create`,
    currentOrganization?.id,
    isDialogOpen,
    formData,
    setIsDialogOpen,
    setFormData,
    { enabled: !editingCustomer },
  );

  useDashboardFilterPersistence(
    WINDOW_FILTER_IDS.customers,
    currentOrganization?.id,
    useMemo(
      () => ({ searchQuery, segmentFilter, locationFilter, currentPage }),
      [searchQuery, segmentFilter, locationFilter, currentPage],
    ),
    (saved) => {
      restoreDashboardFilters(saved, {
        strings: [
          ["searchQuery", (v) => {
            setSearchQuery(v);
            setDebouncedSearch(v);
          }],
          ["segmentFilter", (v) => setSegmentFilter(v as SegmentFilter)],
          ["locationFilter", setLocationFilter],
        ],
        numbers: [["currentPage", setCurrentPage]],
      });
    },
  );
  
  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    setCurrentPage(1);
    if (searchTimerRef[0]) clearTimeout(searchTimerRef[0]);
    searchTimerRef[0] = setTimeout(() => setDebouncedSearch(value), 300);
  };

  const handleLocationFilter = (location: string) => {
    setLocationFilter(location);
    setCurrentPage(1);
  };

  const { data: totalCount = 0 } = useQuery({
    queryKey: ["customers-count", currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization?.id) return 0;
      const { count, error } = await supabase
        .from("customers")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", currentOrganization.id)
        .is("deleted_at", null);
      if (error) throw error;
      return count || 0;
    },
    enabled: !!currentOrganization?.id,
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
    staleTime: 60000,
  });

  // The city list reads every customer address, so it loads the first time the location
  // filter opens (or when a city filter is already set), not on every page open.
  const [locationListWanted, setLocationListWanted] = useState(false);
  const openLocationList = useCallback((open: boolean) => {
    if (open) setLocationListWanted(true);
  }, []);
  const { data: locationOptions = [], isFetching: locationOptionsLoading } = useQuery({
    queryKey: ["customer-locations", currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization?.id) return [] as string[];
      const addresses: Array<string | null> = [];
      const BATCH = 1000;
      let from = 0;
      while (true) {
        const { data, error } = await supabase
          .from("customers")
          .select("address")
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null)
          .not("address", "is", null)
          .range(from, from + BATCH - 1);
        if (error) throw error;
        const batch = data || [];
        for (const row of batch) addresses.push(row.address);
        if (batch.length < BATCH) break;
        from += BATCH;
        if (from >= 20000) break;
      }
      return uniqueCustomerLocations(addresses);
    },
    enabled: !!currentOrganization?.id && (locationListWanted || !!locationFilter),
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
    staleTime: 5 * 60 * 1000,
  });

  /**
   * Fast chip counts via get_customer_segment_counts — independent of the full
   * per-customer index so the list can paint while segments resolve.
   */
  const {
    data: segmentCountsRpc,
    isLoading: segmentCountsLoading,
    isError: segmentCountsError,
    refetch: refetchSegmentCounts,
  } = useQuery({
    queryKey: ["customer-segment-counts", currentOrganization?.id],
    queryFn: () => fetchCustomerSegmentCounts(currentOrganization!.id),
    enabled: !!currentOrganization?.id,
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
    staleTime: 5 * 60 * 1000,
    retry: 2,
  });

  const {
    data: segmentIndex,
    isLoading: segmentsLoading,
    isError: segmentsError,
    refetch: refetchSegments,
  } = useQuery({
    queryKey: ["customer-segments", currentOrganization?.id],
    queryFn: () => fetchCustomerSegmentIndex(currentOrganization!.id),
    enabled: !!currentOrganization?.id,
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
    staleTime: 5 * 60 * 1000,
    retry: 2,
  });

  const refetchAllSegments = () => {
    void refetchSegmentCounts();
    void refetchSegments();
  };

  const { data: customersPage, isLoading } = useQuery({
    queryKey: ["customers", currentOrganization?.id, debouncedSearch, currentPage, segmentFilter, locationFilter],
    queryFn: async () => {
      if (!currentOrganization?.id) return { customers: [] as Customer[], filteredCount: 0 };

      const offset = (currentPage - 1) * ITEMS_PER_PAGE;
      const term = debouncedSearch.trim();
      const orgId = currentOrganization.id;
      const nameSearchOr = term
        ? `customer_name.ilike.${pgFilterValue(`%${term}%`)},phone.ilike.${pgFilterValue(`%${term}%`)},email.ilike.${pgFilterValue(`%${term}%`)},address.ilike.${pgFilterValue(`%${term}%`)}`
        : null;
      const locationOr = customerLocationOrFilter(locationFilter);

      const applySearchAndLocation = <T extends { or: (filters: string) => T }>(query: T): T => {
        let next = query;
        if (nameSearchOr) next = next.or(nameSearchOr);
        if (locationOr) next = next.or(locationOr);
        return next;
      };

      const fetchByIds = async (ids: string[]) => {
        if (ids.length === 0) return [] as Customer[];
        const { data, error } = await supabase
          .from("customers")
          .select(CUSTOMER_LIST_COLUMNS)
          .eq("organization_id", orgId)
          .is("deleted_at", null)
          .in("id", ids)
          .order("customer_name", { ascending: true });
        if (error) throw error;
        const orderMap = new Map(ids.map((id, i) => [id, i]));
        return ((data || []) as Customer[]).sort(
          (a, b) => (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0),
        );
      };

      if (segmentFilter !== "all" && segmentIndex) {
        const segmentIds = Object.entries(segmentIndex.segments)
          .filter(([, seg]) => seg === segmentFilter)
          .map(([id]) => id)
          .sort((a, b) => {
            const sa = segmentIndex.stats[a]?.lastSaleDate ?? "";
            const sb = segmentIndex.stats[b]?.lastSaleDate ?? "";
            if (sa !== sb) return sb.localeCompare(sa);
            return (
              (segmentIndex.stats[b]?.revenue ?? 0) -
              (segmentIndex.stats[a]?.revenue ?? 0)
            );
          });

        if (segmentIds.length === 0) {
          return { customers: [], filteredCount: 0 };
        }

        if (nameSearchOr || locationOr) {
          // Search / location within segment IDs in batches — avoid org-wide unbounded id dump.
          const SEGMENT_IN_BATCH = 200;
          const matchSet = new Set<string>();
          for (let i = 0; i < segmentIds.length; i += SEGMENT_IN_BATCH) {
            const chunk = segmentIds.slice(i, i + SEGMENT_IN_BATCH);
            const searchQuery = applySearchAndLocation(
              supabase
                .from("customers")
                .select("id")
                .eq("organization_id", orgId)
                .is("deleted_at", null)
                .in("id", chunk),
            );
            const { data: searchRows, error: searchErr } = await searchQuery;
            if (searchErr) throw searchErr;
            for (const row of searchRows || []) {
              if (row.id) matchSet.add(row.id);
            }
          }
          const intersection = segmentIds.filter((id) => matchSet.has(id));
          const filteredCount = intersection.length;
          const pageIds = intersection.slice(offset, offset + ITEMS_PER_PAGE);
          const customers = await fetchByIds(pageIds);
          return { customers, filteredCount };
        }

        const filteredCount = segmentIds.length;
        const pageIds = segmentIds.slice(offset, offset + ITEMS_PER_PAGE);
        const customers = await fetchByIds(pageIds);
        return { customers, filteredCount };
      }

      let query = applySearchAndLocation(
        supabase
          .from("customers")
          // Exact, not "planned": the planner estimate stays at the old size after a bulk
          // Excel import (showed "1 of 1 records" with 650 customers and no next page).
          .select(CUSTOMER_LIST_COLUMNS, { count: "exact" })
          .eq("organization_id", orgId)
          .is("deleted_at", null),
      );

      const { data, error, count } = await query
        .order("created_at", { ascending: false })
        .order("id")
        .range(offset, offset + ITEMS_PER_PAGE - 1);

      if (error) throw error;
      return { customers: (data || []) as Customer[], filteredCount: count || 0 };
    },
    enabled: !!currentOrganization?.id && (segmentFilter === "all" || !!segmentIndex),
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
    staleTime: STALE_LIVE,
  });

  const customers = customersPage?.customers || [];
  const filteredCount = customersPage?.filteredCount || 0;

  const visibleCustomerIds = customers.map(c => c.id);
  const { data: advanceBalances = {} } = useQuery({
    queryKey: ["customer-advances-summary", currentOrganization?.id, visibleCustomerIds],
    queryFn: async () => {
      if (!currentOrganization?.id || visibleCustomerIds.length === 0) return {};
      
      const { data, error } = await supabase
        .from("customer_advances")
        .select("customer_id, amount, used_amount")
        .eq("organization_id", currentOrganization.id)
        .in("status", ["active", "partially_used"])
        .in("customer_id", visibleCustomerIds);
      
      if (error) throw error;
      
      const balanceMap: Record<string, number> = {};
      data?.forEach(adv => {
        const available = (adv.amount || 0) - (adv.used_amount || 0);
        if (available > 0) {
          balanceMap[adv.customer_id] = (balanceMap[adv.customer_id] || 0) + available;
        }
      });
      return balanceMap;
    },
    enabled: !!currentOrganization?.id && visibleCustomerIds.length > 0,
    staleTime: 5 * 60 * 1000,
  });

  /**
   * Birthday / anniversary are saved in a second step so a shop that has not run the
   * birthday SQL yet can still save customers (only these two fields are skipped).
   */
  const saveCustomerSpecialDays = async (
    customerId: string,
    data: { birthday: string; anniversary: string },
    previous: { birthday: string; anniversary: string },
  ) => {
    if (!currentOrganization?.id) return;
    const patch: { birthday?: string | null; anniversary?: string | null } = {};
    for (const key of ["birthday", "anniversary"] as const) {
      const next = toDateInputValue(data[key]);
      if (next !== previous[key]) patch[key] = next || null;
    }
    if (Object.keys(patch).length === 0) return;
    const { error } = await supabase
      .from("customers")
      .update(patch)
      .eq("id", customerId)
      .eq("organization_id", currentOrganization.id);
    if (error) {
      toast({
        title: "Birthday / anniversary not saved",
        description: isMissingSpecialDayColumnError(error)
          ? "Run the birthday SQL first. The rest of the customer was saved."
          : error.message,
        variant: "destructive",
      });
    } else {
      queryClient.invalidateQueries({ queryKey: ["customer-special-days"] });
    }
  };

  /** Saved in a second step (like birthdays) so shops without the shipping SQL can still save customers. */
  /** Industrial mode only: credit terms live in columns the retail select never reads. */
  const saveCustomerCreditTerms = async (customerId: string, terms: Partial<CustomerCreditTerms> | null) => {
    if (!terms || !currentOrganization?.id) return;
    const { error } = await supabase
      .from("customers" as any)
      .update(terms)
      .eq("id", customerId)
      .eq("organization_id", currentOrganization.id);
    if (error) throw new Error(`Customer saved, but credit terms were not: ${error.message}`);
    queryClient.invalidateQueries({ queryKey: customerCreditTermsKey(currentOrganization.id, customerId) });
  };

  const saveShippingAddresses = async (customerId: string, rows: CustomerShippingAddress[]) => {
    if (!currentOrganization?.id) return;
    const next = cleanCustomerShippingAddresses(rows);
    if (JSON.stringify(next) === JSON.stringify(cleanCustomerShippingAddresses(editingShippingAddressesRef.current))) return;
    const { error } = await saveCustomerShippingAddresses(currentOrganization.id, customerId, next);
    if (error) {
      toast({
        title: "Shipping addresses not saved",
        description: isMissingShippingAddressesColumnError(error)
          ? "Run the shipping addresses SQL first. The rest of the customer was saved."
          : error.message,
        variant: "destructive",
      });
    } else {
      queryClient.invalidateQueries({ queryKey: ["customer-shipping-addresses"] });
    }
  };

  const createCustomer = useMutation({
    mutationFn: async (data: typeof formData) => {
      if (!currentOrganization?.id) throw new Error("No organization selected");
      if (!data.customer_name.trim() && !data.phone.trim()) throw new Error("Either customer name or phone number is required");
      const phoneError = mobileNumberError(data.phone);
      if (phoneError) throw new Error(phoneError);
      const normalizedPhone = data.phone.trim() ? normalizePhoneNumber(data.phone) : null;

      const duplicateCheck = await findExistingCustomerByNameOrPhone(currentOrganization.id, {
        customer_name: data.customer_name,
        phone: data.phone,
      });
      assertNoCustomerDuplicate(duplicateCheck);
      
      const pointsBalance = allowManualPoints ? parseCustomerPointsInput(data.points_balance) : 0;
      const creditTerms = creditControl.fieldsVisible
        ? creditTermsPatch(parseCustomerCreditTermsInput(creditTermsForm), creditControl.industrial)
        : null;

      const customerData: any = {
        customer_name: (data.customer_name.trim() || normalizedPhone || "WALK-IN").toUpperCase(),
        phone: normalizedPhone || null,
        email: data.email,
        address: data.address,
        gst_number: data.gst_number,
        opening_balance: data.opening_balance ? parseFloat(data.opening_balance) : 0,
        discount_percent: data.discount_percent ? parseFloat(data.discount_percent) : 0,
        transport_details: data.transport_details || null,
        portal_enabled: data.portal_enabled || false,
        organization_id: currentOrganization.id,
        ...customerFssaiPatch(data.fssai_number),
        ...customerTransporterPatch(data.transporter_id),
        ...(ownCustomersRule ? customerSalesmanPatch(salesmanId) : {}),
        ...customerPrintDetailsPatch(printDetails),
        ...customerAddressGroupPatch(addressGroup),
      };
      if (enablePointsSystem) {
        customerData.points_balance = pointsBalance;
      }
      const { data: inserted, error } = await supabase
        .from("customers")
        .insert([customerData])
        .select("id")
        .single();
      if (error) {
        if (isMissingAddressGroupColumn(error)) throw new Error("State / Pin Code / Country / Group need SQL 245 run first. Clear those boxes to save now.");
        throw error;
      }
      if (inserted?.id) {
        await saveCustomerSpecialDays(inserted.id, data, { birthday: "", anniversary: "" });
        await saveShippingAddresses(inserted.id, shippingAddresses);
        await saveCustomerCreditTerms(inserted.id, creditTerms);
      }
      if (enablePointsSystem && pointsBalance > 0 && inserted?.id) {
        const { error: historyError } = await supabase.from("customer_points_history").insert({
          organization_id: currentOrganization.id,
          customer_id: inserted.id,
          transaction_type: "adjusted",
          points: pointsBalance,
          description: "Opening points balance (Customer Master)",
          created_by: user?.id,
        });
        if (historyError) throw historyError;
      }
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      queryClient.invalidateQueries({ queryKey: ["customer-locations"] });
      queryClient.invalidateQueries({ queryKey: ["customer-segments"] });
      queryClient.invalidateQueries({ queryKey: ["customers-count"] });
      queryClient.invalidateQueries({ queryKey: ["customer-segment-counts"] });
      invalidateCustomers(currentOrganization?.id);
      void queryClient.invalidateQueries({ queryKey: [CUSTOMER_GROUP_MAP_QUERY_KEY] });
      if (allowManualPoints && parseCustomerPointsInput(variables.points_balance) > 0) {
        invalidateCustomerPointsRelatedQueries(queryClient, {
          organizationId: currentOrganization?.id,
        });
      }
      toast({ title: "Customer created successfully" });
      resetForm();
      setIsDialogOpen(false);
    },
    onError: (error) => {
      toast({ title: "Error creating customer", description: error.message, variant: "destructive" });
    },
  });

  const updateCustomer = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: typeof formData }) => {
      if (!currentOrganization?.id) throw new Error("No organization selected");
      if (!data.customer_name.trim() && !data.phone.trim()) throw new Error("Either customer name or phone number is required");
      // Existing customers may carry an older short number; only check it when the user changed it.
      const phoneChanged = data.phone.trim() !== (editingCustomer?.phone || "").trim();
      const phoneError = phoneChanged ? mobileNumberError(data.phone) : null;
      if (phoneError) throw new Error(phoneError);
      const normalizedPhone = data.phone.trim() ? normalizePhoneNumber(data.phone) : null;

      const duplicateCheck = await findExistingCustomerByNameOrPhone(
        currentOrganization.id,
        { customer_name: data.customer_name, phone: data.phone },
        { excludeId: id },
      );
      assertNoCustomerDuplicate(duplicateCheck);
      
      const previousPoints = Number(editingCustomer?.points_balance ?? 0);
      const nextPoints = allowManualPoints ? parseCustomerPointsInput(data.points_balance) : previousPoints;
      const creditTerms = creditControl.fieldsVisible
        ? creditTermsPatch(parseCustomerCreditTermsInput(creditTermsForm), creditControl.industrial)
        : null;

      const customerData: any = {
        customer_name: (data.customer_name.trim() || normalizedPhone || "WALK-IN").toUpperCase(),
        phone: normalizedPhone || null,
        email: data.email,
        address: data.address,
        gst_number: data.gst_number,
        opening_balance: data.opening_balance ? parseFloat(data.opening_balance) : 0,
        discount_percent: data.discount_percent ? parseFloat(data.discount_percent) : 0,
        transport_details: data.transport_details || null,
        portal_enabled: data.portal_enabled || false,
        ...customerFssaiPatch(data.fssai_number, editingFssaiRef.current),
        ...customerTransporterPatch(data.transporter_id, editingTransporterRef.current),
        ...(ownCustomersRule ? customerSalesmanPatch(salesmanId, editingSalesmanRef.current) : {}),
        ...customerPrintDetailsPatch(printDetails, editingPrintDetailsRef.current),
        ...customerAddressGroupPatch(addressGroup, editingAddressGroupRef.current),
      };
      if (allowManualPoints) {
        customerData.points_balance = nextPoints;
      }
      const { error } = await supabase
        .from("customers")
        .update(customerData)
        .eq("id", id)
        .eq("organization_id", currentOrganization.id);
      if (error) {
        if (isMissingAddressGroupColumn(error)) throw new Error("State / Pin Code / Country / Group need SQL 245 run first. Clear those boxes to save now.");
        throw error;
      }
      await saveCustomerSpecialDays(id, data, editingSpecialDaysRef.current);
      await saveShippingAddresses(id, shippingAddresses);
      await saveCustomerCreditTerms(id, creditTerms);

      const pointsDelta = nextPoints - previousPoints;
      if (allowManualPoints && pointsDelta !== 0) {
        const { error: historyError } = await supabase.from("customer_points_history").insert({
          organization_id: currentOrganization.id,
          customer_id: id,
          transaction_type: "adjusted",
          points: pointsDelta,
          description: `Manual points adjustment (Customer Master): ${previousPoints} → ${nextPoints}`,
          created_by: user?.id,
        });
        if (historyError) throw historyError;
      }
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      queryClient.invalidateQueries({ queryKey: ["customer-locations"] });
      queryClient.invalidateQueries({ queryKey: ["customer-segments"] });
      queryClient.invalidateQueries({ queryKey: ["customers-count"] });
      queryClient.invalidateQueries({ queryKey: ["customer-segment-counts"] });
      invalidateCustomerPointsRelatedQueries(queryClient, {
        organizationId: currentOrganization?.id,
        customerId: variables.id,
      });
      void queryClient.invalidateQueries({ queryKey: [CUSTOMER_GROUP_MAP_QUERY_KEY] });
      toast({ title: "Customer updated successfully" });
      resetForm();
      setIsDialogOpen(false);
    },
    onError: (error) => {
      toast({ title: "Error updating customer", description: error.message, variant: "destructive" });
    },
  });

  const { softDelete, bulkSoftDelete } = useSoftDelete();

  const deleteCustomer = useMutation({
    mutationFn: async (id: string) => {
      const success = await softDelete("customers", id);
      if (!success) throw new Error("Failed to delete customer");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      queryClient.invalidateQueries({ queryKey: ["customer-locations"] });
      queryClient.invalidateQueries({ queryKey: ["customer-segments"] });
      queryClient.invalidateQueries({ queryKey: ["customers-count"] });
      queryClient.invalidateQueries({ queryKey: ["customer-segment-counts"] });
      toast({ title: "Customer moved to recycle bin" });
    },
    onError: (error: any) => {
      toast({ title: "Error deleting customer", description: error.message, variant: "destructive" });
    },
  });

  const bulkDeleteCustomers = useMutation({
    mutationFn: async (ids: string[]) => {
      const count = await bulkSoftDelete("customers", ids);
      if (count === 0) throw new Error("Failed to delete customers");
      return count;
    },
    onSuccess: (count) => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      queryClient.invalidateQueries({ queryKey: ["customer-locations"] });
      queryClient.invalidateQueries({ queryKey: ["customer-segments"] });
      queryClient.invalidateQueries({ queryKey: ["customers-count"] });
      queryClient.invalidateQueries({ queryKey: ["customer-segment-counts"] });
      toast({ title: `${count} customers moved to recycle bin` });
      setSelectedCustomers(new Set());
    },
    onError: (error: any) => {
      toast({ title: "Error deleting customers", description: error.message, variant: "destructive" });
    },
  });

  const resetForm = () => {
    setFormData({
      customer_name: "",
      phone: "",
      email: "",
      address: "",
      gst_number: "",
      fssai_number: "",
      opening_balance: "",
      discount_percent: "",
      transport_details: "",
      transporter_id: "",
      portal_enabled: false,
      points_balance: "",
      birthday: "",
      anniversary: "",
    });
    setShippingAddresses([]);
    editingShippingAddressesRef.current = [];
    setPrintDetails(EMPTY_PRINT_DETAILS);
    editingPrintDetailsRef.current = EMPTY_PRINT_DETAILS;
    setAddressGroup(EMPTY_ADDRESS_GROUP);
    editingAddressGroupRef.current = EMPTY_ADDRESS_GROUP;
    setCreditTermsForm(EMPTY_CREDIT_TERMS_FORM);
    setSalesmanId("");
    editingSalesmanRef.current = "";
    setEditingCustomer(null);
  };

  /** Picking a transporter also fills the transport text that invoices already print. */
  const pickTransporter = (
    transporterId: string,
    transporter: { transporter_name: string; phone: string | null; transporter_gstin: string | null } | null,
  ) => {
    setFormData((prev) => ({
      ...prev,
      transporter_id: transporterId,
      transport_details: transporter ? transporterInvoiceText(transporter) : prev.transport_details,
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (createCustomer.isPending || updateCustomer.isPending) return;
    if (editingCustomer) {
      updateCustomer.mutate({ id: editingCustomer.id, data: formData });
    } else {
      createCustomer.mutate(formData);
    }
  };

  const customerSubmitPending = createCustomer.isPending || updateCustomer.isPending;

  const handleEdit = (customer: Customer) => {
    setEditingCustomer(customer);
    setCreditTermsForm(EMPTY_CREDIT_TERMS_FORM);
    setFormData({
      customer_name: customer.customer_name,
      phone: customer.phone || "",
      email: customer.email || "",
      address: customer.address || "",
      gst_number: customer.gst_number || "",
      fssai_number: "",
      opening_balance: customer.opening_balance?.toString() || "",
      discount_percent: customer.discount_percent?.toString() || "",
      transport_details: (customer as any).transport_details || "",
      transporter_id: "",
      portal_enabled: (customer as any).portal_enabled || false,
      points_balance: String(Math.round(Number(customer.points_balance ?? 0))),
      birthday: "",
      anniversary: "",
    });
    editingSpecialDaysRef.current = { birthday: "", anniversary: "" };
    editingFssaiRef.current = "";
    editingTransporterRef.current = "";
    editingSalesmanRef.current = "";
    setSalesmanId("");
    editingPrintDetailsRef.current = EMPTY_PRINT_DETAILS;
    setPrintDetails(EMPTY_PRINT_DETAILS);
    editingAddressGroupRef.current = EMPTY_ADDRESS_GROUP;
    setAddressGroup(EMPTY_ADDRESS_GROUP);
    setShippingAddresses([]);
    editingShippingAddressesRef.current = [];
    setIsDialogOpen(true);
    // Loaded separately: the list query must keep working before the birthday SQL is run.
    if (currentOrganization?.id) {
      void supabase
        .from("customers")
        .select("birthday, anniversary")
        .eq("id", customer.id)
        .eq("organization_id", currentOrganization.id)
        .maybeSingle()
        .then(({ data }) => {
          if (!data) return;
          const loaded = {
            birthday: toDateInputValue(data.birthday),
            anniversary: toDateInputValue(data.anniversary),
          };
          editingSpecialDaysRef.current = loaded;
          setFormData((prev) => ({ ...prev, ...loaded }));
        });
      // FSSAI loaded on its own too, so nothing breaks before the FSSAI SQL is run.
      void supabase
        .from("customers")
        .select("fssai_number" as any)
        .eq("id", customer.id)
        .eq("organization_id", currentOrganization.id)
        .maybeSingle()
        .then(({ data, error }) => {
          if (error || !data) return;
          const fssai = normalizeFssaiNumber((data as unknown as { fssai_number?: string | null }).fssai_number);
          editingFssaiRef.current = fssai;
          if (fssai) setFormData((prev) => ({ ...prev, fssai_number: fssai }));
        });
      // Print-on-bill name and address loaded on their own too (works before that SQL is run).
      void supabase
        .from("customers")
        .select(CUSTOMER_PRINT_COLUMNS as any)
        .eq("id", customer.id)
        .eq("organization_id", currentOrganization.id)
        .maybeSingle()
        .then(({ data, error }) => {
          if (error || !data) return;
          const loaded = readCustomerPrintDetails(data);
          editingPrintDetailsRef.current = loaded;
          setPrintDetails(loaded);
        });
      // State / pin / country / group loaded on their own too (works before SQL 245 is run).
      void supabase
        .from("customers")
        .select(CUSTOMER_ADDRESS_GROUP_COLUMNS as any)
        .eq("id", customer.id)
        .eq("organization_id", currentOrganization.id)
        .maybeSingle()
        .then(({ data, error }) => {
          if (error || !data) return;
          const loaded = readCustomerAddressGroup(data);
          editingAddressGroupRef.current = loaded;
          setAddressGroup(loaded);
        });
      if (ownCustomersRule) {
        void supabase
          .from("customers")
          .select("salesman_employee_id" as "id")
          .eq("id", customer.id)
          .eq("organization_id", currentOrganization.id)
          .maybeSingle()
          .then(({ data, error }) => {
            if (error || !data) return;
            const sid = String((data as unknown as { salesman_employee_id?: string | null }).salesman_employee_id || "");
            editingSalesmanRef.current = sid;
            setSalesmanId(sid);
          });
      }
      // Transporter loaded on its own too, so editing works before the transport SQL is run.
      void supabase
        .from("customers")
        .select("transporter_id" as any)
        .eq("id", customer.id)
        .eq("organization_id", currentOrganization.id)
        .maybeSingle()
        .then(({ data, error }) => {
          if (error || !data) return;
          const tid = String((data as unknown as { transporter_id?: string | null }).transporter_id || "");
          editingTransporterRef.current = tid;
          if (tid) setFormData((prev) => ({ ...prev, transporter_id: tid }));
        });
      void fetchCustomerShippingAddresses(currentOrganization.id, customer.id)
        .then((rows) => {
          editingShippingAddressesRef.current = rows;
          setShippingAddresses(rows);
        })
        .catch(() => undefined);
      if (creditControl.fieldsVisible) {
        void fetchCustomerCreditTerms(currentOrganization.id, customer.id)
          .then((t) => setCreditTermsForm(creditTermsToForm(t)))
          .catch(() => undefined);
      }
    }
  };

  const handleDelete = (id: string) => {
    if (confirm("Are you sure you want to delete this customer?")) {
      deleteCustomer.mutate(id);
    }
  };

  const totalPages = Math.max(1, Math.ceil(filteredCount / ITEMS_PER_PAGE));
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;

  const handleSegmentFilter = (filter: SegmentFilter) => {
    setSegmentFilter(filter);
    setCurrentPage(1);
    setSelectedCustomers(new Set());
  };

  const handleSelectCustomer = (customerId: string, checked: boolean) => {
    const newSelected = new Set(selectedCustomers);
    if (checked) { newSelected.add(customerId); } else { newSelected.delete(customerId); }
    setSelectedCustomers(newSelected);
  };

  const handleBulkDelete = () => {
    if (selectedCustomers.size === 0) return;
    if (confirm(`Are you sure you want to delete ${selectedCustomers.size} customer(s)?`)) {
      bulkDeleteCustomers.mutate(Array.from(selectedCustomers));
    }
  };

  const isSomeSelected = selectedCustomers.size > 0;

  // Same gate as the Bulk WhatsApp menu: org switch on, and the user right (org admins always).
  const canBulkWhatsApp =
    isBulkWhatsAppEnabled((orgSettings as { sale_settings?: unknown } | null)?.sale_settings) &&
    (organizationRole === "admin" || isAdminPermissions || hasMenuAccess("bulk_whatsapp"));
  const [preparingBulkWhatsApp, setPreparingBulkWhatsApp] = useState(false);

  /** Hands the ticked customers (with a valid mobile) to the Bulk WhatsApp page's number list. */
  const handleBulkWhatsApp = async () => {
    const orgId = currentOrganization?.id;
    if (!orgId || selectedCustomers.size === 0) return;
    setPreparingBulkWhatsApp(true);
    try {
      // Selection can span pages, so read the numbers by id rather than from the visible rows.
      const ids = Array.from(selectedCustomers);
      const contacts: BulkContact[] = [];
      const seen = new Set<string>();
      let skipped = 0;
      for (let i = 0; i < ids.length; i += 200) {
        const { data, error } = await supabase
          .from("customers")
          .select("id, customer_name, phone")
          .eq("organization_id", orgId)
          .in("id", ids.slice(i, i + 200));
        if (error) throw error;
        for (const c of data ?? []) {
          const phone = normalizeBulkPhone(c.phone);
          if (!phone) {
            skipped += 1;
            continue;
          }
          if (seen.has(phone)) continue;
          seen.add(phone);
          contacts.push({ phone, name: c.customer_name?.trim() || null });
        }
      }
      if (!contacts.length) {
        toast({ title: "No mobile numbers", description: "None of the selected customers has a mobile number.", variant: "destructive" });
        return;
      }
      if (skipped) {
        toast({ title: `${skipped} customer(s) skipped`, description: "They have no valid mobile number." });
      }
      navigate("/bulk-whatsapp", { state: { bulkWhatsAppContacts: contacts } });
    } catch (e) {
      toast({ title: "Could not open Bulk WhatsApp", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally {
      setPreparingBulkWhatsApp(false);
    }
  };

  // Prefer fast counts RPC for chips; fall back to index counts when RPC is slow/unavailable.
  const segmentCounts = segmentCountsRpc ??
    segmentIndex?.counts ?? {
      total: totalCount,
      vip: 0,
      regular: 0,
      risk: 0,
      lost: 0,
    };
  const chipsPending = segmentCountsLoading && !segmentCountsRpc && !segmentIndex;

  const segmentCards: {
    key: SegmentFilter;
    label: string;
    count: number;
    gradient: string;
    icon: React.ReactNode;
    tone: DashboardStatTone;
    Icon: ComponentType<{ className?: string }>;
  }[] = [
    {
      key: "all",
      label: "Total Customers",
      count: segmentCounts.total || totalCount,
      gradient: "from-blue-500 to-blue-600",
      tone: "blue",
      Icon: Users,
      icon: <Users className="h-4 w-4 text-white" />,
    },
    {
      key: "regular",
      label: "Regular",
      count: segmentCounts.regular,
      gradient: "from-emerald-500 to-emerald-600",
      tone: "emerald",
      Icon: Users,
      icon: <Users className="h-4 w-4 text-white" />,
    },
    {
      key: "vip",
      label: "VIP",
      count: segmentCounts.vip,
      gradient: "from-amber-500 to-amber-600",
      tone: "amber",
      Icon: Crown,
      icon: <Crown className="h-4 w-4 text-white" />,
    },
    {
      key: "risk",
      label: "At Risk",
      count: segmentCounts.risk,
      gradient: "from-orange-500 to-orange-600",
      tone: "orange",
      Icon: AlertTriangle,
      icon: <AlertTriangle className="h-4 w-4 text-white" />,
    },
    {
      key: "lost",
      label: "Lost",
      count: segmentCounts.lost,
      gradient: "from-slate-500 to-slate-600",
      tone: "slate",
      Icon: UserX,
      icon: <UserX className="h-4 w-4 text-white" />,
    },
  ];

  const handleExcelImport = async (
    mappedData: Record<string, any>[],
    onProgress?: (progress: ImportProgress) => void
  ) => {
    if (!currentOrganization?.id) {
      toast({ title: "No organization selected", variant: "destructive" });
      return;
    }
    // 100 rows per insert keeps each statement well inside the statement timeout.
    const BATCH_SIZE = 100;
    let successCount = 0;
    let errorCount = 0;

    const prepared = prepareCustomerImportRows(mappedData);

    // Page through every existing customer: a single select stops at 1,000 rows,
    // which let duplicates through for shops with bigger customer lists.
    const existingCustomers: { customer_name: string | null; phone: string | null }[] = [];
    const PAGE = 1000;
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from("customers")
        .select("customer_name, phone")
        .eq("organization_id", currentOrganization.id)
        .is("deleted_at", null)
        .order("id")
        .range(from, from + PAGE - 1);
      if (error) {
        toast({ title: "Could not check existing customers", description: error.message, variant: "destructive" });
        return;
      }
      existingCustomers.push(...(data || []));
      if (!data || data.length < PAGE) break;
    }

    const { fresh, duplicates: skippedCount } = splitNewCustomers(prepared.rows, existingCustomers);
    const toInsertRow = (row: (typeof fresh)[number]) => ({ ...row, organization_id: currentOrganization.id });

    for (let i = 0; i < fresh.length; i += BATCH_SIZE) {
      const batch = fresh.slice(i, i + BATCH_SIZE).map(toInsertRow);
      const { error } = await supabase.from("customers").insert(batch);
      if (!error) {
        successCount += batch.length;
      } else {
        // One bad row fails the whole batch; retry row by row so the rest still import.
        for (const row of batch) {
          const { error: rowError } = await supabase.from("customers").insert(row);
          if (rowError) errorCount++;
          else successCount++;
        }
      }

      if (onProgress) {
        onProgress({ current: Math.min(i + BATCH_SIZE, fresh.length), total: fresh.length, successCount, errorCount, skippedCount, isImporting: true });
      }
    }

    queryClient.invalidateQueries({ queryKey: ["customers"] });
    queryClient.invalidateQueries({ queryKey: ["customer-locations"] });
    queryClient.invalidateQueries({ queryKey: ["customer-segments"] });
    queryClient.invalidateQueries({ queryKey: ["customers-count"] });
    queryClient.invalidateQueries({ queryKey: ["customer-segment-counts"] });
    let description = `${successCount} customers imported`;
    if (skippedCount > 0) description += `, ${skippedCount} already existed (skipped)`;
    if (prepared.blankRows > 0) description += `, ${prepared.blankRows} rows with no name or mobile skipped`;
    if (prepared.invalidPhones > 0) description += `, ${prepared.invalidPhones} mobiles were not 10 digits (saved without mobile)`;
    if (errorCount > 0) description += `, ${errorCount} failed`;
    toast({ title: "Import completed", description });
    setShowExcelImport(false);
  };

  const fetchAllCustomersForExport = useCallback(async (): Promise<Customer[]> => {
    if (!currentOrganization?.id) return [];

    const orgId = currentOrganization.id;
    const term = debouncedSearch.trim();
    const nameSearchOr = term
      ? `customer_name.ilike.${pgFilterValue(`%${term}%`)},phone.ilike.${pgFilterValue(`%${term}%`)},email.ilike.${pgFilterValue(`%${term}%`)},address.ilike.${pgFilterValue(`%${term}%`)}`
      : null;
    const locationOr = customerLocationOrFilter(locationFilter);

    const applySearchAndLocation = <T extends { or: (filters: string) => T }>(query: T): T => {
      let next = query;
      if (nameSearchOr) next = next.or(nameSearchOr);
      if (locationOr) next = next.or(locationOr);
      return next;
    };

    const fetchByIds = async (ids: string[]) => {
      if (ids.length === 0) return [] as Customer[];
      const rows: Customer[] = [];
      const BATCH = 200; // UUIDs in the URL: 500 (~20 KB) is over the gateway limit
      for (let i = 0; i < ids.length; i += BATCH) {
        const chunk = ids.slice(i, i + BATCH);
        const { data, error } = await supabase
          .from("customers")
          .select(CUSTOMER_LIST_COLUMNS)
          .eq("organization_id", orgId)
          .is("deleted_at", null)
          .in("id", chunk);
        if (error) throw error;
        rows.push(...((data || []) as Customer[]));
      }
      const orderMap = new Map(ids.map((id, index) => [id, index]));
      return rows.sort((a, b) => (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0));
    };

    if (segmentFilter !== "all" && segmentIndex) {
      let segmentIds = Object.entries(segmentIndex.segments)
        .filter(([, seg]) => seg === segmentFilter)
        .map(([id]) => id)
        .sort((a, b) => {
          const sa = segmentIndex.stats[a]?.lastSaleDate ?? "";
          const sb = segmentIndex.stats[b]?.lastSaleDate ?? "";
          if (sa !== sb) return sb.localeCompare(sa);
          return (segmentIndex.stats[b]?.revenue ?? 0) - (segmentIndex.stats[a]?.revenue ?? 0);
        });

      if (term || locationOr) {
        const SEGMENT_IN_BATCH = 200;
        const matchSet = new Set<string>();
        for (let i = 0; i < segmentIds.length; i += SEGMENT_IN_BATCH) {
          const chunk = segmentIds.slice(i, i + SEGMENT_IN_BATCH);
          const { data: searchRows, error: searchErr } = await applySearchAndLocation(
            supabase
              .from("customers")
              .select("id")
              .eq("organization_id", orgId)
              .is("deleted_at", null)
              .in("id", chunk),
          );
          if (searchErr) throw searchErr;
          for (const row of searchRows || []) {
            if (row.id) matchSet.add(row.id);
          }
        }
        segmentIds = segmentIds.filter((id) => matchSet.has(id));
      }

      return fetchByIds(segmentIds);
    }

    const allCustomers: Customer[] = [];
    const BATCH = 1000;
    let from = 0;

    while (true) {
      let query = applySearchAndLocation(
        supabase
          .from("customers")
          .select(CUSTOMER_LIST_COLUMNS)
          .eq("organization_id", orgId)
          .is("deleted_at", null),
      );

      const { data, error } = await query
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, from + BATCH - 1);

      if (error) throw error;
      const batch = (data || []) as Customer[];
      allCustomers.push(...batch);
      if (batch.length < BATCH) break;
      from += BATCH;
    }

    return allCustomers;
  }, [currentOrganization?.id, debouncedSearch, segmentFilter, locationFilter, segmentIndex]);

  const fetchAdvanceBalancesForExport = useCallback(
    async (customerIds: string[]): Promise<Record<string, number>> => {
      if (!currentOrganization?.id || customerIds.length === 0) return {};

      const balanceMap: Record<string, number> = {};
      const BATCH = 200; // UUIDs in the URL: 500 (~20 KB) is over the gateway limit

      for (let i = 0; i < customerIds.length; i += BATCH) {
        const chunk = customerIds.slice(i, i + BATCH);
        const { data, error } = await supabase
          .from("customer_advances")
          .select("customer_id, amount, used_amount")
          .eq("organization_id", currentOrganization.id)
          .in("status", ["active", "partially_used"])
          .in("customer_id", chunk);

        if (error) throw error;

        data?.forEach((adv) => {
          const available = (adv.amount || 0) - (adv.used_amount || 0);
          if (available > 0) {
            balanceMap[adv.customer_id] = (balanceMap[adv.customer_id] || 0) + available;
          }
        });
      }

      return balanceMap;
    },
    [currentOrganization?.id],
  );

  const handleExportExcel = useCallback(async () => {
    if (!currentOrganization?.id) return;

    setIsExporting(true);
    try {
      const rows = await fetchAllCustomersForExport();
      if (rows.length === 0) {
        toast({
          title: "No data to export",
          description: "Adjust search or segment filter to include customers.",
          variant: "destructive",
        });
        return;
      }

      const advanceMap = await fetchAdvanceBalancesForExport(rows.map((r) => r.id));

      const filterLabel = [
        segmentFilter === "all" ? "All customers" : CUSTOMER_SEGMENT_LABELS[segmentFilter],
        locationFilter.trim() ? `Location: ${locationFilter.trim()}` : null,
      ]
        .filter(Boolean)
        .join(" · ");
      const searchLabel = debouncedSearch.trim()
        ? `Search: ${debouncedSearch.trim()}`
        : "Search: (none)";

      const exportPoints = isCustomerMasterPointsColumnVisible(enablePointsSystem);
      const headers = [
        "Sr No",
        "Customer Name",
        "Mobile",
        "Email",
        "GST Number",
        "Address",
        "Opening Balance",
        "Advance Balance",
        "Discount %",
        "Segment",
        "Lifetime Sales",
        ...(exportPoints ? ["Points"] : []),
        "Orders",
        "Last Sale Date",
        "Created Date",
        "Transport",
        "Portal Enabled",
      ];

      const dataRows = rows.map((customer, index) => {
        const seg = segmentIndex?.segments[customer.id] ?? "regular";
        const stats = segmentIndex?.stats[customer.id];
        return [
          index + 1,
          customer.customer_name?.toUpperCase() || "",
          customer.phone || "",
          customer.email || "",
          customer.gst_number || "",
          customer.address || "",
          Number(customer.opening_balance || 0),
          Math.round(advanceMap[customer.id] || 0),
          Number(customer.discount_percent || 0),
          CUSTOMER_SEGMENT_LABELS[seg],
          Math.round(stats?.revenue || 0),
          ...(exportPoints ? [Number(customer.points_balance || 0)] : []),
          stats?.orders || 0,
          stats?.lastSaleDate || "",
          customer.created_at ? format(new Date(customer.created_at), "yyyy-MM-dd") : "",
          (customer as { transport_details?: string | null }).transport_details || "",
          (customer as { portal_enabled?: boolean | null }).portal_enabled ? "Yes" : "No",
        ];
      });

      const sheetRows: (string | number)[][] = [
        ["Customer Master Export"],
        [currentOrganization.name || ""],
        [`Exported: ${format(new Date(), "dd-MM-yyyy HH:mm")}`],
        [`Filter: ${filterLabel} · ${searchLabel}`],
        [`Total records: ${rows.length.toLocaleString("en-IN")}`],
        [],
        headers,
        ...dataRows,
      ];

      const XLSX = await loadXlsx();
      const ws = XLSX.utils.aoa_to_sheet(sheetRows);
      ws["!cols"] = [
        { wch: 7 },
        { wch: 28 },
        { wch: 14 },
        { wch: 26 },
        { wch: 18 },
        { wch: 36 },
        { wch: 16 },
        { wch: 16 },
        { wch: 11 },
        { wch: 12 },
        { wch: 16 },
        { wch: 8 },
        { wch: 14 },
        { wch: 14 },
        { wch: 18 },
        { wch: 12 },
      ];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Customers");
      XLSX.writeFile(
        wb,
        `Customer_Master_${format(new Date(), "yyyy-MM-dd")}.xlsx`,
      );

      toast({
        title: "Exported",
        description: `${rows.length.toLocaleString("en-IN")} customers exported to Excel`,
      });
    } catch (error: unknown) {
      toast({
        title: "Export failed",
        description: error instanceof Error ? error.message : "Could not export customers",
        variant: "destructive",
      });
    } finally {
      setIsExporting(false);
    }
  }, [
    currentOrganization?.id,
    currentOrganization?.name,
    debouncedSearch,
    segmentFilter,
    locationFilter,
    segmentIndex,
    fetchAllCustomersForExport,
    fetchAdvanceBalancesForExport,
    enablePointsSystem,
    toast,
  ]);

  // ERPTable columns for Customer Master
  const tableColumns = useMemo<ColumnDef<Customer, any>[]>(() => [
    {
      id: "select",
      header: () => (
        <Checkbox
          checked={customers.length > 0 && customers.every(c => selectedCustomers.has(c.id))}
          onCheckedChange={(checked) => {
            if (checked) { setSelectedCustomers(new Set(customers.map(c => c.id))); }
            else { setSelectedCustomers(new Set()); }
          }}
          aria-label="Select all"
        />
      ),
      cell: ({ row }) => (
        <Checkbox
          checked={selectedCustomers.has(row.original.id)}
          onCheckedChange={(checked) => handleSelectCustomer(row.original.id, !!checked)}
          aria-label={`Select ${row.original.customer_name}`}
        />
      ),
      size: 48,
      enableResizing: false,
    },
    {
      id: "srNo",
      header: "Sr No",
      cell: ({ row }) => (
        <span className="tabular-nums text-muted-foreground text-sm">
          {startIndex + row.index + 1}
        </span>
      ),
      size: 64,
    },
    {
      id: "customer_name",
      accessorKey: "customer_name",
      header: "Customer Name",
      size: 200,
      cell: ({ row }) => (
        <span
          className="font-semibold text-primary cursor-pointer hover:underline"
          onClick={(e) => {
            e.stopPropagation();
            openCustomerAccount(row.original.id, row.original.customer_name);
          }}
        >
          {row.original.customer_name?.toUpperCase()}
        </span>
      ),
    },
    {
      id: "phone",
      accessorKey: "phone",
      header: "Mobile",
      size: 130,
      cell: ({ getValue }) => (
        <span className="tabular-nums text-sm">{getValue() || "-"}</span>
      ),
    },
    {
      id: "address",
      accessorKey: "address",
      header: "Location",
      size: 180,
      cell: ({ getValue }) => (
        <span className="text-sm text-muted-foreground line-clamp-2">{getValue() || "-"}</span>
      ),
    },
    {
      id: "email",
      accessorKey: "email",
      header: "Email",
      size: 180,
      cell: ({ getValue }) => <span className="text-muted-foreground">{getValue() || "-"}</span>,
    },
    {
      id: "gst_number",
      accessorKey: "gst_number",
      header: "GST",
      size: 160,
      cell: ({ getValue }) => <span className="tabular-nums">{getValue() || "-"}</span>,
    },
    {
      id: "opening_balance",
      accessorKey: "opening_balance",
      header: "Opening Bal.",
      size: 130,
      cell: ({ getValue }) => {
        const val = getValue() as number | null;
        return <span className="text-right font-medium tabular-nums block">{val ? `₹${val.toLocaleString('en-IN')}` : "-"}</span>;
      },
    },
    {
      id: "advance",
      accessorFn: (row) => advanceBalances[row.id] || 0,
      header: "Advance",
      size: 120,
      cell: ({ row }) => {
        const adv = advanceBalances[row.original.id];
        return <span className="text-right font-medium tabular-nums block">{adv ? <span className="text-purple-600">₹{Math.round(adv).toLocaleString('en-IN')}</span> : "-"}</span>;
      },
    },
    {
      id: "discount_percent",
      accessorKey: "discount_percent",
      header: "Discount %",
      size: 100,
      cell: ({ getValue }) => {
        const val = getValue() as number | null;
        return <span className="text-right font-medium tabular-nums block">{val ? `${val}%` : "-"}</span>;
      },
    },
    {
      id: "segment",
      header: "Segment",
      size: 100,
      cell: ({ row }) => {
        if (segmentsLoading && !segmentIndex) {
          return <span className="text-muted-foreground text-sm">…</span>;
        }
        const seg = segmentIndex?.segments[row.original.id] ?? "regular";
        return (
          <span
            className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${segmentBadgeClass(seg)}`}
          >
            {CUSTOMER_SEGMENT_LABELS[seg]}
          </span>
        );
      },
    },
    {
      id: "lifetime_sales",
      meta: { isBlank: (r: Customer) => !!segmentIndex && !segmentIndex.stats[r.id] },
      header: "Lifetime Sales",
      size: 130,
      cell: ({ row }) => {
        if (segmentsLoading && !segmentIndex) {
          return <span className="text-right text-muted-foreground text-sm">…</span>;
        }
        if (segmentsError) return <span className="text-right text-destructive text-sm">—</span>;
        const st = segmentIndex?.stats[row.original.id];
        return (
          <span className="text-right font-medium tabular-nums block text-sm">
            {st ? fmtInr(st.revenue) : "-"}
          </span>
        );
      },
    },
    {
      id: "points_balance",
      accessorKey: "points_balance",
      header: "POINTS",
      size: 90,
      sortingFn: "basic",
      cell: ({ getValue }) => (
        <span className="text-right font-medium tabular-nums block text-sm">
          {Number(getValue() ?? 0)}
        </span>
      ),
    },
    {
      id: "orders",
      meta: { isBlank: (r: Customer) => !!segmentIndex && !segmentIndex.stats[r.id] },
      header: "Orders",
      size: 80,
      cell: ({ row }) => {
        if (segmentsLoading && !segmentIndex) {
          return <span className="text-right text-muted-foreground text-sm">…</span>;
        }
        if (segmentsError) return <span className="text-right text-destructive text-sm">—</span>;
        const st = segmentIndex?.stats[row.original.id];
        return (
          <span className="text-right tabular-nums block text-sm">
            {st ? st.orders : "-"}
          </span>
        );
      },
    },
    {
      id: "last_sale",
      meta: { isBlank: (r: Customer) => !!segmentIndex && !segmentIndex.stats[r.id] },
      header: "Last Sale",
      size: 110,
      cell: ({ row }) => {
        if (segmentsLoading && !segmentIndex) {
          return <span className="text-muted-foreground text-sm">…</span>;
        }
        if (segmentsError) return <span className="text-destructive text-sm">—</span>;
        const sd = segmentIndex?.stats[row.original.id]?.lastSaleDate;
        return <span className="tabular-nums text-muted-foreground text-sm">{sd || "-"}</span>;
      },
    },
    {
      id: "actions",
      header: "Actions",
      size: 160,
      cell: ({ row }) => {
        const customer = row.original;
        return (
          <div className="flex items-center justify-end gap-0.5">
            <button className="h-8 w-8 rounded-md hover:bg-muted flex items-center justify-center transition" onClick={() => navigate("/accounts?tab=customer-ledger&customer=" + customer.id)} title="Account Ledger">
              <BookOpen className="h-4 w-4 text-primary" />
            </button>
            <button className="h-8 w-8 rounded-md hover:bg-muted flex items-center justify-center transition" onClick={() => navigate(`/customer-ledger-report?customer=${customer.id}`)} title="Customer Ledger Report">
              <FileText className="h-4 w-4 text-primary" />
            </button>
            <button className="h-8 w-8 rounded-md hover:bg-muted flex items-center justify-center transition" onClick={() => { setSelectedCustomerForBrandDiscount({ id: customer.id, name: customer.customer_name }); setShowBrandDiscountDialog(true); }} title="Brand-wise Discount">
              <Tag className="h-4 w-4 text-muted-foreground" />
            </button>
            <button className="h-8 w-8 rounded-md hover:bg-muted flex items-center justify-center transition" onClick={() => handleEdit(customer)} title="Edit">
              <Pencil className="h-4 w-4 text-muted-foreground" />
            </button>
            <button className="h-8 w-8 rounded-md hover:bg-destructive/10 flex items-center justify-center transition" onClick={() => handleDelete(customer.id)} title="Delete">
              <Trash2 className="h-4 w-4 text-destructive/70" />
            </button>
          </div>
        );
      },
    },
  ], [
    customers,
    selectedCustomers,
    advanceBalances,
    startIndex,
    navigate,
    segmentIndex,
    segmentsLoading,
    segmentsError,
  ]);

  const isMobile = useIsMobile();

  if (isMobile) {
    return (
      <div className="flex flex-col min-h-screen bg-muted/30 pb-24">
        <MobilePageHeader
          title="Customers"
          subtitle={`${totalCount.toLocaleString()} records`}
          backTo="/"
          rightContent={
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowSpecialDays(true)}
                aria-label="Birthdays and anniversaries"
                className="w-9 h-9 bg-pink-100 rounded-xl flex items-center justify-center shadow-sm active:scale-90 touch-manipulation"
              >
                <Cake className="h-5 w-5 text-pink-600" />
              </button>
              <button
                onClick={() => { resetForm(); setIsDialogOpen(true); }}
                className="w-9 h-9 bg-primary rounded-xl flex items-center justify-center shadow-sm active:scale-90 touch-manipulation"
              >
                <Plus className="h-5 w-5 text-primary-foreground" />
              </button>
            </div>
          }
        />

        {/* Search */}
        <div className="px-4 py-3 space-y-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search name, phone, email…"
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="pl-9 h-10 bg-background border-border/60 rounded-xl text-sm"
            />
          </div>
          <CustomerLocationFilter
            value={locationFilter}
            options={locationOptions}
            onChange={handleLocationFilter}
            onOpenChange={openLocationList}
            loading={locationOptionsLoading && locationOptions.length === 0}
            className="h-10 w-full rounded-xl"
          />
          <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
            {segmentCards.map((card) => (
              <button
                key={card.key}
                type="button"
                onClick={() => handleSegmentFilter(card.key)}
                className={cn(
                  "shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors",
                  segmentFilter === card.key
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background text-muted-foreground border-border",
                )}
              >
                {card.label} ({chipsPending ? "…" : card.count})
              </button>
            ))}
          </div>
        </div>

        {/* Customer list */}
        <div className="flex-1 overflow-y-auto px-4 space-y-2">
          {isLoading ? (
            Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-20 w-full rounded-2xl" />
            ))
          ) : customers.length === 0 ? (
            <div className="text-center py-16">
              <Search className="h-10 w-10 text-muted-foreground/40 mx-auto mb-3" />
              <p className="text-sm text-muted-foreground">No customers found</p>
              <button
                onClick={() => { resetForm(); setIsDialogOpen(true); }}
                className="mt-3 px-5 py-2 bg-primary text-primary-foreground rounded-xl text-sm font-semibold"
              >
                Add Customer
              </button>
            </div>
          ) : (
            customers.map((c) => (
              <div
                key={c.id}
                className="bg-background rounded-2xl p-3.5 border border-border/40 shadow-sm"
              >
                <div className="flex items-start justify-between">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-sm text-foreground truncate">{c.customer_name?.toUpperCase()}</p>
                    {segmentIndex && (
                      <span
                        className={cn(
                          "inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-semibold border",
                          segmentBadgeClass(segmentIndex.segments[c.id] ?? "regular"),
                        )}
                      >
                        {CUSTOMER_SEGMENT_LABELS[segmentIndex.segments[c.id] ?? "regular"]}
                        {segmentIndex.stats[c.id]?.revenue
                          ? ` · ${fmtInr(segmentIndex.stats[c.id].revenue)}`
                          : ""}
                      </span>
                    )}
                    {c.phone && (
                      <a href={`tel:${c.phone}`} className="text-xs text-primary font-medium" onClick={(e) => e.stopPropagation()}>
                        {c.phone}
                      </a>
                    )}
                    {c.address && <p className="text-[11px] text-muted-foreground truncate mt-0.5">{c.address}</p>}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 ml-2">
                    {(c.opening_balance || 0) !== 0 && (
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                        (c.opening_balance || 0) > 0 ? "bg-amber-50 text-amber-700 border-amber-200" : "bg-emerald-50 text-emerald-700 border-emerald-200"
                      }`}>
                        ₹{Math.abs(c.opening_balance || 0).toLocaleString("en-IN")}
                      </span>
                    )}
                    {advanceBalances[c.id] > 0 && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-purple-50 text-purple-700 border-purple-200">
                        Adv ₹{Math.round(advanceBalances[c.id]).toLocaleString("en-IN")}
                      </span>
                    )}
                    <button
                      onClick={() => handleEdit(c)}
                      className="w-8 h-8 bg-muted rounded-lg flex items-center justify-center active:scale-90 touch-manipulation"
                    >
                      <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                    </button>
                    <button
                      onClick={() => {
                        openCustomerAccount(c.id, c.customer_name);
                      }}
                      className="w-8 h-8 bg-primary/10 rounded-lg flex items-center justify-center active:scale-90 touch-manipulation"
                    >
                      <Eye className="h-3.5 w-3.5 text-primary" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-border bg-background">
            <button onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1}
              className="px-4 py-2 rounded-xl bg-muted text-sm font-medium disabled:opacity-40">← Prev</button>
            <span className="text-xs text-muted-foreground">Page {currentPage} of {totalPages}</span>
            <button onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages}
              className="px-4 py-2 rounded-xl bg-muted text-sm font-medium disabled:opacity-40">Next →</button>
          </div>
        )}


        {/* All existing dialogs */}
        <Dialog open={isDialogOpen} onOpenChange={(open) => { setIsDialogOpen(open); if (!open) resetForm(); }}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto p-5 sm:p-8">
            <DialogHeader>
              <DialogTitle>{editingCustomer ? "Edit Customer" : "Add New Customer"}</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSubmit} onKeyDown={handleEnterToNextField} className="space-y-4">
              <div><Label htmlFor="m-name">Customer Name</Label><Input id="m-name" value={formData.customer_name} onChange={(e) => setFormData({ ...formData, customer_name: e.target.value })} autoFocus placeholder="Enter customer name" /></div>
              <div><Label htmlFor="m-phone">Mobile Number</Label><Input id="m-phone" value={formData.phone} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} placeholder="Mobile (optional) · foreign: +country code" /></div>
              <div><Label htmlFor="m-address">Address</Label><Textarea id="m-address" value={formData.address} onChange={(e) => setFormData({ ...formData, address: e.target.value })} placeholder="Building, street, area, city" /></div>
              <CustomerAddressGroupFields value={addressGroup} onChange={setAddressGroup} orgId={currentOrganization?.id} idPrefix="m-cag" />
              <CustomerPrintDetailsFields
                key={editingCustomer?.id ?? "new"}
                idPrefix="m-print"
                value={printDetails}
                onChange={setPrintDetails}
                customerName={formData.customer_name}
                customerAddress={formData.address}
              />
              <CustomerShippingAddressesEditor value={shippingAddresses} onChange={setShippingAddresses} />
              <div><Label htmlFor="m-gst">GST Number</Label><Input id="m-gst" value={formData.gst_number} onChange={(e) => changeGstNumber(e.target.value)} /></div>
              <div>
                <Label htmlFor="m-transporter">Transporter</Label>
                <TransporterSelect
                  id="m-transporter"
                  className="h-10"
                  orgId={currentOrganization?.id}
                  value={formData.transporter_id}
                  onChange={pickTransporter}
                />
              </div>
              {ownCustomersRule && (
                <div>
                  <Label htmlFor="m-salesman">Salesman (Field Sales)</Label>
                  <CustomerSalesmanSelect id="m-salesman" className="h-10" orgId={currentOrganization?.id} value={salesmanId} onChange={setSalesmanId} />
                </div>
              )}
              <div><Label htmlFor="m-fssai">FSSAI Number</Label><Input id="m-fssai" inputMode="numeric" value={formData.fssai_number} onChange={(e) => setFormData({ ...formData, fssai_number: e.target.value })} placeholder="Food shops only (optional)" /></div>
              {creditControl.fieldsVisible && (
                <CustomerCreditTermsFields value={creditTermsForm} onChange={setCreditTermsForm} idPrefix="m-ct" showContactPan={creditControl.industrial} />
              )}
              <div className="grid grid-cols-2 gap-3">
                <div><Label htmlFor="m-birthday">Birthday</Label><Input id="m-birthday" type="date" value={formData.birthday} onChange={(e) => setFormData({ ...formData, birthday: e.target.value })} /></div>
                <div><Label htmlFor="m-anniversary">Anniversary</Label><Input id="m-anniversary" type="date" value={formData.anniversary} onChange={(e) => setFormData({ ...formData, anniversary: e.target.value })} /></div>
              </div>
              <div><Label htmlFor="m-bal">Opening Balance (₹)</Label><Input id="m-bal" type="number" step="0.01" value={formData.opening_balance} onChange={(e) => setFormData({ ...formData, opening_balance: e.target.value })} /></div>
              {enablePointsSystem && (
                <div>
                  <Label htmlFor="m-points">Reward Points</Label>
                  <Input
                    id="m-points"
                    type="number"
                    min={0}
                    step={1}
                    value={formData.points_balance}
                    onChange={(e) => setFormData({ ...formData, points_balance: e.target.value })}
                    placeholder="0"
                    disabled={!allowManualPoints}
                  />
                  <p className="text-[10px] text-muted-foreground mt-0.5">
                    {allowManualPoints
                      ? "Set or correct balance for existing customers"
                      : "Changes only from bills. To edit by hand, turn it on in Settings → Sale."}
                  </p>
                </div>
              )}
              <div className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <Label className="text-sm font-medium">Buyer Portal Access</Label>
                  <p className="text-xs text-muted-foreground">Customer can login and place orders</p>
                </div>
                <Switch checked={formData.portal_enabled} onCheckedChange={(checked) => setFormData({ ...formData, portal_enabled: !!checked })} />
              </div>
              <Button type="submit" className="w-full" disabled={customerSubmitPending}>
                {customerSubmitPending
                  ? editingCustomer
                    ? "Updating…"
                    : "Creating…"
                  : `${editingCustomer ? "Update" : "Create"} Customer`}
              </Button>
            </form>
          </DialogContent>
        </Dialog>

        <ExcelImportDialog open={showExcelImport} onClose={() => setShowExcelImport(false)} targetFields={customerMasterFields} onImport={handleExcelImport} sampleData={customerMasterSampleData} sampleFileName="Customer_Master_Sample.xlsx" title="Import Customers" importType="customer" />
        {currentOrganization?.id && <LegacyInvoiceImportDialog open={showLegacyImport} onOpenChange={setShowLegacyImport} organizationId={currentOrganization.id} />}
        <RelinkLegacyInvoicesDialog open={showRelinkDialog} onOpenChange={setShowRelinkDialog} />
        <UpdateLegacyPhonesDialog open={showUpdatePhonesDialog} onOpenChange={setShowUpdatePhonesDialog} />
        <BrandDiscountDialog open={showBrandDiscountDialog} onOpenChange={setShowBrandDiscountDialog} customer={selectedCustomerForBrandDiscount} />
        <CustomerBalanceImportDialog open={showBalanceImport} onOpenChange={setShowBalanceImport} />
        {currentOrganization?.id && (
          <CustomerSpecialDaysDialog organizationId={currentOrganization.id} shopName={currentOrganization.name ?? null} open={showSpecialDays} onOpenChange={setShowSpecialDays} />
        )}
      </div>
    );
  }

  return (
    <div
      className="customer-master-workspace customer-master-dashboard erp-master-list flex h-full min-h-0 w-full flex-col overflow-hidden bg-slate-100 pl-[18px] pr-[8px] py-[6px]"
      onContextMenu={handlePageContextMenu}
    >
      <div className="erp-dashboard-readable erp-grid-dashboard flex min-h-0 w-full min-w-0 flex-1 flex-col gap-[6px]">
        <div className="flex shrink-0 flex-wrap items-center gap-[6px] lg:flex-nowrap">
          <h1
            className="shrink-0 pr-2 text-[20px] font-bold leading-7 tracking-tight text-slate-900 whitespace-nowrap"
            title="Segments use lifetime sales: VIP = recent + (5+ orders or ₹50k+), Risk = 91–365 days, Lost = 365+ days."
          >
            Customer Master
          </h1>
          <div className="grid min-w-0 flex-1 grid-cols-2 gap-[6px] sm:grid-cols-3 lg:grid-cols-5">
            {segmentCards.map((card) => (
              <DashboardStatTile
                key={card.key}
                label={card.label}
                value={chipsPending ? "…" : card.count.toLocaleString("en-IN")}
                hint={CUSTOMER_SEGMENT_HINTS[card.key]}
                icon={card.Icon}
                tone={card.tone}
                active={segmentFilter === card.key}
                onClick={() => handleSegmentFilter(card.key)}
              />
            ))}
          </div>
        </div>

        {(segmentsError || segmentCountsError) && !segmentIndex && !segmentCountsRpc && (
          <div className="flex shrink-0 flex-wrap items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-2 text-sm">
            <span className="text-destructive font-medium">
              Could not load lifetime sales / segment data for this organization.
            </span>
            <Button variant="outline" size="sm" className="h-8" onClick={() => refetchAllSegments()}>
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
              Retry
            </Button>
          </div>
        )}

        <Card className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-300 bg-white p-0 shadow-[0_1px_2px_rgba(15,23,42,0.06)]">
          <div className="flex shrink-0 flex-nowrap items-center gap-1.5 overflow-x-auto border-b border-slate-200 bg-white px-3 py-[6px]">
            <span className="shrink-0 whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-0.5 text-[14px] font-semibold tabular-nums text-slate-600">
              {segmentFilter === "all"
                ? `${filteredCount.toLocaleString("en-IN")} of ${totalCount.toLocaleString("en-IN")} records`
                : `${filteredCount.toLocaleString("en-IN")} in ${CUSTOMER_SEGMENT_LABELS[segmentFilter]}`}
              {locationFilter.trim() ? ` · ${locationFilter.trim()}` : ""}
            </span>
            {(segmentFilter !== "all" || locationFilter.trim()) && (
              <button
                type="button"
                className="shrink-0 whitespace-nowrap text-[14px] font-semibold text-blue-700 hover:underline"
                onClick={() => {
                  if (segmentFilter !== "all") handleSegmentFilter("all");
                  if (locationFilter.trim()) handleLocationFilter("");
                }}
              >
                Show all
              </button>
            )}

            <div className="relative w-56 min-w-[160px] shrink xl:w-80">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search name, phone, email, location…"
                title="Search by name, phone, email, location"
                value={searchQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
                className="h-9 border-slate-200 bg-slate-50 pl-9 text-sm uppercase placeholder:normal-case focus:bg-white"
              />
            </div>

            <CustomerLocationFilter
              value={locationFilter}
              options={locationOptions}
              onChange={handleLocationFilter}
              onOpenChange={openLocationList}
              loading={locationOptionsLoading && locationOptions.length === 0}
              className="h-9 w-36 min-w-0 shrink-0"
            />

            <div id="erp-toolbar-portal-customer" className="flex items-center gap-1.5 ml-auto flex-shrink-0" />

            {isSomeSelected && canBulkWhatsApp && (
              <Button
                size="sm"
                className="h-9 shrink-0 bg-emerald-600 px-3 text-sm text-white hover:bg-emerald-700"
                onClick={() => void handleBulkWhatsApp()}
                disabled={preparingBulkWhatsApp}
                title="Send a WhatsApp message to the selected customers"
              >
                {preparingBulkWhatsApp ? (
                  <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                ) : (
                  <MessageCircle className="h-4 w-4 mr-1.5" />
                )}
                Bulk WhatsApp ({selectedCustomers.size})
              </Button>
            )}

            {isSomeSelected && (
              <Button
                variant="destructive"
                size="sm"
                className="h-9 text-sm px-3 shrink-0"
                onClick={handleBulkDelete}
                disabled={bulkDeleteCustomers.isPending}
                title="Delete selected customers"
              >
                <Trash2 className="h-4 w-4 mr-1.5" />
                Delete ({selectedCustomers.size})
              </Button>
            )}

            <div className="flex gap-1.5 items-center shrink-0">
              <Button
                variant="outline"
                className="h-9 text-sm px-2.5 rounded-md xl:px-3"
                onClick={() => setShowSpecialDays(true)}
                title="Birthdays and anniversaries"
              >
                <Cake className="h-4 w-4 text-pink-500 xl:mr-1.5" />
                <span className="hidden xl:inline">Birthdays</span>
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="h-9 text-sm px-2.5 rounded-md xl:px-3" title="Tools">
                    <Settings2 className="h-4 w-4 xl:mr-1.5" />
                    <span className="hidden xl:inline">Tools</span>
                    <ChevronDown className="h-3.5 w-3.5 ml-1.5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56 bg-popover z-50">
                  <DropdownMenuItem onClick={() => void handleExportExcel()} disabled={isExporting}>
                    {isExporting ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Download className="h-4 w-4 mr-2" />
                    )}
                    Export Excel
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setShowLegacyImport(true)}>
                    <History className="h-4 w-4 mr-2" />
                    Import Legacy Invoices
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setShowUpdatePhonesDialog(true)}>
                    <Phone className="h-4 w-4 mr-2" />
                    Update Legacy Phones
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setShowRelinkDialog(true)}>
                    <Link2 className="h-4 w-4 mr-2" />
                    Re-link Legacy
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setShowBalanceImport(true)}>
                    <ArrowUpDown className="h-4 w-4 mr-2" />
                    Import Balances
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setShowExcelImport(true)}>
                    <FileSpreadsheet className="h-4 w-4 mr-2" />
                    Import Customers
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Dialog open={isDialogOpen} onOpenChange={(open) => { setIsDialogOpen(open); if (!open) resetForm(); }}>
                <DialogTrigger asChild>
                  <Button className="h-9 gap-1.5 px-3.5 text-[14px] font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm">
                    <Plus className="h-4 w-4" />
                    Add Customer
                  </Button>
                </DialogTrigger>
                <DialogContent className="w-[96vw] sm:max-w-4xl max-h-[92dvh] overflow-y-auto gap-3 p-5 sm:p-6">
                  <DialogHeader>
                    <DialogTitle>{editingCustomer ? "Edit Customer" : "Add New Customer"}</DialogTitle>
                  </DialogHeader>
                  <form onSubmit={handleSubmit} onKeyDown={handleEnterToNextField} className="space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-[2fr_1fr_1fr_1fr] gap-3">
                      <div className="col-span-2 sm:col-span-1">
                        <Label htmlFor="customer_name" className="text-xs">Customer Name</Label>
                        <Input id="customer_name" value={formData.customer_name} onChange={(e) => setFormData({ ...formData, customer_name: e.target.value })} autoFocus placeholder="Customer / firm name" className="h-9" />
                      </div>
                      <div>
                        <Label htmlFor="phone" className="text-xs">Mobile Number</Label>
                        <Input id="phone" value={formData.phone} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} placeholder="Optional · foreign: +971…" className="h-9" />
                      </div>
                      <div>
                        <Label htmlFor="email" className="text-xs">Email</Label>
                        <Input id="email" type="email" value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} className="h-9" />
                      </div>
                      <div>
                        <Label htmlFor="gst_number" className="text-xs">GST Number</Label>
                        <Input id="gst_number" value={formData.gst_number} onChange={(e) => changeGstNumber(e.target.value)} className="h-9" />
                      </div>
                    </div>
                    <div>
                      <Label htmlFor="address" className="text-xs">Address</Label>
                      <Textarea id="address" value={formData.address} onChange={(e) => setFormData({ ...formData, address: e.target.value })} placeholder="Building, street, area, city" className="min-h-[60px]" />
                    </div>
                    <CustomerAddressGroupFields value={addressGroup} onChange={setAddressGroup} orgId={currentOrganization?.id} idPrefix="cag" compact />
                    <CustomerPrintDetailsFields
                      key={editingCustomer?.id ?? "new"}
                      value={printDetails}
                      onChange={setPrintDetails}
                      customerName={formData.customer_name}
                      customerAddress={formData.address}
                    />
                    <CustomerShippingAddressesEditor value={shippingAddresses} onChange={setShippingAddresses} compact />
                    {creditControl.fieldsVisible && (
                      <CustomerCreditTermsFields value={creditTermsForm} onChange={setCreditTermsForm} compact idPrefix="ct" showContactPan={creditControl.industrial} />
                    )}
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      <div>
                        <Label htmlFor="birthday" className="text-xs">Birthday</Label>
                        <Input id="birthday" type="date" value={formData.birthday} onChange={(e) => setFormData({ ...formData, birthday: e.target.value })} className="h-9" />
                      </div>
                      <div>
                        <Label htmlFor="anniversary" className="text-xs">Anniversary</Label>
                        <Input id="anniversary" type="date" value={formData.anniversary} onChange={(e) => setFormData({ ...formData, anniversary: e.target.value })} className="h-9" />
                      </div>
                      <div>
                        <Label htmlFor="opening_balance" className="text-xs">Opening Balance (₹)</Label>
                        <Input id="opening_balance" type="number" step="0.01" value={formData.opening_balance} onChange={(e) => setFormData({ ...formData, opening_balance: e.target.value })} placeholder="Receivable" className="h-9" />
                        <p className="text-[10px] text-muted-foreground mt-0.5">Positive = Receivable</p>
                      </div>
                      <div>
                        <Label htmlFor="discount_percent" className="text-xs">Discount %</Label>
                        <Input id="discount_percent" type="number" step="0.01" min="0" max="100" value={formData.discount_percent} onChange={(e) => setFormData({ ...formData, discount_percent: e.target.value })} placeholder="Fixed" className="h-9" />
                        <p className="text-[10px] text-muted-foreground mt-0.5">Auto-applied on POS</p>
                      </div>
                      <div>
                        <Label htmlFor="transporter_id" className="text-xs">Transporter</Label>
                        <TransporterSelect
                          id="transporter_id"
                          orgId={currentOrganization?.id}
                          value={formData.transporter_id}
                          onChange={pickTransporter}
                        />
                      </div>
                      {ownCustomersRule && (
                        <div>
                          <Label htmlFor="salesman_employee_id" className="text-xs">Salesman (Field Sales)</Label>
                          <CustomerSalesmanSelect id="salesman_employee_id" orgId={currentOrganization?.id} value={salesmanId} onChange={setSalesmanId} />
                        </div>
                      )}
                      <div>
                        <Label htmlFor="transport_details" className="text-xs">Transport (printed on bill)</Label>
                        <Input id="transport_details" value={formData.transport_details} onChange={(e) => setFormData({ ...formData, transport_details: e.target.value })} placeholder="e.g., VRL" className="h-9" />
                      </div>
                      <div>
                        <Label htmlFor="fssai_number" className="text-xs">FSSAI Number</Label>
                        <Input id="fssai_number" inputMode="numeric" value={formData.fssai_number} onChange={(e) => setFormData({ ...formData, fssai_number: e.target.value })} placeholder="Food shops (optional)" className="h-9" />
                      </div>
                      {enablePointsSystem && (
                        <div>
                          <Label htmlFor="points_balance" className="text-xs">Reward Points</Label>
                          <Input
                            id="points_balance"
                            type="number"
                            min={0}
                            step={1}
                            value={formData.points_balance}
                            onChange={(e) => setFormData({ ...formData, points_balance: e.target.value })}
                            placeholder="0"
                            className="h-9 tabular-nums"
                            disabled={!allowManualPoints}
                          />
                          <p className="text-[10px] text-muted-foreground mt-0.5">
                    {allowManualPoints
                      ? "Manual balance for legacy customers"
                      : "Changes only from bills. To edit by hand, turn it on in Settings → Sale."}
                  </p>
                        </div>
                      )}
                    </div>
                    <div className="flex items-center justify-between rounded-lg border p-2.5">
                      <div>
                        <Label className="text-xs font-medium">Buyer Portal Access</Label>
                        <p className="text-[10px] text-muted-foreground">Customer can login to portal and place orders</p>
                      </div>
                      <Switch checked={formData.portal_enabled} onCheckedChange={(checked) => setFormData({ ...formData, portal_enabled: !!checked })} />
                    </div>
                    <Button type="submit" className="w-full h-9" disabled={customerSubmitPending}>
                      {customerSubmitPending
                        ? editingCustomer
                          ? "Updating…"
                          : "Creating…"
                        : `${editingCustomer ? "Update" : "Create"} Customer`}
                    </Button>
                  </form>
                </DialogContent>
              </Dialog>
            </div>
          </div>

          <div className="customer-master-table-panel min-h-0 flex-1 overflow-y-auto overflow-x-auto tab-scroll-stable">
            {/* Wait for org-settings so points_balance default visibility is correct on first persistence write. */}
            {!settingsLoading && (
            <ERPTable
              key={`customer_master_pts_${enablePointsSystem ? "on" : "off"}`}
              tableId="customer_master"
              columns={tableColumns}
              data={customers}
              stickyFirstColumn={false}
              fitToContainer
              autoFitColumns
              hideBlankColumns
              isLoading={isLoading || (segmentFilter !== "all" && segmentsLoading)}
              emptyMessage={
                locationFilter.trim()
                  ? `No customers found in ${locationFilter.trim()}`
                  : segmentFilter !== "all"
                  ? `No ${CUSTOMER_SEGMENT_LABELS[segmentFilter].toLowerCase()} customers match your search`
                  : "No customers found"
              }
              defaultColumnVisibility={defaultColumnVisibility}
              defaultDensity="compact"
              className="customer-master-table purchase-dashboard-table border-0"
              onRowContextMenu={handleRowContextMenu}
              showToolbar={false}
              showDensityToggle={false}
              renderToolbar={(toolbar) => {
                const el = document.getElementById("erp-toolbar-portal-customer");
                return el ? createPortal(toolbar, el) : toolbar;
              }}
            />
            )}
          </div>

          {totalPages > 1 && (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-3 py-1.5">
              <p className="text-sm text-slate-500 tabular-nums">
                Showing {startIndex + 1}–{Math.min(startIndex + ITEMS_PER_PAGE, filteredCount)} of{" "}
                {filteredCount.toLocaleString("en-IN")} customers
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 text-sm border-slate-200"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                >
                  Previous
                </Button>
                <span className="text-sm text-slate-600 font-medium tabular-nums px-1">
                  Page {currentPage} of {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 text-sm border-slate-200"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>

      <ExcelImportDialog
        open={showExcelImport}
        onClose={() => setShowExcelImport(false)}
        targetFields={customerMasterFields}
        onImport={handleExcelImport}
        sampleData={customerMasterSampleData}
        sampleFileName="Customer_Master_Sample.xlsx"
        title="Import Customers"
        importType="customer"
      />

      {currentOrganization?.id && (
        <LegacyInvoiceImportDialog open={showLegacyImport} onOpenChange={setShowLegacyImport} organizationId={currentOrganization.id} />
      )}

      <RelinkLegacyInvoicesDialog open={showRelinkDialog} onOpenChange={setShowRelinkDialog} />
      <UpdateLegacyPhonesDialog open={showUpdatePhonesDialog} onOpenChange={setShowUpdatePhonesDialog} />
      <BrandDiscountDialog open={showBrandDiscountDialog} onOpenChange={setShowBrandDiscountDialog} customer={selectedCustomerForBrandDiscount} />
      <CustomerBalanceImportDialog open={showBalanceImport} onOpenChange={setShowBalanceImport} />
      {currentOrganization?.id && (
        <CustomerSpecialDaysDialog organizationId={currentOrganization.id} shopName={currentOrganization.name ?? null} open={showSpecialDays} onOpenChange={setShowSpecialDays} />
      )}

      {isDesktop && (
        <>
          <DesktopContextMenu
            isOpen={rowContextMenu.isOpen}
            position={rowContextMenu.position}
            items={rowContextMenu.contextData ? getCustomerContextMenuItems(rowContextMenu.contextData) : []}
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
    </div>
  );
};

export default CustomerMaster;
