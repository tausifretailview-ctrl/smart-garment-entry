import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BellRing,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Globe,
  GripVertical,
  ImagePlus,
  Inbox,
  Layers,
  LayoutGrid,
  Menu as MenuIcon,
  PackagePlus,
  Palette,
  ShoppingBag,
  Loader2,
  MessageCircle,
  Pencil,
  Phone,
  PhoneCall,
  Receipt,
  Search,
  Store,
  FileText,
  Trash2,
  XCircle,
} from "lucide-react";
import { DashboardStatTile, dashboardStatGridClass, type DashboardStatTone } from "@/components/dashboard/DashboardStatTile";
import { toast } from "sonner";
import { DndContext, type DragEndEvent, PointerSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StorePoliciesSettings } from "@/components/website/StorePoliciesSettings";
import {
  INSIGHTS_BODY_CELL,
  INSIGHTS_BODY_CELL_NUM,
  INSIGHTS_BODY_ROW,
  INSIGHTS_TAB_SHELL,
  InsightsPanel,
  InsightsStaticTh,
  InsightsTableHeader,
} from "@/components/business-insights/insightsLayout";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import {
  enquiryKindNote,
  enquiryKindOf,
  isUnpaidWebsiteOrder,
  restockMessage,
  type EnquiryKind,
} from "@/lib/storefrontRequests";
import { storefrontProductUrl } from "@/lib/storefrontPath";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { countNewWebsiteEnquiries, countNewWebsiteOrders } from "@/lib/data/menuAlertCounts";
import { WebsiteOrderBook } from "@/components/website/WebsiteOrderBook";
import { isWebsiteOrder } from "@/lib/websiteOrderBook";
import { badgeText } from "@/lib/data/newSaleOrders";
import { POS_WEBSITE_ENQUIRY_PARAM } from "@/lib/websiteEnquiryBill";
import { compressImageFile } from "@/lib/compressImage";
import { STALE_FREQUENT, STALE_LIVE, STALE_REFERENCE, STALE_SETTINGS } from "@/lib/queryStaleTimes";
import {
  normalizeInstagramUrl,
  publicStorefrontUrl,
  storefrontWhatsAppShareText,
  whatsappShareUrl,
} from "@/lib/storefrontShare";
import { classifyStorefrontStock, formatStorefrontPrice, aggregateWebsiteVariantStock } from "@/lib/storefrontStock";
import {
  fetchPublishedVariants,
  fetchWebsitePickerData,
  matchesCatalogueStockFilter,
  type CatalogueStockFilter,
} from "@/lib/data/websitePicker";
import {
  aggregateVariantRows,
  bookedVariantIdsFromMessage,
  enquiryDisplayPieces,
  enquiryMessageForDisplay,
  type VariantPieceLabels,
  type VariantSizeColor,
} from "@/lib/storefrontVariantSummary";
import { coerceToArray, lookupMap } from "@/lib/coerceToMap";
import { websiteFrom } from "@/lib/websiteDb";
import { WebsiteMenusPanel } from "@/components/website/WebsiteMenusPanel";
import { StoreColourField, StoreIdentityFields } from "@/components/website/StoreIdentityFields";
import { EMPTY_STOREFRONT_PROFILE, serializeStorefrontProfile, type StorefrontProfile } from "@/lib/storefrontProfile";
import {
  loadStoreProfileIsLive,
  loadStorefrontProfile,
  saveStorefrontProfile,
} from "@/lib/storefrontThemeIo";
import { chosenAccent, storeAccentToSave } from "@/storefront/zariTheme";
import { WebsiteSectionsPanel } from "@/components/website/WebsiteSectionsPanel";
import { WebsiteThemePanel } from "@/components/website/WebsiteThemePanel";
import { WebsiteProductPhotosDialog } from "@/components/website/WebsiteProductPhotosDialog";
import { WebsiteSectionSelect } from "@/components/website/WebsiteSectionSelect";
import { WebsiteColumnsButton, useWebsiteColumns } from "@/components/website/WebsiteColumnsButton";
import { WebsiteBarcodesButton } from "@/components/website/WebsiteBarcodesButton";
import { StoreDomainSettings } from "@/components/settings/StoreDomainSettings";
import {
  WebsiteProductDetailsDialog,
  type WebsiteProductDetailsValues,
} from "@/components/website/WebsiteProductDetailsDialog";
import { isMissingWebsiteDetailsColumns, type WebsiteProductDetails } from "@/lib/websiteProductDetails";
import { useWebsiteSections } from "@/hooks/useWebsiteSections";
import { activeWebsiteSections, isNewArrivalSlug } from "@/lib/websiteSections";
import { isMissingWebsiteSectionsSchema, sectionIdForProduct } from "@/lib/websiteSectionStore";
import { saveProductSectionAssignment, saveProductSectionAssignments } from "@/lib/websiteSectionIo";
import { cn } from "@/lib/utils";
import type { WebsiteEnquiry, WebsiteEnquiryStatus, WebsiteProduct, WebsiteSettings } from "@/lib/websiteTypes";
import { coerceActiveUpiId, patchCompanyUpi, resolveCompanyUpiId } from "@/utils/companyUpi";
import { formatDateTimeDMY } from "@/lib/dateDisplay";
import { refreshOrgSettingsCache } from "@/hooks/useSettings";

type CatalogProduct = {
  id: string;
  product_name: string;
  brand: string | null;
  category: string | null;
  image_url: string | null;
  default_sale_price: number | null;
};

type VariantRow = {
  id?: string;
  product_id: string;
  sale_price: number | null;
  stock_qty: number;
  size?: string | null;
  color?: string | null;
  barcode?: string | null;
};

type WebsiteTabId = "catalogue" | "add" | "sections" | "menus" | "theme" | "profile" | "policies" | "domain" | "orders" | "enquiries";

const WEBSITE_TAB_IDS: WebsiteTabId[] = ["catalogue", "add", "sections", "menus", "theme", "profile", "policies", "domain", "orders", "enquiries"];
const WEBSITE_TAB_STORAGE_KEY = "ezzy:website-tab";

function readStoredWebsiteTab(): WebsiteTabId {
  try {
    const stored = sessionStorage.getItem(WEBSITE_TAB_STORAGE_KEY);
    if (stored && (WEBSITE_TAB_IDS as string[]).includes(stored)) return stored as WebsiteTabId;
  } catch {
    /* storage blocked */
  }
  return "catalogue";
}

const ENQUIRY_STATUSES: WebsiteEnquiryStatus[] = ["new", "contacted", "converted", "closed"];

/** Enquiries tab tiles that filter the list (Sale Order Dashboard look, Tausif 22 Dec 2026). */
const ENQUIRY_TILES: Array<{
  id: WebsiteEnquiryStatus | "all";
  label: string;
  hint: string;
  tone: DashboardStatTone;
  icon: typeof Inbox;
}> = [
  { id: "all", label: "All enquiries", hint: "Every enquiry, reserve and restock request", tone: "slate", icon: Inbox },
  { id: "new", label: "New", hint: "Not answered yet", tone: "amber", icon: BellRing },
  { id: "contacted", label: "Contacted", hint: "Customer was called or messaged", tone: "blue", icon: PhoneCall },
  { id: "converted", label: "Converted", hint: "Became a sale", tone: "emerald", icon: Receipt },
  { id: "closed", label: "Closed", hint: "Closed without a sale", tone: "red", icon: XCircle },
];

/** Status dropdown coloured like a soft status pill. */
const ENQUIRY_STATUS_PILL: Record<WebsiteEnquiryStatus, string> = {
  new: "bg-amber-100 text-amber-800 ring-amber-200",
  contacted: "bg-blue-100 text-blue-800 ring-blue-200",
  converted: "bg-emerald-100 text-emerald-800 ring-emerald-200",
  closed: "bg-red-100 text-red-700 ring-red-200",
};

/**
 * Website tabs in one white strip, same look as the Sale Order Dashboard (Tausif, 22 Dec 2026):
 * flat, 14px bold labels with a small icon, active tab dark slate.
 */
const WEBSITE_TAB_TRIGGER = cn(
  "h-8 gap-1.5 rounded-md px-3 text-[14px] font-semibold text-slate-600 shadow-none transition-colors",
  "hover:bg-slate-100 hover:text-slate-900",
  "data-[state=active]:bg-slate-800 data-[state=active]:text-white data-[state=active]:shadow-sm",
  "[&_svg]:h-4 [&_svg]:w-4 [&_svg]:shrink-0",
);

