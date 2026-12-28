import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useSettings } from "@/hooks/useSettings";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { useSizeGroups } from "@/lib/data/sizeGroups";
import { isNativeApp, saveFileNative, shareFilesNative } from "@/lib/nativeFiles";
import { fetchProductImageMap } from "@/lib/productImages";
import { STALE_FREQUENT } from "@/lib/queryStaleTimes";
import { whatsappShareUrl } from "@/lib/storefrontShare";
import {
  buildCatalogueItems,
  buildProductCataloguePdf,
  catalogueFileName,
  sortCatalogueItems,
  type CatalogueSort,
  type CatalogueLayout,
  catalogueDepartmentValues,
  catalogueSearchOptions,
  catalogueStockCounts,
  splitCatalogueParts,
  type CatalogueProduct,
  type CatalogueStockFilter,
  type CatalogueVariant,
  type CataloguePriceMode,
} from "@/lib/productCatalogue";

/**
 * Product Catalogue data and sending, shared by the office page (Reports → Product Catalogue)
 * and the Field Sales app's Catalogue screen: pick products (brand / category / search, stock,
 * with photo), then download the A4 PDF or send it on WhatsApp.
 */

/** Products read for one view (the server answers at most 1,000 rows per request). */
export const CATALOGUE_MAX_PRODUCTS = 1000;
/** Gallery rows scanned to find products whose only photo is in the gallery. */
const MAX_GALLERY_ROWS = 5000;
const PRODUCT_COLUMNS = "id, product_name, brand, category, style, color, image_url, default_sale_price";
/**
 * Articles in one PDF: every photo is loaded into the file, so a phone makes at most this many at
 * a time (about 27 pages). A bigger selection is made as several PDFs (Part 1 of 4 …).
 */
export const CATALOGUE_MAX_IN_PDF = 240;
/** Products a user can tick in the search list at one time (one request reads them all). */
export const CATALOGUE_MAX_PICKED = 100;

/** Stands for "no size group" when a ticked group is gone; no product has this id. */
const NO_SIZE_GROUP = "00000000-0000-0000-0000-000000000000";

/** Photos per PDF page last picked in this browser (9 by default, or 4 big). */
const CATALOGUE_LAYOUT_KEY = "ezzy.catalogue.pdfLayout";
function readCatalogueLayout(): CatalogueLayout {
  try {
    return localStorage.getItem(CATALOGUE_LAYOUT_KEY) === "2x2" ? "2x2" : "3x3";
  } catch {
    return "3x3";
  }
}

/** A product name in the search list: tick it to put that article in the catalogue. */
export type CataloguePickOption = { name: string; brand: string; category: string; hasPhoto: boolean };

/** Products that have a gallery photo (first MAX_GALLERY_ROWS rows). The gallery is optional. */
async function fetchGalleryProductIds(orgId: string): Promise<string[]> {
  const ids = new Set<string>();
  try {
    for (let from = 0; from < MAX_GALLERY_ROWS; from += 1000) {
      const { data, error } = await supabase
        .from("product_images")
        .select("id, product_id")
        .eq("organization_id", orgId)
        .order("id")
        .range(from, from + 999);
      if (error) break;
      for (const row of data ?? []) if (row.product_id) ids.add(row.product_id);
      if (!data || data.length < 1000) break;
    }
  } catch {
    /* no gallery table: main photos only */
  }
  return [...ids];
}