export default function WebsiteSettingsPage() {
  const { currentOrganization } = useOrganization();
  const { orgNavigate } = useOrgNavigation();
  const orgId = currentOrganization?.id;
  const orgSlug = currentOrganization?.slug || "";
  const queryClient = useQueryClient();
  // If the pane is ever remounted (memory eviction), reopen the sub-tab the user was on.
  const [selectedTab, setSelectedTab] = useState<WebsiteTabId>(readStoredWebsiteTab);
  const [visitedTabs, setVisitedTabs] = useState<Set<WebsiteTabId>>(() => new Set([selectedTab]));

  const handleTabChange = useCallback((tab: string) => {
    const id = tab as WebsiteTabId;
    setSelectedTab(id);
    setVisitedTabs((prev) => (prev.has(id) ? prev : new Set([...prev, id])));
    try {
      sessionStorage.setItem(WEBSITE_TAB_STORAGE_KEY, id);
    } catch {
      /* storage blocked — tab just resets on remount */
    }
  }, []);

  // Enquiries tab: every row still "new" (the menu badge clears on opening; this stays until handled).
  const { data: newEnquiriesAll = 0 } = useQuery({
    queryKey: ["website_enquiries", orgId, "new-total"],
    enabled: !!orgId,
    staleTime: STALE_LIVE,
    queryFn: () => countNewWebsiteEnquiries(supabase as never, orgId!),
  });

  // Order Book tab: website orders still Booked (not yet billed or cancelled).
  const { data: newOrders = 0 } = useQuery({
    queryKey: ["website_enquiries", orgId, "new-orders"],
    enabled: !!orgId,
    staleTime: STALE_LIVE,
    queryFn: () => countNewWebsiteOrders(supabase as never, orgId!),
  });
  // Orders sit in Order Book now, so the Enquiries tab counts only the rest.
  const newEnquiries = Math.max(0, newEnquiriesAll - newOrders);

  const shouldMountTab = useCallback((tab: WebsiteTabId) => visitedTabs.has(tab), [visitedTabs]);

  const settingsQuery = useQuery({
    queryKey: ["website_settings", orgId],
    enabled: !!orgId,
    staleTime: STALE_SETTINGS,
    queryFn: async () => {
      const { data, error } = await websiteFrom("website_settings")
        .select("*")
        .eq("organization_id", orgId)
        .maybeSingle();
      if (error) throw error;
      return (data || null) as WebsiteSettings | null;
    },
  });

  const listingsQuery = useQuery({
    queryKey: ["website_products", orgId],
    enabled: !!orgId,
    staleTime: STALE_FREQUENT,
    queryFn: async () => {
      const { data, error } = await websiteFrom("website_products")
        .select("*")
        .eq("organization_id", orgId)
        .order("display_order", { ascending: true });
      if (error) throw error;
      return (data || []) as WebsiteProduct[];
    },
  });

  const listings = coerceToArray<WebsiteProduct>(listingsQuery.data);
  const storeUrl = publicStorefrontUrl(window.location.origin, orgSlug);
  const listingsError = listingsQuery.error instanceof Error ? listingsQuery.error.message : "";

  return (
    <div className="website-workspace erp-grid-dashboard flex flex-col bg-slate-100 pl-2 pr-2 sm:pl-[18px] sm:pr-[8px] py-[6px] min-h-0 h-full overflow-hidden w-full">
      <div className="w-full min-w-0 flex flex-col flex-1 min-h-0 gap-[6px]">
        <div className="no-print flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <Button
              variant="outline"
              size="sm"
              className="h-9 px-3 text-[14px] font-semibold shrink-0 bg-white"
              onClick={() => orgNavigate("/settings")}
            >
              <ArrowLeft className="h-4 w-4 mr-1" />
              Settings
            </Button>
            <div className="flex min-w-0 items-baseline gap-2.5">
              <h1 className="flex items-center gap-2 text-[20px] font-bold leading-7 tracking-tight text-slate-900">
                <Store className="h-5 w-5 shrink-0 text-teal-700" />
                Website
              </h1>
              <p className="hidden truncate text-[14px] text-slate-600 md:block">
                Your online store: products, look, orders and enquiries
              </p>
            </div>
          </div>
          <ShareButtons
            storeUrl={storeUrl}
            shopName={currentOrganization?.name || "our shop"}
            whatsapp={settingsQuery.data?.whatsapp_number}
          />
        </div>

        {listingsError ? (
          <p className="shrink-0 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            Could not load the catalogue. {listingsError}
          </p>
        ) : null}

        <Tabs
          value={selectedTab}
          onValueChange={handleTabChange}
          className="flex flex-col flex-1 min-h-0 gap-[6px]"
        >
          <TabsList className="no-print flex h-auto w-full flex-wrap justify-start gap-0.5 rounded-lg border border-slate-200 bg-white p-[3px] shadow-[0_1px_2px_rgba(15,23,42,0.06)] shrink-0">
            <TabsTrigger value="catalogue" className={WEBSITE_TAB_TRIGGER}>
              <LayoutGrid />
              Catalogue
            </TabsTrigger>
            <TabsTrigger value="add" className={WEBSITE_TAB_TRIGGER}>
              <PackagePlus />
              Add products
            </TabsTrigger>
            <TabsTrigger value="sections" className={WEBSITE_TAB_TRIGGER}>
              <Layers />
              Sections
            </TabsTrigger>
            <TabsTrigger value="menus" className={WEBSITE_TAB_TRIGGER}>
              <MenuIcon />
              Menus
            </TabsTrigger>
            <TabsTrigger value="theme" className={WEBSITE_TAB_TRIGGER}>
              <Palette />
              Theme
            </TabsTrigger>
            <TabsTrigger value="profile" className={WEBSITE_TAB_TRIGGER}>
              <Store />
              Store profile
            </TabsTrigger>
            <TabsTrigger value="policies" className={WEBSITE_TAB_TRIGGER}>
              <FileText />
              Policies
            </TabsTrigger>
            <TabsTrigger value="domain" className={WEBSITE_TAB_TRIGGER}>
              <Globe />
              Domain
            </TabsTrigger>
            <TabsTrigger value="orders" className={WEBSITE_TAB_TRIGGER}>
              <ShoppingBag />
              Order Book
              {newOrders > 0 ? (
                <span
                  data-testid="website-orders-new-badge"
                  aria-label={`${newOrders} booked`}
                  className="ml-0.5 min-w-[1.25rem] rounded-full bg-red-600 px-1.5 text-center text-[11px] font-bold leading-5 text-white"
                >
                  {badgeText(newOrders)}
                </span>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="enquiries" className={WEBSITE_TAB_TRIGGER}>
              <Inbox />
              Enquiries
              {newEnquiries > 0 ? (
                <span
                  data-testid="website-enquiries-new-badge"
                  aria-label={`${newEnquiries} new`}
                  className="ml-0.5 min-w-[1.25rem] rounded-full bg-red-600 px-1.5 text-center text-[11px] font-bold leading-5 text-white"
                >
                  {badgeText(newEnquiries)}
                </span>
              ) : null}
            </TabsTrigger>
          </TabsList>

          <TabsContent
            value="catalogue"
            className="flex-1 min-h-0 flex flex-col mt-0 data-[state=inactive]:hidden"
          >
            {shouldMountTab("catalogue") ? (
              <PublishedCatalogue
                orgId={orgId}
                listings={listings}
                loading={listingsQuery.isLoading}
                onChanged={() => {
                  queryClient.invalidateQueries({ queryKey: ["website_products", orgId] });
                  queryClient.invalidateQueries({ queryKey: ["website_sections", orgId] });
                }}
              />
            ) : null}
          </TabsContent>

          <TabsContent value="add" className="flex-1 min-h-0 flex flex-col mt-0 data-[state=inactive]:hidden">
            {shouldMountTab("add") ? (
              <AddProducts
                orgId={orgId}
                listings={listings}
                onGoToSections={() => handleTabChange("sections")}
                onChanged={() => {
                  queryClient.invalidateQueries({ queryKey: ["website_products", orgId] });
                  queryClient.invalidateQueries({ queryKey: ["website_sections", orgId] });
                }}
              />
            ) : null}
          </TabsContent>

          <TabsContent value="sections" className="flex-1 min-h-0 flex flex-col mt-0 data-[state=inactive]:hidden">
            {shouldMountTab("sections") ? <WebsiteSectionsPanel orgId={orgId} /> : null}
          </TabsContent>

          <TabsContent value="menus" className="flex-1 min-h-0 flex flex-col mt-0 data-[state=inactive]:hidden">
            {shouldMountTab("menus") ? <WebsiteMenusPanel orgId={orgId} /> : null}
          </TabsContent>

          <TabsContent value="theme" className="flex-1 min-h-0 flex flex-col mt-0 data-[state=inactive]:hidden">
            {shouldMountTab("theme") ? (
              <WebsiteThemePanel orgId={orgId} orgSlug={orgSlug} storeUrl={storeUrl} />
            ) : null}
          </TabsContent>

          <TabsContent value="profile" className="flex-1 min-h-0 flex flex-col mt-0 data-[state=inactive]:hidden">
            {shouldMountTab("profile") ? (
              <StoreProfile
                orgId={orgId}
                orgSlug={orgSlug}
                settings={settingsQuery.data || null}
                onChanged={() => {
                  queryClient.invalidateQueries({ queryKey: ["website_settings", orgId] });
                  queryClient.invalidateQueries({ queryKey: ["website_profile_bill_settings", orgId] });
                }}
              />
            ) : null}
          </TabsContent>

          <TabsContent value="policies" className="flex-1 min-h-0 flex flex-col mt-0 data-[state=inactive]:hidden">
            {shouldMountTab("policies") ? (
              <div className={INSIGHTS_TAB_SHELL}>
                <InsightsPanel
                  title="Policy pages"
                  subtitle="Privacy, terms, refund, shipping and contact pages for your website (payment gateways check these)"
                  className="flex-1 min-h-0 overflow-auto"
                >
                  <StorePoliciesSettings
                    orgId={orgId}
                    orgSlug={orgSlug}
                    storeUrl={storeUrl}
                    customDomain={settingsQuery.data?.custom_domain}
                    shopName={currentOrganization?.name || ""}
                    whatsapp={settingsQuery.data?.whatsapp_number}
                  />
                </InsightsPanel>
              </div>
            ) : null}
          </TabsContent>

          <TabsContent value="domain" className="flex-1 min-h-0 flex flex-col mt-0 data-[state=inactive]:hidden">
            {shouldMountTab("domain") ? (
              <div className={INSIGHTS_TAB_SHELL}>
                <InsightsPanel
                  title="Store website domain"
                  subtitle="Open your store on your own domain, like yourshop.in"
                  className="flex-1 min-h-0"
                >
                  <div className="max-w-2xl p-4">
                    <StoreDomainSettings />
                  </div>
                </InsightsPanel>
              </div>
            ) : null}
          </TabsContent>

          <TabsContent value="orders" className="flex-1 min-h-0 flex flex-col mt-0 data-[state=inactive]:hidden">
            {shouldMountTab("orders") ? <WebsiteOrderBook orgId={orgId} /> : null}
          </TabsContent>

          <TabsContent value="enquiries" className="flex-1 min-h-0 flex flex-col mt-0 data-[state=inactive]:hidden">
            {shouldMountTab("enquiries") ? (
              <EnquiryInbox orgId={orgId} orgSlug={orgSlug} shopName={currentOrganization?.name || "our shop"} />
            ) : null}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

function ShareButtons({
  storeUrl,
  shopName,
  whatsapp,
}: {
  storeUrl: string;
  shopName: string;
  whatsapp?: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!storeUrl) return;
    await navigator.clipboard.writeText(storeUrl);
    setCopied(true);
    toast.success("Store link copied");
    window.setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="flex flex-wrap gap-2 shrink-0">
      <Button type="button" variant="outline" size="sm" className="h-9 bg-white text-[14px] font-semibold" onClick={copy} disabled={!storeUrl}>
        {copied ? <Check className="mr-1.5 h-4 w-4" /> : <Copy className="mr-1.5 h-4 w-4" />}
        Copy link
      </Button>
      <Button type="button" variant="outline" size="sm" className="h-9 bg-white text-[14px] font-semibold" asChild disabled={!storeUrl}>
        <a href={storeUrl} target="_blank" rel="noreferrer">
          <ExternalLink className="mr-1.5 h-4 w-4" />
          View store
        </a>
      </Button>
      <Button type="button" size="sm" className="h-9 bg-emerald-600 text-[14px] font-semibold text-white hover:bg-emerald-700" asChild disabled={!storeUrl}>
        <a
          href={whatsappShareUrl(storefrontWhatsAppShareText(shopName, storeUrl), whatsapp)}
          target="_blank"
          rel="noreferrer"
        >
          <MessageCircle className="mr-1.5 h-4 w-4" />
          WhatsApp share
        </a>
      </Button>
    </div>
  );
}

function StoreProfile({
  orgId,
  orgSlug,
  settings,
  onChanged,
}: {
  orgId?: string;
  orgSlug: string;
  settings: WebsiteSettings | null;
  onChanged: () => void;
}) {
  const queryClient = useQueryClient();
  const [whatsapp, setWhatsapp] = useState(settings?.whatsapp_number || "");
  const [instagram, setInstagram] = useState(settings?.instagram_url || "");
  const [facebook, setFacebook] = useState(settings?.facebook_url || "");
  const [upiId, setUpiId] = useState("");
  const [accent, setAccent] = useState(settings?.theme_accent_color || "#2563EB");
  // On unless the shop picked its own colour (the untouched starting blue does not count).
  const [autoColor, setAutoColor] = useState(!chosenAccent(settings?.theme_accent_color));
  const [published, setPublished] = useState(!!settings?.is_published);
  const [identity, setIdentity] = useState<StorefrontProfile>(EMPTY_STOREFRONT_PROFILE);

  // The store's own name / logo / address (organizations.settings.storefront_profile).
  const identityQuery = useQuery({
    queryKey: ["website_store_profile", orgId],
    enabled: !!orgId,
    staleTime: STALE_SETTINGS,
    queryFn: () => loadStorefrontProfile(orgId!),
  });
  const profileLiveQuery = useQuery({
    queryKey: ["website_store_profile_live", orgSlug],
    enabled: !!orgSlug,
    staleTime: STALE_SETTINGS,
    queryFn: () => loadStoreProfileIsLive(orgSlug),
  });
  useEffect(() => {
    if (identityQuery.data) setIdentity(identityQuery.data);
  }, [identityQuery.data]);

  const billQuery = useQuery({
    queryKey: ["website_profile_bill_settings", orgId],
    enabled: !!orgId,
    staleTime: STALE_SETTINGS,
    queryFn: async () => {
      // The company's name and address ride along: they are what an empty store name / address
      // box falls back to.
      const { data, error } = await supabase
        .from("settings")
        .select("bill_barcode_settings, business_name, address")
        .eq("organization_id", orgId)
        .maybeSingle();
      if (error) throw error;
      return {
        ...((data?.bill_barcode_settings || {}) as {
          upi_id?: string | null;
          upi_id_2?: string | null;
          active_upi_id?: string | null;
          instagram_link?: string | null;
          logo_url?: string | null;
        }),
        company_name: (data?.business_name || "").trim(),
        company_address: (data?.address || "").trim(),
      };
    },
  });

  useEffect(() => {
    setWhatsapp(settings?.whatsapp_number || "");
    setInstagram(settings?.instagram_url || billQuery.data?.instagram_link || "");
    setFacebook(settings?.facebook_url || "");
    setUpiId(resolveCompanyUpiId(billQuery.data) || "");
    setAccent(settings?.theme_accent_color || "#2563EB");
    setAutoColor(!chosenAccent(settings?.theme_accent_color));
    setPublished(!!settings?.is_published);
  }, [settings, billQuery.data]);

  const save = useMutation({
    mutationFn: async () => {
      if (!orgId || !orgSlug) throw new Error("No organization");
      const instagramUrl = normalizeInstagramUrl(instagram);
      const payload = {
        organization_id: orgId,
        slug: orgSlug,
        whatsapp_number: whatsapp.trim() || null,
        instagram_url: instagramUrl,
        facebook_url: facebook.trim() || null,
        theme_accent_color: storeAccentToSave(autoColor, accent, settings?.theme_accent_color),
        is_published: published,
      };
      const { error } = await websiteFrom("website_settings").upsert(payload, {
        onConflict: "organization_id",
      });
      if (error) throw error;

      const { data: existing, error: readErr } = await supabase
        .from("settings")
        .select("bill_barcode_settings")
        .eq("organization_id", orgId)
        .maybeSingle();
      if (readErr) throw readErr;
      const prev = (existing?.bill_barcode_settings || {}) as {
        upi_id?: string | null;
        upi_id_2?: string | null;
        active_upi_id?: string | null;
        instagram_link?: string | null;
      };
      const slot = coerceActiveUpiId(prev);
      const patched = patchCompanyUpi(
        prev,
        slot === "secondary" ? { upi_id_2: upiId.trim() } : { upi_id: upiId.trim() },
      );
      const { error: billErr } = await supabase
        .from("settings")
        .update({
          bill_barcode_settings: {
            ...prev,
            ...patched,
            instagram_link: instagramUrl || prev.instagram_link || null,
          },
        })
        .eq("organization_id", orgId);
      if (billErr) throw billErr;

      // Written only when something here changed, so an untouched profile leaves the shop's
      // other organisation settings alone.
      const before = JSON.stringify(serializeStorefrontProfile(identityQuery.data ?? EMPTY_STOREFRONT_PROFILE));
      if (identityQuery.data && JSON.stringify(serializeStorefrontProfile(identity)) !== before) {
        await saveStorefrontProfile(orgId, identity);
      }
      void refreshOrgSettingsCache(queryClient, orgId);
    },
    onSuccess: () => {
      toast.success("Store profile saved");
      void queryClient.invalidateQueries({ queryKey: ["website_store_profile", orgId] });
      onChanged();
    },
    onError: (err: Error) => toast.error(err.message || "Could not save"),
  });

  return (
    <div className={INSIGHTS_TAB_SHELL}>
      <InsightsPanel title="Store profile" subtitle="Public store link, contact details, and theme">
        <div className="max-w-xl space-y-4 p-4">
          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/80 p-4">
            <div>
              <div className="text-sm font-bold text-slate-800">Publish store</div>
              <p className="text-xs text-muted-foreground mt-0.5">
                When on, anyone with the link can browse published products.
              </p>
            </div>
            <Switch checked={published} onCheckedChange={setPublished} />
          </div>
          <StoreIdentityFields
            orgId={orgId}
            value={identity}
            onChange={setIdentity}
            companyName={billQuery.data?.company_name || ""}
            companyLogoUrl={billQuery.data?.logo_url || ""}
            companyAddress={billQuery.data?.company_address || ""}
            live={profileLiveQuery.data}
          />
          <div className="space-y-1.5">
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              WhatsApp number
            </Label>
            <Input
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              placeholder="9198XXXXXXXX"
              className="h-9 text-sm border-slate-200 bg-white"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              UPI ID (store booking)
            </Label>
            <Input
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              placeholder="studio@okaxis"
              className="h-9 text-sm border-slate-200 bg-white"
            />
            <p className="text-xs text-muted-foreground">
              Shown on the public store when a customer books or pays. Uses the default UPI ID from Bill &amp; Barcode settings.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Instagram URL
            </Label>
            <Input
              value={instagram}
              onChange={(e) => setInstagram(e.target.value)}
              placeholder="https://instagram.com/..."
              className="h-9 text-sm border-slate-200 bg-white"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Facebook URL
            </Label>
            <Input
              value={facebook}
              onChange={(e) => setFacebook(e.target.value)}
              placeholder="https://facebook.com/..."
              className="h-9 text-sm border-slate-200 bg-white"
            />
          </div>
          <StoreColourField
            auto={autoColor}
            onAutoChange={setAutoColor}
            accent={accent}
            onAccentChange={setAccent}
            logoUrl={identity.logo_url || billQuery.data?.logo_url || ""}
          />
          <Button type="button" className="h-9 text-sm" onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Save profile
          </Button>
        </div>
      </InsightsPanel>
    </div>
  );
}

function AddProducts({
  orgId,
  listings,
  onGoToSections,
  onChanged,
}: {
  orgId?: string;
  listings: WebsiteProduct[];
  onGoToSections?: () => void;
  onChanged: () => void;
}) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [websitePrices, setWebsitePrices] = useState<Record<string, string>>({});
  const [rowSections, setRowSections] = useState<Record<string, string>>({});
  const [rowDetails, setRowDetails] = useState<Record<string, WebsiteProductDetails>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [publishSectionId, setPublishSectionId] = useState("");
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 20;
  const publishedIds = useMemo(() => new Set(listings.map((l) => l.product_id)), [listings]);
  const listingByProductId = useMemo(() => new Map(listings.map((l) => [l.product_id, l])), [listings]);
  // Show: every in-stock product (published ones carry an "On website" tag), or only one side.
  const [showFilter, setShowFilter] = useState<"all" | "unpublished" | "published">("all");
  const columns = useWebsiteColumns("add");
  const show = columns.show;
  const sectionsQuery = useWebsiteSections(orgId);
  const sections = activeWebsiteSections(sectionsQuery.data?.sections ?? []);
  const sectionStorage = sectionsQuery.data?.storage ?? "settings";

  useEffect(() => {
    if (!publishSectionId && sections.length > 0) {
      const preferred = sections.find((s) => isNewArrivalSlug(s.slug)) ?? sections[0];
      setPublishSectionId(preferred.id);
    }
  }, [publishSectionId, sections]);

  // The search runs once typing stops (not on every key press).
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => window.clearTimeout(t);
  }, [search]);

  // In-stock products with their stock, sizes, colours and barcodes in one load
  // (src/lib/data/websitePicker.ts).
  const productsQuery = useQuery({
    queryKey: ["website_product_picker", orgId, debouncedSearch],
    enabled: !!orgId,
    staleTime: STALE_LIVE,
    placeholderData: (prev) => prev,
    queryFn: () => fetchWebsitePickerData(supabase, orgId!, debouncedSearch),
  });

  const allRows = (productsQuery.data?.products ?? []) as CatalogProduct[];
  const rows = allRows.filter((p) => !publishedIds.has(p.id));
  const publishedInStockCount = allRows.length - rows.length;
  const shownRows =
    showFilter === "unpublished" ? rows : showFilter === "published" ? allRows.filter((p) => publishedIds.has(p.id)) : allRows;
  const pickerStock = productsQuery.data?.stock ?? {};
  const pickerLabels = productsQuery.data?.labels ?? {};
  const stockReady = !productsQuery.isPending;
  const inStockRows = shownRows;

  const stockListSummary = useMemo(() => {
    if (!stockReady) return null;
    let totalUnits = 0;
    let unknownStockProducts = 0;
    for (const p of inStockRows) {
      const stock = pickerStock[p.id];
      if (!stock) {
        unknownStockProducts += 1;
        continue;
      }
      totalUnits += Math.max(0, stock.qty);
    }
    return { totalUnits, unknownStockProducts, zeroStockLeaks: 0 };
  }, [stockReady, pickerStock, inStockRows]);

  useEffect(() => {
    setPage(0);
  }, [debouncedSearch, orgId, showFilter]);

  const pageCount = Math.max(1, Math.ceil(inStockRows.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = inStockRows.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const pageStockSummary = useMemo(() => {
    if (!stockReady) return null;
    let totalUnits = 0;
    for (const p of pageRows) totalUnits += Math.max(0, pickerStock[p.id]?.qty ?? 0);
    return totalUnits;
  }, [stockReady, pickerStock, pageRows]);

  const publish = useMutation({
    mutationFn: async () => {
      if (!orgId) throw new Error("No organization");
      const ids = [...selected].filter((id) => !publishedIds.has(id));
      if (ids.length === 0) throw new Error("Select products that are not already published");
      const maxOrder = listings.reduce((m, l) => Math.max(m, l.display_order || 0), 0);
      const productById = Object.fromEntries(rows.map((p) => [p.id, p]));
      const rowsToInsert = ids.map((product_id, i) => {
        const product = productById[product_id];
        const rawPrice = websitePrices[product_id];
        const parsed = rawPrice != null && rawPrice.trim() !== "" ? Number(rawPrice) : NaN;
        const display_price =
          Number.isFinite(parsed) && parsed >= 0
            ? parsed
            : product?.default_sale_price ?? null;
        const section_id = rowSections[product_id] || publishSectionId || null;
        const details = rowDetails[product_id];
        return {
          organization_id: orgId,
          product_id,
          variant_id: null,
          display_price,
          display_order: maxOrder + i + 1,
          is_active: true,
          ...(details?.display_name ? { display_name: details.display_name } : {}),
          ...(details?.description ? { description: details.description } : {}),
          ...(sectionStorage === "table" && section_id ? { section_id } : {}),
          assignedSectionId: section_id,
        };
      });
      const rowsForInsert = rowsToInsert.map((row) => {
        const { assignedSectionId: _assigned, ...rest } = row;
        void _assigned;
        return rest;
      });
      // Older databases may lack section_id or display_name/description:
      // drop whichever columns the error names and insert again.
      let pending: Record<string, unknown>[] = rowsForInsert;
      let detailsDropped = false;
      for (let attempt = 0; ; attempt++) {
        const { error } = await websiteFrom("website_products").insert(pending);
        if (!error) break;
        if (attempt < 2 && isMissingWebsiteDetailsColumns(error.message) && !detailsDropped) {
          detailsDropped = true;
          pending = pending.map(({ display_name: _n, description: _d, ...rest }) => {
            void _n;
            void _d;
            return rest;
          });
        } else if (attempt < 2 && isMissingWebsiteSectionsSchema(error.message) && pending.some((r) => "section_id" in r)) {
          pending = pending.map(({ section_id: _sid, ...rest }) => {
            void _sid;
            return rest;
          });
        } else {
          throw error;
        }
      }
      const hadDetails = rowsForInsert.some((r) => "display_name" in r || "description" in r);
      if (detailsDropped && hadDetails) {
        toast.warning("Published, but website name/description were not saved: the database update is not applied yet");
      }
      for (const row of rowsToInsert) {
        const section = sections.find((s) => s.id === row.assignedSectionId);
        if (section) await saveProductSectionAssignment(orgId, row.product_id, section.slug);
      }
    },
    onSuccess: () => {
      toast.success("Products added to the store");
      setSelected(new Set());
      setWebsitePrices({});
      setRowSections({});
      setRowDetails({});
      onChanged();
    },
    onError: (err: Error) => toast.error(err.message || "Could not publish"),
  });

  const defaultWebsitePrice = (p: CatalogProduct) => {
    if (websitePrices[p.id] != null) return websitePrices[p.id];
    return p.default_sale_price != null ? String(p.default_sale_price) : "";
  };
  const editingProduct = editingId ? rows.find((p) => p.id === editingId) ?? null : null;

  return (
    <div className={INSIGHTS_TAB_SHELL}>
      <InsightsPanel
        title="Add products to store"
        subtitle="Only products with stock on hand are listed — search, pick a store section, use Edit to set a website name, price or description, and publish"
        className="flex-1 min-h-0 erp-grid-dashboard"
        toolbar={
          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products…"
                className="h-9 w-56 pl-8 text-sm border-slate-200 bg-white"
              />
            </div>
            <select
              value={showFilter}
              onChange={(e) => setShowFilter(e.target.value as typeof showFilter)}
              className="h-9 rounded-md border border-slate-200 bg-white px-2 text-sm"
              aria-label="Show products"
              data-testid="website-add-show-filter"
            >
              <option value="all">All in stock ({allRows.length})</option>
              <option value="unpublished">Not on website ({rows.length})</option>
              <option value="published">On website ({publishedInStockCount})</option>
            </select>
            <WebsiteColumnsButton columns={columns} />
            {sections.length > 0 || onGoToSections ? (
              <WebsiteSectionSelect
                sections={sections}
                value={publishSectionId}
                onChange={(id) => {
                  setPublishSectionId(id);
                  setRowSections((prev) => {
                    const next = { ...prev };
                    for (const productId of selected) next[productId] = id;
                    return next;
                  });
                }}
                onAddNew={onGoToSections}
                className="h-9"
                emptyLabel="Section"
              />
            ) : null}
            <Button
              type="button"
              className="h-9 text-sm"
              onClick={() => publish.mutate()}
              disabled={selected.size === 0 || publish.isPending}
            >
              Publish selected ({selected.size})
            </Button>
          </div>
        }
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground tabular-nums">
              {!stockReady ? (
                "Loading in-stock products…"
              ) : (
                <>
                  {inStockRows.length} in-stock product{inStockRows.length === 1 ? "" : "s"} shown
                  {showFilter === "all" ? ` (${rows.length} not on website · ${publishedInStockCount} on website)` : ""}
                  {stockListSummary ? (
                    <>
                      {" · "}
                      <span className="font-medium text-foreground">
                        {stockListSummary.totalUnits.toLocaleString("en-IN")} units in this list
                      </span>
                      {pageCount > 1 && pageStockSummary != null ? (
                        <> (this page: {pageStockSummary.toLocaleString("en-IN")})</>
                      ) : null}
                      {stockListSummary.unknownStockProducts > 0 ? (
                        <> · {stockListSummary.unknownStockProducts} without variant stock yet</>
                      ) : null}
                      {stockListSummary.zeroStockLeaks > 0 ? (
                        <> · {stockListSummary.zeroStockLeaks} at zero (unexpected)</>
                      ) : null}
                    </>
                  ) : null}
                </>
              )}
            </span>
            {pageCount > 1 ? (
              <span className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={safePage === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </Button>
                <span className="px-1 text-xs text-muted-foreground">
                  Page {safePage + 1} of {pageCount}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={safePage >= pageCount - 1}
                  onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </span>
            ) : null}
          </div>
        }
      >
        <Table className="w-full min-w-max erp-desktop-table">
          <InsightsTableHeader>
            <InsightsStaticTh label="" className="w-10" />
            <InsightsStaticTh label="Product" />
            {show("category") ? <InsightsStaticTh label="Category" /> : null}
            {show("brand") ? <InsightsStaticTh label="Brand" /> : null}
            {show("size") ? <InsightsStaticTh label="Size" /> : null}
            {show("barcode") ? <InsightsStaticTh label="Barcode" /> : null}
            {show("colour") ? <InsightsStaticTh label="Colour" /> : null}
            {show("stock") ? <InsightsStaticTh label="Stock" className="text-right w-16" /> : null}
            {show("section") ? <InsightsStaticTh label="Section" className="w-40" /> : null}
            {show("erpPrice") ? <InsightsStaticTh label="ERP price" className="text-right" /> : null}
            {show("websitePrice") ? <InsightsStaticTh label="Website price" className="text-right w-28" /> : null}
          </InsightsTableHeader>
          <TableBody>
            {pageRows.map((p) => {
              const variantMeta = lookupMap<VariantPieceLabels>(pickerLabels, p.id);
              const stockQty = lookupMap<{ qty: number; price: number | null }>(pickerStock, p.id)?.qty;
              const onWebsite = listingByProductId.get(p.id);
              return (
              <TableRow key={p.id} className={INSIGHTS_BODY_ROW} data-testid="website-add-row" data-published={onWebsite ? "true" : undefined}>
                <TableCell className={INSIGHTS_BODY_CELL}>
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    disabled={!!onWebsite}
                    title={onWebsite ? "Already on the website" : undefined}
                    checked={!onWebsite && selected.has(p.id)}
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(p.id);
                      else next.delete(p.id);
                      setSelected(next);
                    }}
                  />
                </TableCell>
                <TableCell className={INSIGHTS_BODY_CELL}>
                  <div className="flex items-center gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                        {p.product_name}
                        {onWebsite ? (
                          <span
                            className={cn(
                              "whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold",
                              onWebsite.is_active ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800",
                            )}
                            data-testid="website-add-published-tag"
                          >
                            {onWebsite.is_active ? "On website" : "Added · not live"}
                          </span>
                        ) : null}
                      </div>
                      {!onWebsite && (rowDetails[p.id]?.display_name || rowDetails[p.id]?.description) ? (
                        <div className="max-w-[16rem] truncate text-xs text-emerald-700">
                          {rowDetails[p.id]?.display_name || "Description added"}
                        </div>
                      ) : null}
                    </div>
                    {onWebsite ? null : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2 text-xs shrink-0"
                        onClick={() => setEditingId(p.id)}
                      >
                        <Pencil className="mr-1 h-3 w-3" />
                        Edit
                      </Button>
                    )}
                  </div>
                </TableCell>
                {show("category") ? (
                  <TableCell className={cn(INSIGHTS_BODY_CELL, "text-slate-600")}>{p.category || "—"}</TableCell>
                ) : null}
                {show("brand") ? (
                  <TableCell className={cn(INSIGHTS_BODY_CELL, "text-slate-600")}>{p.brand || "—"}</TableCell>
                ) : null}
                {show("size") ? (
                  <TableCell className={cn(INSIGHTS_BODY_CELL, "text-slate-600 text-sm")}>
                    {variantMeta?.sizesLabel ?? "—"}
                  </TableCell>
                ) : null}
                {show("barcode") ? (
                  <TableCell className={INSIGHTS_BODY_CELL}>
                    <WebsiteBarcodesButton
                      productName={p.product_name || "Product"}
                      rows={productsQuery.data?.variants?.[p.id] ?? EMPTY_BARCODE_ROWS}
                    />
                  </TableCell>
                ) : null}
                {show("colour") ? (
                  <TableCell className={cn(INSIGHTS_BODY_CELL, "text-slate-600 text-sm")}>
                    {variantMeta?.colorsLabel ?? "—"}
                  </TableCell>
                ) : null}
                {show("stock") ? (
                  <TableCell className={cn(INSIGHTS_BODY_CELL_NUM, "font-mono tabular-nums")}>
                    {stockQty != null ? stockQty.toLocaleString("en-IN") : "—"}
                  </TableCell>
                ) : null}
                {show("section") ? (
                <TableCell className={INSIGHTS_BODY_CELL}>
                  {onWebsite ? (
                    <span className="text-xs text-muted-foreground">Change on Catalogue</span>
                  ) : sections.length > 0 || onGoToSections ? (
                    <WebsiteSectionSelect
                      sections={sections}
                      value={rowSections[p.id] || publishSectionId}
                      onChange={(id) => setRowSections((prev) => ({ ...prev, [p.id]: id }))}
                      onAddNew={onGoToSections}
                    />
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </TableCell>
                ) : null}
                {show("erpPrice") ? (
                  <TableCell className={INSIGHTS_BODY_CELL_NUM}>
                    {formatStorefrontPrice(p.default_sale_price) || "—"}
                  </TableCell>
                ) : null}
                {show("websitePrice") ? (
                <TableCell className={INSIGHTS_BODY_CELL_NUM}>
                  {onWebsite ? (
                    <span className="font-mono text-sm">
                      {formatStorefrontPrice(onWebsite.display_price ?? p.default_sale_price) || "—"}
                    </span>
                  ) : (
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={defaultWebsitePrice(p)}
                    onChange={(e) =>
                      setWebsitePrices((prev) => ({ ...prev, [p.id]: e.target.value }))
                    }
                    className="h-8 w-24 ml-auto text-right text-sm font-mono border-slate-200 bg-white"
                    placeholder="Same as ERP"
                  />
                  )}
                </TableCell>
                ) : null}
              </TableRow>
            );
            })}
            {inStockRows.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={11} className="px-3 py-10 text-center text-sm text-muted-foreground">
                  {productsQuery.isPending
                    ? "Loading in-stock products…"
                    : showFilter === "published"
                    ? "No in-stock product on the website matches."
                    : "No in-stock products match."}
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </InsightsPanel>
      {editingProduct ? (
        <WebsiteProductDetailsDialog
          open
          onOpenChange={(open) => {
            if (!open) setEditingId(null);
          }}
          erpName={editingProduct.product_name}
          erpPriceLabel={formatStorefrontPrice(editingProduct.default_sale_price) || undefined}
          initial={{
            display_name: rowDetails[editingProduct.id]?.display_name ?? null,
            description: rowDetails[editingProduct.id]?.description ?? null,
            price: defaultWebsitePrice(editingProduct),
          }}
          onSave={(values) => {
            const id = editingProduct.id;
            setRowDetails((prev) => ({
              ...prev,
              [id]: { display_name: values.display_name, description: values.description },
            }));
            setWebsitePrices((prev) => ({ ...prev, [id]: values.price }));
            setSelected((prev) => new Set(prev).add(id));
            setEditingId(null);
            toast.success("Details saved — they go live when you publish");
          }}
        />
      ) : null}
    </div>
  );
}

function PublishedCatalogue({
  orgId,
  listings,
  loading,
  onChanged,
}: {
  orgId?: string;
  listings: WebsiteProduct[];
  loading: boolean;
  onChanged: () => void;
}) {
  const productIds = listings.map((l) => l.product_id);
  const sectionsQuery = useWebsiteSections(orgId);
  const sections = useMemo(
    () => activeWebsiteSections(sectionsQuery.data?.sections ?? []),
    [sectionsQuery.data?.sections],
  );
  const productSections = useMemo(
    () => sectionsQuery.data?.productSections ?? {},
    [sectionsQuery.data?.productSections],
  );
  const productsQuery = useQuery({
    queryKey: ["website_published_products", orgId, productIds.join(",")],
    enabled: !!orgId && productIds.length > 0,
    staleTime: STALE_REFERENCE,
    queryFn: async () => {
      // Batches of 200 ids, every row (no silent 1,000-row cut).
      const rows = await fetchInIdBatches<CatalogProduct>(productIds, (batch) =>
        supabase
          .from("products")
          .select("id, product_name, brand, category, image_url, default_sale_price")
          .eq("organization_id", orgId!)
          .in("id", batch)
          .order("id"),
      );
      return Object.fromEntries(rows.map((p) => [p.id, p]));
    },
  });

  const variantsQuery = useQuery({
    queryKey: ["website_published_variants", orgId, productIds.join(",")],
    enabled: !!orgId && productIds.length > 0,
    staleTime: STALE_FREQUENT,
    queryFn: async () => {
      // Every variant row: 200 products can have more than the server's 1,000 rows per request,
      // and a cut-off list showed products with stock as "Out of Stock".
      const rows = (await fetchPublishedVariants(supabase, orgId!, productIds)) as VariantRow[];
      return {
        stock: aggregateWebsiteVariantStock(rows),
        variants: aggregateVariantRows(rows),
        rows,
      };
    },
  });

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [order, setOrder] = useState(listings.map((l) => l.id));
  const listingById = useMemo(() => Object.fromEntries(listings.map((l) => [l.id, l])), [listings]);

  // Catalogue pages: the full published list (all in-stock products included —
  // nothing is capped or filtered out), 20 rows per page with Prev/Next below.
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 20;
  const prevListingCountRef = useRef(listings.length);

  useEffect(() => {
    setOrder(listings.map((l) => l.id));
    // Back to the first page when rows are added/removed (not on every
    // refetch — toggles keep the user on their current page).
    if (listings.length !== prevListingCountRef.current) setPage(0);
    prevListingCountRef.current = listings.length;
  }, [listings]);

  // Stock filter: All / In stock / Out of stock (stock of all the product's variants).
  const [stockFilter, setStockFilter] = useState<CatalogueStockFilter>("in_stock");
  const columns = useWebsiteColumns("catalogue");
  const show = columns.show;
  // Section filter: "" = every section, otherwise one section id.
  const [sectionFilter, setSectionFilter] = useState("");
  const filtering = stockFilter !== "all" || sectionFilter !== "";
  const stockByProduct = variantsQuery.data?.stock;
  const sectionIdOf = useCallback(
    (l: WebsiteProduct) => sectionIdForProduct(l.product_id, l.section_id, sections, productSections),
    [sections, productSections],
  );
  const sectionCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const l of listings) {
      const id = sectionIdOf(l);
      counts[id] = (counts[id] || 0) + 1;
    }
    return counts;
  }, [listings, sectionIdOf]);
  const stockCounts = useMemo(() => {
    if (!stockByProduct) return null;
    let inStock = 0;
    for (const l of listings) if (matchesCatalogueStockFilter(stockByProduct[l.product_id]?.qty, "in_stock")) inStock += 1;
    return { inStock, outOfStock: listings.length - inStock };
  }, [listings, stockByProduct]);
  const visibleOrder = useMemo(() => {
    if (!filtering) return order;
    if (stockFilter !== "all" && !stockByProduct) return [];
    return order.filter((id) => {
      const l = listingById[id];
      if (!l) return false;
      if (sectionFilter && sectionIdOf(l) !== sectionFilter) return false;
      if (stockFilter === "all") return true;
      return matchesCatalogueStockFilter(stockByProduct?.[l.product_id]?.qty, stockFilter);
    });
  }, [filtering, order, stockByProduct, listingById, stockFilter, sectionFilter, sectionIdOf]);
  useEffect(() => {
    setPage(0);
  }, [stockFilter, sectionFilter]);

  // Bulk "Move to section": tick rows (or every row shown), pick a section, move them in one go.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkSectionId, setBulkSectionId] = useState("");
  const [movingSection, setMovingSection] = useState(false);
  useEffect(() => {
    // Drop ticks for listings that were removed from the store.
    setPicked((prev) => {
      const next = new Set([...prev].filter((id) => !!listingById[id]));
      return next.size === prev.size ? prev : next;
    });
  }, [listingById]);
  const togglePicked = useCallback((id: string, on: boolean) => {
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const moveToSection = async () => {
    const section = sections.find((s) => s.id === bulkSectionId);
    if (!orgId || !section || picked.size === 0) return;
    const chosen = [...picked].map((id) => listingById[id]).filter((l): l is WebsiteProduct => !!l);
    setMovingSection(true);
    try {
      const listingIds = chosen.map((l) => l.id);
      for (let i = 0; i < listingIds.length; i += 200) {
        const { error } = await websiteFrom("website_products")
          .update({ section_id: section.id })
          .in("id", listingIds.slice(i, i + 200))
          .eq("organization_id", orgId);
        if (error && !isMissingWebsiteSectionsSchema(error.message)) throw error;
      }
      await saveProductSectionAssignments(
        orgId,
        chosen.map((l) => l.product_id),
        section.slug,
      );
      toast.success(`${chosen.length} product${chosen.length === 1 ? "" : "s"} moved to ${section.label}`);
      setPicked(new Set());
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not move products");
    } finally {
      setMovingSection(false);
    }
  };

  const pageCount = Math.max(1, Math.ceil(visibleOrder.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageIds = visibleOrder.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const persistOrder = async (ids: string[]) => {
    await Promise.all(
      ids.map((id, index) =>
        websiteFrom("website_products").update({ display_order: index }).eq("id", id).eq("organization_id", orgId!),
      ),
    );
    onChanged();
  };

  const onDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    // Rows can be dragged with the stock filter on (the move is made in the full list);
    // not with a section filter.
    if (sectionFilter || !over || active.id === over.id) return;
    const oldIndex = order.indexOf(String(active.id));
    const newIndex = order.indexOf(String(over.id));
    const next = arrayMove(order, oldIndex, newIndex);
    setOrder(next);
    try {
      await persistOrder(next);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not reorder");
    }
  };

  const liveCount = listings.filter((l) => l.is_active).length;

  if (loading) {
    return (
      <div className={INSIGHTS_TAB_SHELL}>
        <InsightsPanel title="Published catalogue" className="flex-1 min-h-0">
          <p className="p-4 text-sm text-muted-foreground">Loading catalogue…</p>
        </InsightsPanel>
      </div>
    );
  }

  if (listings.length === 0) {
    return (
      <div className={INSIGHTS_TAB_SHELL}>
        <InsightsPanel title="Published catalogue" className="flex-1 min-h-0">
          <p className="p-4 text-sm text-muted-foreground">
            No products published yet. Use the Add products tab, or select products in the Product Dashboard and
            press Send to website.
          </p>
        </InsightsPanel>
      </div>
    );
  }

  return (
    <div className={INSIGHTS_TAB_SHELL}>
      <InsightsPanel
        title="Published catalogue"
        className="flex-1 min-h-0 erp-grid-dashboard"
        subtitle={
          filtering
            ? sectionFilter
              ? "Filtered by section: show All sections to drag rows into a new order"
              : "Showing in-stock products · drag rows to reorder · switch Stock to All to see sold-out ones"
            : "Drag rows to reorder · assign a section · edit name, price and description · add or replace photos · switch on to publish"
        }
        toolbar={
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {sections.length > 0 ? (
              <>
                <span className="text-xs text-muted-foreground">Section</span>
                <select
                  value={sectionFilter}
                  onChange={(e) => setSectionFilter(e.target.value)}
                  className="h-9 rounded-md border border-slate-200 bg-white px-2 text-sm"
                  aria-label="Section filter"
                  data-testid="website-catalogue-section-filter"
                >
                  <option value="">All sections</option>
                  {sections.map((section) => (
                    <option key={section.id} value={section.id}>
                      {section.label} ({sectionCounts[section.id] || 0})
                    </option>
                  ))}
                </select>
              </>
            ) : null}
            <span className="text-xs text-muted-foreground">Stock</span>
            <select
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value as CatalogueStockFilter)}
              className="h-9 rounded-md border border-slate-200 bg-white px-2 text-sm"
              aria-label="Stock filter"
              data-testid="website-catalogue-stock-filter"
            >
              <option value="all">All ({listings.length})</option>
              <option value="in_stock">In stock{stockCounts ? ` (${stockCounts.inStock})` : ""}</option>
              <option value="out_of_stock">Out of stock{stockCounts ? ` (${stockCounts.outOfStock})` : ""}</option>
            </select>
            <WebsiteColumnsButton columns={columns} />
          </div>
        }
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground tabular-nums">
              {liveCount} product{liveCount === 1 ? "" : "s"} live on store
              {listings.length > liveCount ? ` · ${listings.length - liveCount} waiting: switch on to publish` : ""}
              {filtering ? ` · ${variantsQuery.data ? visibleOrder.length : "…"} shown` : ""}
            </span>
            {pageCount > 1 ? (
              <span className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={safePage === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </Button>
                <span className="px-1 text-xs text-muted-foreground">
                  Page {safePage + 1} of {pageCount}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={safePage >= pageCount - 1}
                  onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </span>
            ) : null}
          </div>
        }
      >
        {sections.length > 0 ? (
          <div
            className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-sm"
            data-testid="website-catalogue-bulk-bar"
          >
            <span className="font-medium text-slate-700 tabular-nums">{picked.size} selected</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              disabled={visibleOrder.length === 0}
              onClick={() => setPicked(new Set(visibleOrder))}
            >
              Select all {visibleOrder.length} shown
            </Button>
            {picked.size > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => setPicked(new Set())}
              >
                Clear
              </Button>
            ) : null}
            <span className="ml-auto text-xs text-muted-foreground">Move to</span>
            <select
              value={bulkSectionId}
              onChange={(e) => setBulkSectionId(e.target.value)}
              className="h-8 min-w-[10rem] rounded-md border border-slate-200 bg-white px-2 text-sm"
              aria-label="Move to section"
            >
              <option value="">Choose section…</option>
              {sections.map((section) => (
                <option key={section.id} value={section.id}>
                  {section.label}
                </option>
              ))}
            </select>
            <Button
              type="button"
              size="sm"
              className="h-8"
              disabled={picked.size === 0 || !bulkSectionId || movingSection}
              onClick={() => void moveToSection()}
              data-testid="website-catalogue-move-section"
            >
              {movingSection ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
              Move to section
            </Button>
          </div>
        ) : null}
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={pageIds} strategy={verticalListSortingStrategy}>
            <Table className="w-full min-w-max erp-desktop-table">
              <InsightsTableHeader>
                <th className="w-8 px-2">
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    aria-label="Select this page"
                    checked={pageIds.length > 0 && pageIds.every((id) => picked.has(id))}
                    onChange={(e) =>
                      setPicked((prev) => {
                        const next = new Set(prev);
                        for (const id of pageIds) {
                          if (e.target.checked) next.add(id);
                          else next.delete(id);
                        }
                        return next;
                      })
                    }
                  />
                </th>
                <InsightsStaticTh label="" className="w-10" />
                {show("photo") ? <InsightsStaticTh label="Photo" className="w-14" /> : null}
                <InsightsStaticTh label="Product" />
                {show("category") ? <InsightsStaticTh label="Category" /> : null}
                {show("brand") ? <InsightsStaticTh label="Brand" /> : null}
                {show("size") ? <InsightsStaticTh label="Size" /> : null}
                {show("barcode") ? <InsightsStaticTh label="Barcode" /> : null}
                {show("colour") ? <InsightsStaticTh label="Colour" /> : null}
                {show("section") ? <InsightsStaticTh label="Section" className="w-40" /> : null}
                {show("stock") ? <InsightsStaticTh label="Stock" /> : null}
                {show("price") ? <InsightsStaticTh label="Display price" className="text-right" /> : null}
                {show("details") ? <InsightsStaticTh label="Details" className="w-20" /> : null}
                {show("photos") ? <InsightsStaticTh label="Upload" className="w-24" /> : null}
                {show("active") ? <InsightsStaticTh label="Active" className="w-20" /> : null}
                <InsightsStaticTh label="" className="w-12" />
              </InsightsTableHeader>
              <TableBody>
                {pageIds.map((id) => {
                  const listing = listingById[id];
                  if (!listing) return null;
                  const product = lookupMap<CatalogProduct>(productsQuery.data, listing.product_id);
                  const stock = lookupMap<{ qty: number; price: number | null }>(
                    variantsQuery.data?.stock,
                    listing.product_id,
                  );
                  const variantMeta = lookupMap<VariantPieceLabels>(
                    variantsQuery.data?.variants,
                    listing.product_id,
                  );
                  const listingVariants = (variantsQuery.data?.rows ?? []).filter((row) =>
                    listing.variant_id ? row.id === listing.variant_id : row.product_id === listing.product_id,
                  );
                  const pieceLabels =
                    listing.variant_id && listingVariants.length > 0
                      ? aggregateVariantRows(listingVariants)[listing.product_id]
                      : variantMeta;
                  const publicStock = classifyStorefrontStock(stock?.qty ?? 0);
                  return (
                    <SortableListingRow
                      key={id}
                      listing={listing}
                      product={product}
                      categoryLabel={product?.category || "—"}
                      sizesLabel={pieceLabels?.sizesLabel ?? "—"}
                      barcodeRows={listingVariants}
                      colorsLabel={pieceLabels?.colorsLabel ?? "—"}
                      stockLabel={publicStock.label}
                      salePrice={listing.display_price ?? stock?.price ?? product?.default_sale_price ?? null}
                      orgId={orgId!}
                      sections={sections}
                      productSections={productSections}
                      onChanged={onChanged}
                      dragDisabled={!!sectionFilter}
                      show={show}
                      picked={picked.has(id)}
                      onPickedChange={(on) => togglePicked(id, on)}
                    />
                  );
                })}
                {filtering && pageIds.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={16} className="px-3 py-10 text-center text-sm text-muted-foreground">
                      {sectionFilter && (stockFilter === "all" || variantsQuery.data)
                        ? "No published product matches these filters."
                        : variantsQuery.data
                        ? stockFilter === "in_stock"
                          ? "No published product has stock."
                          : "Every published product has stock."
                        : "Loading stock…"}
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </SortableContext>
        </DndContext>
      </InsightsPanel>
    </div>
  );
}

/** Barcodes wrap inside a fixed width instead of stretching the table. */
const EMPTY_BARCODE_ROWS: VariantRow[] = [];

function SortableListingRow({
  listing,
  product,
  categoryLabel,
  sizesLabel,
  barcodeRows,
  colorsLabel,
  stockLabel,
  salePrice,
  orgId,
  sections,
  productSections,
  onChanged,
  dragDisabled = false,
  picked = false,
  onPickedChange,
  show = () => true,
}: {
  listing: WebsiteProduct;
  product?: CatalogProduct;
  categoryLabel: string;
  sizesLabel: string;
  /** Size lines of this listing, for the Barcodes window. */
  barcodeRows: VariantRow[];
  colorsLabel: string;
  stockLabel: string;
  salePrice: number | null;
  orgId: string;
  sections: ReturnType<typeof activeWebsiteSections>;
  productSections: Record<string, string>;
  onChanged: () => void;
  /** Rows cannot be dragged while the stock filter hides some of them. */
  dragDisabled?: boolean;
  /** Ticked for the bulk "Move to section" bar. */
  picked?: boolean;
  onPickedChange?: (picked: boolean) => void;
  /** Columns the owner chose to show (Columns button). */
  show?: (key: string) => boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: listing.id, disabled: dragDisabled });
  const style = { transform: CSS.Transform.toString(transform), transition };
  const [price, setPrice] = useState(listing.display_price != null ? String(listing.display_price) : "");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [photosOpen, setPhotosOpen] = useState(false);
  const [savingDetails, setSavingDetails] = useState(false);

  useEffect(() => {
    setPrice(listing.display_price != null ? String(listing.display_price) : "");
  }, [listing.display_price]);

  const saveDetails = async (values: WebsiteProductDetailsValues) => {
    const parsed = values.price === "" ? null : Number(values.price);
    if (parsed != null && !Number.isFinite(parsed)) {
      toast.error("Enter a valid price");
      return;
    }
    setSavingDetails(true);
    const { error } = await websiteFrom("website_products")
      .update({ display_name: values.display_name, description: values.description, display_price: parsed })
      .eq("id", listing.id)
      .eq("organization_id", orgId);
    setSavingDetails(false);
    if (error) {
      toast.error(
        isMissingWebsiteDetailsColumns(error.message)
          ? "Website name and description need a database update first. Ask your admin to run the website details SQL."
          : error.message,
      );
      return;
    }
    toast.success("Website details saved");
    setDetailsOpen(false);
    onChanged();
  };

  const savePrice = async () => {
    const parsed = price.trim() === "" ? null : Number(price);
    if (parsed != null && !Number.isFinite(parsed)) {
      toast.error("Enter a valid price");
      return;
    }
    const { error } = await websiteFrom("website_products")
      .update({ display_price: parsed })
      .eq("id", listing.id)
      .eq("organization_id", orgId);
    if (error) toast.error(error.message);
    else {
      toast.success("Display price saved");
      onChanged();
    }
  };

  const saveSection = async (section_id: string) => {
    const section = sections.find((s) => s.id === section_id);
    const { error } = await websiteFrom("website_products")
      .update({ section_id: section_id || null })
      .eq("id", listing.id)
      .eq("organization_id", orgId);
    if (error && !isMissingWebsiteSectionsSchema(error.message)) {
      toast.error(error.message);
      return;
    }
    if (section) {
      try {
        await saveProductSectionAssignment(orgId, listing.product_id, section.slug);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not save section");
        return;
      }
    }
    toast.success("Section saved");
    onChanged();
  };

  const toggleActive = async (is_active: boolean) => {
    const { error } = await websiteFrom("website_products")
      .update({ is_active })
      .eq("id", listing.id)
      .eq("organization_id", orgId);
    if (error) toast.error(error.message);
    else onChanged();
  };

  const remove = async () => {
    const { error } = await websiteFrom("website_products")
      .delete()
      .eq("id", listing.id)
      .eq("organization_id", orgId);
    if (error) toast.error(error.message);
    else {
      toast.success("Removed from store");
      onChanged();
    }
  };

  const thumbUrl = listing.photo_urls?.[0] || product?.image_url || "";
  const photoCount = (listing.photo_urls || []).length;

  return (
    <TableRow data-testid="website-catalogue-row" ref={setNodeRef} style={style} className={INSIGHTS_BODY_ROW}>
      <TableCell className={cn(INSIGHTS_BODY_CELL, "w-8 px-2")}>
        <input
          type="checkbox"
          className="h-4 w-4"
          aria-label="Select product"
          checked={picked}
          onChange={(e) => onPickedChange?.(e.target.checked)}
        />
      </TableCell>
      <TableCell className={cn(INSIGHTS_BODY_CELL, "w-10")}>
        <button
          type="button"
          className="cursor-grab text-slate-400 hover:text-slate-600"
          aria-label="Drag to reorder"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="h-4 w-4" />
        </button>
      </TableCell>
      {show("photo") ? (
        <TableCell className={INSIGHTS_BODY_CELL}>
          <button
            type="button"
            className="block h-9 w-9 overflow-hidden rounded-md border border-slate-200 bg-slate-100"
            title="Add or replace photos"
            aria-label="Add or replace photos"
            onClick={() => setPhotosOpen(true)}
          >
            {thumbUrl ? <img src={thumbUrl} alt="" className="h-full w-full object-cover" /> : null}
          </button>
        </TableCell>
      ) : null}
      <TableCell className={cn(INSIGHTS_BODY_CELL, "min-w-[10rem]")}>
        <div className="font-semibold text-slate-900">{product?.product_name || listing.product_id}</div>
        {listing.display_name || listing.description ? (
          <div className="max-w-[16rem] truncate text-xs text-emerald-700">
            {listing.display_name || "Description added"}
          </div>
        ) : null}
      </TableCell>
      {show("category") ? <TableCell className={cn(INSIGHTS_BODY_CELL, "text-slate-600")}>{categoryLabel}</TableCell> : null}
      {show("brand") ? <TableCell className={cn(INSIGHTS_BODY_CELL, "text-slate-600")}>{product?.brand || "—"}</TableCell> : null}
      {show("size") ? <TableCell className={cn(INSIGHTS_BODY_CELL, "text-slate-600 text-sm")}>{sizesLabel}</TableCell> : null}
      {show("barcode") ? (
        <TableCell className={INSIGHTS_BODY_CELL}>
          <WebsiteBarcodesButton productName={product?.product_name || "Product"} rows={barcodeRows} />
        </TableCell>
      ) : null}
      {show("colour") ? <TableCell className={cn(INSIGHTS_BODY_CELL, "text-slate-600 text-sm")}>{colorsLabel}</TableCell> : null}
      {show("section") ? (
      <TableCell className={INSIGHTS_BODY_CELL}>
        {sections.length > 0 ? (
          <WebsiteSectionSelect
            sections={sections}
            value={sectionIdForProduct(listing.product_id, listing.section_id, sections, productSections)}
            onChange={(id) => void saveSection(id)}
          />
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        )}
      </TableCell>
      ) : null}
      {show("stock") ? (
        <TableCell className={cn(INSIGHTS_BODY_CELL, "whitespace-nowrap", stockLabel === "Out of Stock" ? "text-rose-700" : "text-slate-600")}>
          {stockLabel}
        </TableCell>
      ) : null}
      {show("price") ? (
        <TableCell className={INSIGHTS_BODY_CELL_NUM}>
          <Input
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            onBlur={savePrice}
            placeholder={salePrice != null ? String(salePrice) : "Price"}
            className="h-8 w-24 font-mono text-sm tabular-nums border-slate-200 bg-white ml-auto"
          />
        </TableCell>
      ) : null}
      <TableCell className={cn(INSIGHTS_BODY_CELL, show("details") ? "" : "hidden")}>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 px-2 text-xs"
          onClick={() => setDetailsOpen(true)}
        >
          <Pencil className="mr-1 h-3.5 w-3.5" />
          Edit
        </Button>
        {detailsOpen ? (
          <WebsiteProductDetailsDialog
            open
            onOpenChange={setDetailsOpen}
            erpName={product?.product_name || "Product"}
            erpPriceLabel={formatStorefrontPrice(product?.default_sale_price ?? null) || undefined}
            initial={{
              display_name: listing.display_name ?? null,
              description: listing.description ?? null,
              price: listing.display_price != null ? String(listing.display_price) : "",
            }}
            saving={savingDetails}
            onSave={(values) => void saveDetails(values)}
          />
        ) : null}
      </TableCell>
      <TableCell className={cn(INSIGHTS_BODY_CELL, show("photos") ? "" : "hidden")}>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 px-2 text-xs whitespace-nowrap"
          onClick={() => setPhotosOpen(true)}
        >
          <ImagePlus className="mr-1 h-3.5 w-3.5" />
          Photos{photoCount > 0 ? ` (${photoCount})` : ""}
        </Button>
        {photosOpen ? (
          <WebsiteProductPhotosDialog
            open
            onOpenChange={setPhotosOpen}
            orgId={orgId}
            listingId={listing.id}
            productName={listing.display_name || product?.product_name || "Product"}
            photoUrls={listing.photo_urls || []}
            onChanged={onChanged}
          />
        ) : null}
      </TableCell>
      {show("active") ? (
      <TableCell className={INSIGHTS_BODY_CELL}>
        <div className="flex items-center gap-2">
          <Switch
            checked={listing.is_active}
            onCheckedChange={toggleActive}
            aria-label={listing.is_active ? "Shown on the store" : "Not on the store yet"}
          />
          {listing.is_active ? null : (
            <span className="whitespace-nowrap rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
              Not live
            </span>
          )}
        </div>
      </TableCell>
      ) : null}
      <TableCell className={INSIGHTS_BODY_CELL}>
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={remove}>
          <Trash2 className="h-4 w-4 text-destructive" />
        </Button>
      </TableCell>
    </TableRow>
  );
}