/** Save a PDF on this device (download link). */
function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function useProductCatalogue({
  noSalePrice = false,
  customerPhone = "",
  onShared,
}: {
  noSalePrice?: boolean;
  /** Leads app: the customer the catalogue is for. */
  customerPhone?: string;
  /** After the catalogue went to the share screen or the customer's chat, with the number of products. */
  onShared?: (products: number) => void;
} = {}) {
  const { currentOrganization } = useOrganization();
  const orgId = currentOrganization?.id;
  const { data: settings } = useSettings();
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  // Several brands / categories may be ticked; none ticked = all.
  const [brands, setBrands] = useState<string[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  // Departments ticked (Gents / Ladies / Kids …, the product's Style field), by shown name; none = all.
  const [departments, setDepartments] = useState<string[]>([]);
  // Size groups ticked, by name (none ticked = all).
  const [sizeGroups, setSizeGroups] = useState<string[]>([]);
  // Products ticked in the search list (by name, one card per article). While any are ticked the
  // catalogue is exactly those, whatever the search, brand or category.
  const [picked, setPicked] = useState<string[]>([]);
  // Opens on products that have a photo and stock in hand: what a customer can be shown and sold.
  const [stockFilter, setStockFilter] = useState<CatalogueStockFilter>("in");
  const [onlyWithPhoto, setOnlyWithPhoto] = useState(true);
  // Name A→Z by default. Z→A also reads the server's list from the end, so the first
  // CATALOGUE_MAX_PRODUCTS of a big shop are the right ones.
  const [sort, setSort] = useState<CatalogueSort>("name-asc");
  const nameAscending = sort !== "name-desc";
  const [showSizes, setShowSizes] = useState(true);
  const [showStock, setShowStock] = useState(false);
  // MRP by default (Dec 2026: "product catalog default set on MRP").
  const [priceMode, setPriceMode] = useState<CataloguePriceMode>("mrp");
  const sortByMrp = noSalePrice || priceMode === "mrp";
  const [title, setTitle] = useState("Product Catalogue");
  const [layout, setLayoutState] = useState<CatalogueLayout>(readCatalogueLayout);
  const setLayout = (v: CatalogueLayout) => {
    setLayoutState(v);
    try {
      localStorage.setItem(CATALOGUE_LAYOUT_KEY, v);
    } catch {
      /* private window: the choice lasts until the page closes */
    }
  };
  const [phone, setPhone] = useState(customerPhone);
  const [deselected, setDeselected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<"" | "download" | "share" | "preview">("");

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(search.trim()), 350);
    return () => window.clearTimeout(t);
  }, [search]);

  // Brand / category / department choices (names only).
  const { data: options } = useQuery({
    queryKey: ["catalogue-options", orgId, "dept"],
    enabled: !!orgId,
    staleTime: STALE_FREQUENT,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select("brand, category, style")
        .eq("organization_id", orgId!)
        .eq("status", "active")
        .is("deleted_at", null)
        .limit(5000);
      if (error) throw error;
      const brands = [...new Set((data ?? []).map((r) => (r.brand || "").trim()).filter(Boolean))].sort();
      const categories = [...new Set((data ?? []).map((r) => (r.category || "").trim()).filter(Boolean))].sort();
      const departmentValues = catalogueDepartmentValues((data ?? []).map((r) => r.style));
      return { brands, categories, departments: Object.keys(departmentValues).sort(), departmentValues };
    },
  });

  // The shop's size groups (Settings → Product), shared cache with every other screen.
  const { data: sizeGroupRows } = useSizeGroups(orgId);
  const sizeGroupNames = useMemo(
    () => [...new Set((sizeGroupRows ?? []).map((g) => (g.group_name || "").trim()).filter(Boolean))].sort(),
    [sizeGroupRows],
  );
  // The ticked groups' ids. A shop has a few dozen size groups at most, so one `in` filter is fine.
  const sizeGroupFilter = useMemo(() => {
    if (sizeGroups.length === 0) return [] as string[];
    const want = new Set(sizeGroups);
    const ids = (sizeGroupRows ?? []).filter((g) => want.has((g.group_name || "").trim())).map((g) => g.id).sort();
    // A ticked group that no longer exists matches no product (not every product).
    return ids.length > 0 ? ids : [NO_SIZE_GROUP];
  }, [sizeGroups, sizeGroupRows]);
  // The stored spellings of the ticked departments ("GENTS", "Gents " …), for one `in` filter.
  const departmentFilter = useMemo(
    () => departments.flatMap((d) => options?.departmentValues[d] ?? [d]).sort(),
    [departments, options],
  );
  // Ticked groups while the list is still loading: wait rather than show every product.
  const sizeGroupsReady = sizeGroups.length === 0 || sizeGroupRows !== undefined;

  // Names matching the search, for the tick list under the search box (brand / category ticks apply).
  const { data: pickOptions, isFetching: pickOptionsLoading } = useQuery({
    queryKey: ["catalogue-pick-options", orgId, debounced, brands, categories, departmentFilter, sizeGroupFilter],
    enabled: !!orgId && debounced.length > 0 && sizeGroupsReady,
    staleTime: STALE_FREQUENT,
    queryFn: async (): Promise<CataloguePickOption[]> => {
      const t = debounced.replace(/[%,()]/g, " ");
      let q = supabase
        .from("products")
        .select("product_name, brand, category, image_url")
        .eq("organization_id", orgId!)
        .eq("status", "active")
        .is("deleted_at", null)
        .neq("product_type", "service")
        .or(`product_name.ilike.${pgFilterValue(`%${t}%`)},brand.ilike.${pgFilterValue(`%${t}%`)},category.ilike.${pgFilterValue(`%${t}%`)},style.ilike.${pgFilterValue(`%${t}%`)}`);
      if (brands.length > 0) q = q.in("brand", brands);
      if (categories.length > 0) q = q.in("category", categories);
      if (departmentFilter.length > 0) q = q.in("style", departmentFilter);
      if (sizeGroupFilter.length > 0) q = q.in("size_group_id", sizeGroupFilter);
      const { data: rows, error } = await q.order("product_name").limit(300);
      if (error) throw error;
      return catalogueSearchOptions(rows ?? [], 60);
    },
  });

  const { data, isFetching } = useQuery({
    queryKey: ["catalogue-products", orgId, picked.length > 0 ? "" : debounced, picked.length > 0 ? [] : brands, picked.length > 0 ? [] : categories, picked.length > 0 ? [] : departmentFilter, picked.length > 0 ? [] : sizeGroupFilter, picked, onlyWithPhoto, nameAscending],
    enabled: !!orgId && (picked.length > 0 || sizeGroupsReady),
    staleTime: STALE_FREQUENT,
    queryFn: async () => {
      const filtered = () => {
        let q = supabase
          .from("products")
          .select(PRODUCT_COLUMNS)
          .eq("organization_id", orgId!)
          .eq("status", "active")
          .is("deleted_at", null)
          .neq("product_type", "service");
        if (picked.length > 0) return q.in("product_name", picked);
        if (brands.length > 0) q = q.in("brand", brands);
        if (categories.length > 0) q = q.in("category", categories);
        if (departmentFilter.length > 0) q = q.in("style", departmentFilter);
        if (sizeGroupFilter.length > 0) q = q.in("size_group_id", sizeGroupFilter);
        if (debounced) {
          const t = debounced.replace(/[%,()]/g, " ");
          q = q.or(`product_name.ilike.${pgFilterValue(`%${t}%`)},brand.ilike.${pgFilterValue(`%${t}%`)},category.ilike.${pgFilterValue(`%${t}%`)},style.ilike.${pgFilterValue(`%${t}%`)}`);
        }
        return q;
      };

      let list: CatalogueProduct[];
      let capped = false;
      if (onlyWithPhoto) {
        // Ask the server for the products that have a photo. Reading the first products by name
        // and dropping the ones without a photo showed little or nothing in a shop with
        // thousands of products and photos on a few of them.
        const { data: main, error } = await filtered()
          .not("image_url", "is", null)
          .neq("image_url", "")
          .order("product_name", { ascending: nameAscending })
          .limit(CATALOGUE_MAX_PRODUCTS);
        if (error) throw error;
        list = (main ?? []) as CatalogueProduct[];
        capped = list.length >= CATALOGUE_MAX_PRODUCTS;
        // Products whose only photo is in the gallery (no main photo set).
        const have = new Set(list.map((p) => p.id));
        const galleryOnly = (await fetchGalleryProductIds(orgId!)).filter((id) => !have.has(id));
        if (galleryOnly.length > 0) {
          const extra = await fetchInIdBatches<CatalogueProduct>(galleryOnly, (batch) =>
            filtered().in("id", batch).order("id") as never,
          );
          list = [...list, ...extra].sort((a, b) => a.product_name.localeCompare(b.product_name));
        }
        // The same article saved again at another price often has no photo of its own: read
        // those rows too, so its card shows every size (one card per article, the photo of the
        // row that has one).
        const names = [...new Set(list.map((p) => p.product_name).filter(Boolean))];
        if (names.length > 0) {
          const haveIds = new Set(list.map((p) => p.id));
          const siblings = await fetchInIdBatches<CatalogueProduct>(
            names,
            (batch) => filtered().in("product_name", batch).order("id") as never,
            { size: 80 },
          );
          const extra = siblings.filter((p) => !haveIds.has(p.id));
          if (extra.length > 0) {
            list = [...list, ...extra].sort((a, b) => a.product_name.localeCompare(b.product_name));
          }
        }
      } else {
        const { data: products, error } = await filtered().order("product_name", { ascending: nameAscending }).limit(CATALOGUE_MAX_PRODUCTS);
        if (error) throw error;
        list = (products ?? []) as CatalogueProduct[];
        capped = list.length >= CATALOGUE_MAX_PRODUCTS;
      }

      const productIds = list.map((p) => p.id);
      const [variants, images] = await Promise.all([
        fetchInIdBatches<CatalogueVariant & { id: string }>(productIds, (batch) =>
          supabase
            .from("product_variants")
            .select("id, product_id, size, color, stock_qty, sale_price, mrp")
            .eq("organization_id", orgId!)
            .is("deleted_at", null)
            .in("product_id", batch)
            .order("id") as never,
        ),
        // Products with no main photo may still have one in the gallery.
        fetchProductImageMap(orgId!, list.filter((p) => !p.image_url).map((p) => p.id)),
      ]);
      return { products: list, variants, images: Object.fromEntries(images) as Record<string, string>, capped };
    },
  });

  const items = useMemo(
    () =>
      data
        ? sortCatalogueItems(
            buildCatalogueItems(data.products, data.variants, {
              stock: stockFilter,
              onlyWithPhoto,
              images: new Map(Object.entries(data.images)),
            }),
            sort,
            sortByMrp,
          )
        : [],
    [data, stockFilter, onlyWithPhoto, sort, sortByMrp],
  );
  const stockCounts = useMemo(
    () =>
      data
        ? catalogueStockCounts(data.products, data.variants, {
            onlyWithPhoto,
            images: new Map(Object.entries(data.images)),
          })
        : null,
    [data, onlyWithPhoto],
  );
  const selected = items.filter((i) => !deselected.has(i.id));

  const shop = {
    name: (settings as { business_name?: string } | undefined)?.business_name || currentOrganization?.name || "",
    phone: (settings as { mobile_number?: string } | undefined)?.mobile_number || "",
    address: (settings as { address?: string } | undefined)?.address || "",
    logoUrl: (settings as { bill_barcode_settings?: { logo_url?: string } } | undefined)?.bill_barcode_settings?.logo_url || null,
  };
  /** PDFs the selection makes (more than CATALOGUE_MAX_IN_PDF articles → several). */
  const partCount = Math.ceil(selected.length / CATALOGUE_MAX_IN_PDF);

  /**
   * The catalogue as one PDF, or as parts of up to CATALOGUE_MAX_IN_PDF articles made one after
   * another (only one part's photos in memory at a time).
   */
  const makePdfs = async (): Promise<File[] | null> => {
    if (selected.length === 0) {
      toast.error("Select at least one product");
      return null;
    }
    const parts = splitCatalogueParts(selected, CATALOGUE_MAX_IN_PDF);
    const files: File[] = [];
    const progressId = "catalogue-parts";
    try {
      for (let i = 0; i < parts.length; i++) {
        const many = parts.length > 1;
        if (many) toast.loading(`Making catalogue part ${i + 1} of ${parts.length}…`, { id: progressId });
        const blob = await buildProductCataloguePdf(parts[i], {
          shop,
          title: many ? `${title} (${i + 1}/${parts.length})` : title,
          priceMode,
          noSale: noSalePrice,
          showSizes,
          showStock,
          layout,
        });
        const name = catalogueFileName({
          // Ticked products ignore the brand filter, so their own brands name the file.
          tickedBrands: picked.length > 0 ? [] : brands,
          itemBrands: selected.map((it) => it.brand),
          shopName: shop.name,
          part: { index: i, count: parts.length },
        });
        files.push(new File([blob], name, { type: "application/pdf" }));
      }
    } finally {
      toast.dismiss(progressId);
    }
    return files;
  };

  const download = async () => {
    setBusy("download");
    try {
      const files = await makePdfs();
      if (!files) return;
      // Android app: download links do nothing in its WebView; save to Documents/EzzyERP instead.
      if (isNativeApp()) {
        for (const f of files) await saveFileNative(f, f.name);
        return;
      }
      files.forEach((f) => saveBlob(f, f.name));
      toast.success(
        files.length > 1
          ? `Catalogue ready — ${selected.length} products in ${files.length} PDFs`
          : `Catalogue ready — ${selected.length} products`,
      );
    } catch (err) {
      // AbortError: the app already said why (e.g. an old app that cannot save files).
      if ((err as { name?: string })?.name !== "AbortError") toast.error("Could not make the catalogue PDF");
    } finally {
      setBusy("");
    }
  };

  /**
   * Phone: the share sheet with the PDF attached (pick WhatsApp). Elsewhere: save the PDF and
   * open the customer's WhatsApp chat to attach it.
   */
  const share = async () => {
    setBusy("share");
    try {
      const files = await makePdfs();
      if (!files) return;
      const text = `${title} — ${shop.name}`;
      // Android app: no browser share sheet in its WebView; Android's own share sheet (WhatsApp…).
      if (isNativeApp()) {
        await shareFilesNative(files.map((f) => ({ blob: f, name: f.name })), text);
        onShared?.(selected.length);
        return;
      }
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.canShare?.({ files })) {
        await navigator.share({ files, title: text, text });
        onShared?.(selected.length);
        return;
      }
      files.forEach((f) => saveBlob(f, f.name));
      const many = files.length > 1;
      window.open(
        whatsappShareUrl(
          `Hello, please find our ${title.toLowerCase()} from ${shop.name}. (${many ? `${files.length} PDFs` : "PDF"} attached)`,
          phone,
        ),
        "_blank",
        "noopener,noreferrer",
      );
      onShared?.(selected.length);
      toast.info(many ? `${files.length} PDFs saved — attach them in the WhatsApp chat that opened.` : "PDF saved — attach it in the WhatsApp chat that opened.");
    } catch (err) {
      if ((err as { name?: string })?.name !== "AbortError") toast.error("Could not share the catalogue");
    } finally {
      setBusy("");
    }
  };

  const togglePick = (name: string) =>
    setPicked((prev) => {
      if (prev.includes(name)) return prev.filter((n) => n !== name);
      if (prev.length >= CATALOGUE_MAX_PICKED) {
        toast.error(`Up to ${CATALOGUE_MAX_PICKED} products can be ticked at a time`);
        return prev;
      }
      return [...prev, name];
    });
  const clearPicked = () => setPicked([]);

  /**
   * Preview: the catalogue PDF as it will be sent (first part when it is made as several).
   * Null when nothing is selected.
   */
  const preview = async (): Promise<File[] | null> => {
    setBusy("preview");
    try {
      return await makePdfs();
    } catch {
      toast.error("Could not make the catalogue PDF");
      return null;
    } finally {
      setBusy("");
    }
  };


  const toggle = (id: string) =>
    setDeselected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const selectAll = () => setDeselected(new Set());
  const clearAll = () => setDeselected(new Set(items.map((i) => i.id)));

  return {
    search, setSearch,
    brands, setBrands,
    categories, setCategories,
    departments, setDepartments,
    sizeGroups, setSizeGroups,
    sizeGroupNames,
    picked, togglePick, clearPicked,
    pickOptions: debounced ? pickOptions ?? [] : [],
    pickOptionsLoading,
    stockFilter, setStockFilter,
    onlyWithPhoto, setOnlyWithPhoto,
    sort, setSort,
    showSizes, setShowSizes,
    showStock, setShowStock,
    priceMode, setPriceMode,
    noSalePrice,
    title, setTitle,
    layout, setLayout,
    phone, setPhone,
    deselected, toggle, selectAll, clearAll,
    busy,
    options,
    data,
    isFetching,
    items,
    selected,
    partCount,
    stockCounts,
    download,
    share,
    preview,
  };
}