type InboxKind = EnquiryKind | "payment";

const ENQUIRY_KIND_FILTERS: Array<{ id: InboxKind | "all"; label: string }> = [
  { id: "all", label: "All types" },
  { id: "enquiry", label: "Enquiries" },
  { id: "reserve", label: "Reserve & try" },
  { id: "restock", label: "Waiting for stock" },
  { id: "payment", label: "Payment not completed" },
];

/** Website orders not paid online sit here (as New) until paid, moved to Order Book or closed. */
function inboxKindOf(row: WebsiteEnquiry): InboxKind {
  return isUnpaidWebsiteOrder(row) ? "payment" : enquiryKindOf(row);
}
function inboxStatusOf(row: WebsiteEnquiry): WebsiteEnquiryStatus {
  return isUnpaidWebsiteOrder(row) ? "new" : row.status;
}

const ENQUIRY_NOTE_TONE: Record<"amber" | "slate" | "emerald" | "sky", string> = {
  amber: "bg-amber-50 text-amber-800",
  slate: "bg-slate-100 text-slate-600",
  emerald: "bg-emerald-50 text-emerald-800",
  sky: "bg-sky-50 text-sky-800",
};

function EnquiryInbox({ orgId, orgSlug, shopName }: { orgId?: string; orgSlug: string; shopName: string }) {
  const queryClient = useQueryClient();
  const { orgNavigate } = useOrgNavigation();
  const [statusFilter, setStatusFilter] = useState<WebsiteEnquiryStatus | "all">("all");
  const [kindFilter, setKindFilter] = useState<InboxKind | "all">("all");
  const [toDelete, setToDelete] = useState<WebsiteEnquiry | null>(null);
  const [deleting, setDeleting] = useState(false);

  const enquiriesQuery = useQuery({
    // All statuses in one read: the tiles show a count for each (Tausif, 22 Dec 2026).
    queryKey: ["website_enquiries", orgId, "inbox"],
    enabled: !!orgId,
    staleTime: STALE_LIVE,
    queryFn: async () => {
      const { data, error } = await websiteFrom("website_enquiries")
        .select("*")
        .eq("organization_id", orgId!)
        .order("created_at", { ascending: false })
        .limit(300);
      if (error) throw error;
      return (data || []) as WebsiteEnquiry[];
    },
  });

  const allRows = coerceToArray<WebsiteEnquiry>(enquiriesQuery.data);
  const notOrders = allRows.filter((row) => !isWebsiteOrder(row) || isUnpaidWebsiteOrder(row));
  const ofKind = kindFilter === "all" ? notOrders : notOrders.filter((row) => inboxKindOf(row) === kindFilter);
  const rows = statusFilter === "all" ? ofKind : ofKind.filter((row) => inboxStatusOf(row) === statusFilter);
  const statusCount = (s: WebsiteEnquiryStatus | "all") =>
    s === "all" ? ofKind.length : ofKind.filter((r) => inboxStatusOf(r) === s).length;
  // "Tell me when it's back" rows: the size's stock now, to say when the customer can be told.
  const waitingVariantIds = [
    ...new Set(
      allRows
        .filter((row) => enquiryKindOf(row) === "restock" && row.status === "new" && row.variant_id)
        .map((row) => row.variant_id as string),
    ),
  ];
  const waitingStockQuery = useQuery({
    queryKey: ["website_enquiry_waiting_stock", orgId, waitingVariantIds.join(",")],
    enabled: !!orgId && waitingVariantIds.length > 0,
    staleTime: STALE_LIVE,
    queryFn: async () => {
      const found = await fetchInIdBatches<{ id: string; stock_qty: number | null }>(waitingVariantIds, (batch) =>
        supabase
          .from("product_variants")
          .select("id, stock_qty")
          .eq("organization_id", orgId!)
          .in("id", batch)
          .is("deleted_at", null)
          .order("id"),
      );
      return Object.fromEntries(found.map((v) => [v.id, Number(v.stock_qty ?? 0)]));
    },
  });
  const productIds = [...new Set(rows.map((e) => e.product_id).filter(Boolean))] as string[];
  const bookedVariantIds = [
    ...new Set(rows.flatMap((row) => bookedVariantIdsFromMessage(row.message))),
  ];
  const namesQuery = useQuery({
    queryKey: ["website_enquiry_products", orgId, productIds.join(",")],
    enabled: !!orgId && productIds.length > 0,
    staleTime: STALE_FREQUENT,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select("id, product_name")
        .eq("organization_id", orgId!)
        .in("id", productIds);
      if (error) throw error;
      return Object.fromEntries((data || []).map((p) => [p.id, p.product_name]));
    },
  });

  const piecesQuery = useQuery({
    queryKey: ["website_enquiry_pieces", orgId, productIds.join(","), bookedVariantIds.join(",")],
    enabled: !!orgId && (productIds.length > 0 || bookedVariantIds.length > 0),
    staleTime: STALE_FREQUENT,
    queryFn: async () => {
      const collected: VariantSizeColor[] = [];
      const seen = new Set<string>();
      const push = (chunk: VariantSizeColor[]) => {
        for (const row of chunk) {
          const key = row.id || `${row.product_id}:${row.size}:${row.barcode}`;
          if (seen.has(key)) continue;
          seen.add(key);
          collected.push(row);
        }
      };
      for (let i = 0; i < productIds.length; i += 100) {
        const { data, error } = await supabase
          .from("product_variants")
          .select("id, product_id, size, color, barcode")
          .eq("organization_id", orgId!)
          .in("product_id", productIds.slice(i, i + 100))
          .is("deleted_at", null);
        if (error) throw error;
        push((data || []) as VariantSizeColor[]);
      }
      for (let i = 0; i < bookedVariantIds.length; i += 100) {
        const { data, error } = await supabase
          .from("product_variants")
          .select("id, product_id, size, color, barcode")
          .eq("organization_id", orgId!)
          .in("id", bookedVariantIds.slice(i, i + 100))
          .is("deleted_at", null);
        if (error) throw error;
        push((data || []) as VariantSizeColor[]);
      }
      return collected;
    },
  });

  const setStatus = async (id: string, status: WebsiteEnquiryStatus) => {
    const { error } = await websiteFrom("website_enquiries")
      .update({ status })
      .eq("id", id)
      .eq("organization_id", orgId!);
    if (error) toast.error(error.message);
    else {
      toast.success("Enquiry updated");
      void queryClient.invalidateQueries({ queryKey: ["website_enquiries", orgId] });
    }
  };

  const deleteEnquiry = async (row: WebsiteEnquiry) => {
    setDeleting(true);
    const { data, error } = await websiteFrom("website_enquiries")
      .delete()
      .eq("id", row.id)
      .eq("organization_id", orgId!)
      .select("id");
    setDeleting(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    if (!data || (data as unknown[]).length === 0) {
      // RLS hides the row from delete: no SQL yet, or this login is not admin/manager.
      toast.error("Could not delete. Only admin or manager logins can delete enquiries.");
      return;
    }
    toast.success("Enquiry deleted");
    setToDelete(null);
    // Same key head as the Enquiries tab count and the side menu badge, so both refresh.
    void queryClient.invalidateQueries({ queryKey: ["website_enquiries", orgId] });
  };

  return (
    <div className={cn(INSIGHTS_TAB_SHELL, "gap-[6px]")}>
        <div className={dashboardStatGridClass(5)} role="tablist" aria-label="Enquiry status">
          {ENQUIRY_TILES.map(({ id, label, hint, tone, icon }) => (
            <DashboardStatTile
              key={id}
              label={label}
              value={statusCount(id)}
              hint={hint}
              icon={icon}
              tone={tone}
              active={statusFilter === id}
              onClick={() => setStatusFilter(id)}
              data-testid={`website-enquiry-filter-${id}`}
            />
          ))}
        </div>

        <div className="flex flex-1 min-h-0 flex-col">
          <InsightsPanel
            title="Customer enquiries"
            subtitle="Enquiries, pieces reserved to try in store, and customers waiting for a size to come back"
            className="flex-1 min-h-0"
            toolbar={
          <select
            aria-label="Type of request"
            className="ml-auto h-9 rounded-md border border-slate-200 bg-white px-2 text-[14px]"
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value as InboxKind | "all")}
          >
            {ENQUIRY_KIND_FILTERS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
            }
            footer={
              <span className="text-[13px] text-slate-600">
                {rows.length} enquir{rows.length === 1 ? "y" : "ies"}
                {statusFilter !== "all" ? ` · ${statusFilter}` : ""}
              </span>
            }
          >
            <Table className="w-full min-w-max erp-desktop-table">
              <InsightsTableHeader>
                <InsightsStaticTh label="Customer" />
                <InsightsStaticTh label="Product" />
                <InsightsStaticTh label="Size" />
                <InsightsStaticTh label="Barcode" />
                <InsightsStaticTh label="Message" />
                <InsightsStaticTh label="Status" />
                <InsightsStaticTh label="When" />
                <InsightsStaticTh label="" className="w-10" />
              </InsightsTableHeader>
              <TableBody>
                {rows.map((row) => {
                  const pieces = enquiryDisplayPieces(row, piecesQuery.data ?? []);
                  const message = enquiryMessageForDisplay(row.message);
                  const productName = (row.product_id && lookupMap<string>(namesQuery.data, row.product_id)) || "";
                  const stockNow = row.variant_id ? lookupMap<number>(waitingStockQuery.data, row.variant_id) : undefined;
                  const note = enquiryKindNote(row, stockNow);
                  const backInStock = note?.tone === "emerald";
                  const unpaid = isUnpaidWebsiteOrder(row);
                  return (
                  <TableRow key={row.id} className={cn(INSIGHTS_BODY_ROW, "align-top")}>
                    <TableCell className={cn(INSIGHTS_BODY_CELL, "!align-top")}>
                      <div className="text-[15px] font-bold text-slate-900">{row.customer_name}</div>
                      {note ? (
                        <div
                          className={cn(
                            "mt-1 inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold",
                            ENQUIRY_NOTE_TONE[note.tone],
                          )}
                        >
                          {note.text}
                        </div>
                      ) : null}
                      {backInStock ? (
                        <div>
                          <a
                            className="mt-1 inline-flex h-7 items-center rounded-md bg-emerald-600 px-2 text-xs font-semibold text-white"
                            href={whatsappShareUrl(
                              restockMessage({
                                customerName: row.customer_name,
                                productName: productName || "The product you asked about",
                                size: row.size,
                                shopName,
                                productUrl: row.product_id && orgSlug ? storefrontProductUrl(orgSlug, row.product_id) : null,
                              }),
                              row.customer_phone,
                            )}
                            target="_blank"
                            rel="noreferrer"
                            // Sending the message is the follow-up: the row leaves the waiting list.
                            onClick={() => void setStatus(row.id, "contacted")}
                          >
                            <MessageCircle className="mr-1 h-3 w-3" />
                            Tell on WhatsApp: back in stock
                          </a>
                        </div>
                      ) : null}
                      <div className="mt-1 flex flex-wrap gap-2">
                        <a className="inline-flex items-center text-[13px] font-medium text-blue-700" href={`tel:${row.customer_phone}`}>
                          <Phone className="mr-1 h-3 w-3" />
                          {row.customer_phone}
                        </a>
                        <a
                          className="inline-flex items-center text-[13px] font-medium text-emerald-700"
                          href={whatsappShareUrl(`Hi ${row.customer_name}`, row.customer_phone)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <MessageCircle className="mr-1 h-3 w-3" />
                          WhatsApp
                        </a>
                      </div>
                      {unpaid ? null : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="mt-2 h-7 px-2 text-xs"
                        title="Open POS with this customer and the booked pieces, so the bill shows in their app and earns points"
                        onClick={() => orgNavigate(`/pos-sales?${POS_WEBSITE_ENQUIRY_PARAM}=${row.id}`)}
                      >
                        <Receipt className="mr-1 h-3 w-3" />
                        Make bill
                      </Button>
                      )}
                    </TableCell>
                    <TableCell className={cn(INSIGHTS_BODY_CELL, "font-semibold text-slate-900")}>
                      {(row.product_id && lookupMap<string>(namesQuery.data, row.product_id)) || "—"}
                    </TableCell>
                    <TableCell className={cn(INSIGHTS_BODY_CELL, "text-slate-700 text-[14px]")}>
                      {pieces.sizesLabel}
                    </TableCell>
                    <TableCell className={INSIGHTS_BODY_CELL}>
                      {/* Same Barcodes button + window as Add products to store, not a long "size · barcode" line. */}
                      <WebsiteBarcodesButton
                        productName={productName || "Product"}
                        rows={pieces.rows}
                        showStock={false}
                      />
                    </TableCell>
                    <TableCell className={cn(INSIGHTS_BODY_CELL, "max-w-xs text-slate-600")}>
                      {message || "—"}
                    </TableCell>
                    <TableCell className={INSIGHTS_BODY_CELL}>
                      {unpaid ? (
                        <div className="flex flex-col items-start gap-1.5">
                          <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[13px] font-bold text-amber-800 ring-1 ring-inset ring-amber-200">
                            Not paid
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs"
                            title="The customer will pay another way: show it in Order Book as Booked"
                            onClick={() => void setStatus(row.id, "new")}
                          >
                            Move to Order Book
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs text-red-700"
                            onClick={() => void setStatus(row.id, "closed")}
                          >
                            Close
                          </Button>
                        </div>
                      ) : (
                      <select
                        aria-label="Enquiry status"
                        className={cn(
                          "h-8 rounded-full border-0 px-2.5 text-[13px] font-bold ring-1 ring-inset",
                          ENQUIRY_STATUS_PILL[row.status] ?? ENQUIRY_STATUS_PILL.new,
                        )}
                        value={row.status}
                        onChange={(e) => setStatus(row.id, e.target.value as WebsiteEnquiryStatus)}
                      >
                        {ENQUIRY_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s[0].toUpperCase() + s.slice(1)}
                          </option>
                        ))}
                      </select>
                      )}
                    </TableCell>
                    <TableCell className={cn(INSIGHTS_BODY_CELL, "text-[13px] text-slate-600 whitespace-nowrap tabular-nums")}>
                      {formatDateTimeDMY(row.created_at)}
                    </TableCell>
                    <TableCell className={INSIGHTS_BODY_CELL}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        title="Delete this enquiry"
                        aria-label={`Delete enquiry from ${row.customer_name}`}
                        data-testid="website-enquiry-delete"
                        onClick={() => setToDelete(row)}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </TableCell>
                  </TableRow>
                  );
                })}
                {rows.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={8} className="text-center text-[15px] text-muted-foreground">
                      <div className="px-3 py-10">{enquiriesQuery.isLoading ? "Loading…" : "No enquiries yet."}</div>
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </InsightsPanel>
        </div>
      <AlertDialog open={!!toDelete} onOpenChange={(open) => (!open && !deleting ? setToDelete(null) : undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this enquiry?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete
                ? `${toDelete.customer_name} (${toDelete.customer_phone}) will be removed from the list. This cannot be undone.`
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                if (toDelete) void deleteEnquiry(toDelete);
              }}
            >
              {deleting ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
