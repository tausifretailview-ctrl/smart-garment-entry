import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  BellRing,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Loader2,
  LogOut,
  Minus,
  MoreVertical,
  Package,
  PackageCheck,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Store,
  Truck,
  Undo2,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useSettings } from "@/hooks/useSettings";
import { shopDisplayName } from "@/lib/shopShortName";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useDispatchAppAccess } from "@/hooks/useDispatchAppAccess";
import { useDispatchManifest } from "@/hooks/useDispatchManifest";
import { DispatchInstallCard } from "@/components/dispatch/DispatchInstallCard";
import { DispatchShopSwitcher } from "@/components/dispatch/DispatchShopSwitcher";
import { DispatchBootSplash } from "@/components/dispatch/DispatchBootSplash";
import { writeDispatchBootBrand } from "@/lib/dispatchBootBrand";
import { useDispatchAppShops } from "@/hooks/useDispatchAppShops";
import { useDispatchNewOrders } from "@/components/dispatch/useDispatchNewOrders";
import {
  dispatchAppSave,
  dispatchSalesmanLabel,
  groupDispatchLines,
  sortDispatchLines,
  toDispatchLines,
  type DispatchAppAction,
  type DispatchLine,
} from "@/lib/dispatchApp";
import { addDispatchLineStock } from "@/lib/data/dispatchLineStock";
import { getSizeGroups } from "@/lib/data/sizeGroups";
import {
  dispatchStepOf,
  fetchDispatchOrdersByStatus,
  isUnbilledDispatchOrder,
  type DispatchDb,
  type DispatchOrderRow,
  type DispatchStep,
} from "@/lib/data/saleOrderDispatch";
import {
  dispatchSaleBillsFrom,
  fetchDispatchSaleBills,
  fetchSaleBillLines,
  mergeDispatchRows,
} from "@/lib/data/saleBillDispatch";
import {
  EMPTY_DISPATCH_FORM,
  dispatchDetailsOf,
  dispatchDetailsToForm,
  loadDispatchTarget,
  parseDispatchForm,
  type DispatchDetailsForm,
} from "@/lib/data/saleDispatchDetails";
import { packingOf, packingPhotoPath, type PackingInfo } from "@/lib/data/dispatchPacking";
import { prepareProductPhoto } from "@/lib/data/productColorImages";
import { fetchSaleOrderLineItems } from "@/utils/saleOrderListQueries";
import { fetchInvoicedSaleNumbers } from "@/lib/saleOrderInvoiceLink";

/**
 * Dispatch app (Dec 2026, SQL 201): the phone app of the staff who pack and dispatch.
 * /{shop}/dispatch-app, for a login with "Dispatch App Access" in Employee Master (the owner and
 * managers can open it too). The same steps as the Dispatch screen of the office software:
 * Pending → Pack (cartons, bundles, transport, photo) → Packing → Start dispatch →
 * Dispatched. A new order waiting to be packed rings on the phone.
 * 29 Dec 2026 (Tausif): three tabs only and Dispatch is the last step (no delivery): Pending →
 * Packed → Dispatched. Orders marked Delivered before sit on Dispatched.
 * 30 Dec 2026 (Tausif): a Complete button finishes the order, packed or not (Pending and
 * Packing done); the last tab and the status read "Completed". Complete waits for the bill.
 * No amounts are shown: the staff need the items and the pieces only.
 */
const db = supabase as unknown as DispatchDb;
const rpc = supabase as unknown as Parameters<typeof dispatchAppSave>[0];

/** Back-up reload while the app is open; live updates usually arrive within a second. */
/** Back-up reload if a live change is missed (same as the Field Sales app). */
const POLL_MS = 60_000;
const LIVE_DEBOUNCE_MS = 1000;
/** The app lists an order once it is accepted, before its Sale Bill (Tausif, 22 Dec 2026). */
const ACCEPTED = { includeUnbilled: true } as const;

const TABS: { step: DispatchStep; label: string; icon: typeof Package }[] = [
  { step: "pending", label: "Pending", icon: ClipboardList },
  { step: "packing", label: "Packing done", icon: PackageCheck },
  { step: "in_process", label: "Completed", icon: CheckCircle2 },
];

const STEP_WORD: Record<DispatchStep, string> = {
  pending: "To pack",
  packing: "Packing done",
  in_process: "Completed",
  delivered: "Completed",
};

/** The app's step: Complete is the last one, so an old Delivered row reads Completed. */
const appStep = (row: Parameters<typeof dispatchStepOf>[0]): DispatchStep => {
  const s = dispatchStepOf(row);
  return s === "delivered" ? "in_process" : s;
};

const day = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : format(d, "d MMM");
};
const dayTime = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : format(d, "d MMM, h:mm a");
};


function Screen({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-emerald-900 via-emerald-800 to-emerald-600 p-4">
      {children}
    </div>
  );
}

function Notice({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <Screen>
      <div className="w-full max-w-md rounded-3xl bg-white p-6 text-center shadow-xl">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50">
          <AlertCircle className="h-6 w-6 text-emerald-700" />
        </div>
        <h1 className="text-lg font-bold text-slate-900">{title}</h1>
        <p className="mt-1 text-sm text-slate-600">{text}</p>
        {children && <div className="mt-4 flex flex-col gap-2">{children}</div>}
      </div>
    </Screen>
  );
}

const PRIMARY_BTN =
  "flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-600 to-emerald-700 text-base font-bold text-white shadow-md shadow-emerald-600/25 active:scale-[0.99] disabled:opacity-60";
const QUIET_BTN =
  "flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 active:bg-slate-50 disabled:opacity-60";
const FIELD =
  "no-uppercase h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-base text-slate-900 outline-none placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100";
/** The card's buttons: a little lower than the sheets' so more orders fit on a small phone. */
const CARD_BTN =
  "flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-600 to-emerald-700 text-[15px] font-bold text-white shadow-md shadow-emerald-600/25 transition-transform active:scale-[0.98] disabled:opacity-60";
/** Complete beside Pack: outlined, the same height as the card button. */
const SECOND_BTN =
  "flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-2xl border-2 border-emerald-600 bg-white text-[15px] font-bold text-emerald-700 active:bg-emerald-50 disabled:opacity-60";
const SHEET = "mx-auto flex max-h-[92dvh] w-full max-w-xl flex-col gap-0 rounded-t-[28px] border-0 p-0";

/** Whole-number box with big − and + buttons (cartons, bundles). */
function CountBox({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  const n = Number.parseInt(value, 10) || 0;
  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
      <label htmlFor={id} className="block text-center text-xs font-bold uppercase tracking-wide text-slate-500">
        {label}
      </label>
      <div className="mt-2 flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label={`Less ${label}`}
          onClick={() => onChange(n > 1 ? String(n - 1) : "")}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 active:bg-slate-100"
        >
          <Minus className="h-5 w-5" />
        </button>
        <input
          id={id}
          inputMode="numeric"
          value={value}
          placeholder="0"
          onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 5))}
          className="no-uppercase h-11 w-full min-w-0 bg-transparent text-center !text-3xl font-bold tabular-nums text-slate-900 outline-none placeholder:text-slate-300"
        />
        <button
          type="button"
          aria-label={`More ${label}`}
          onClick={() => onChange(String(Math.min(n + 1, 99999)))}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white active:bg-emerald-700"
        >
          <Plus className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}

/** Pending → Packing done → Dispatched, with the row's step lit. */
function StepLine({ step, compact = false }: { step: DispatchStep; compact?: boolean }) {
  const at = TABS.findIndex((t) => t.step === step);
  return (
    <div className="flex items-center" aria-label={`Step: ${STEP_WORD[step]}`}>
      {TABS.map((t, i) => (
        <div key={t.step} className={cn("flex items-center", i > 0 && "flex-1")}>
          {i > 0 && <div className={cn("h-1 flex-1 rounded-full", i <= at ? "bg-emerald-500" : "bg-slate-200")} />}
          <div className={cn("flex flex-col items-center px-1", compact ? "gap-0.5" : "gap-1")}>
            <div
              className={cn(
                "flex items-center justify-center rounded-full",
                compact ? "h-6 w-6" : "h-8 w-8",
                i < at ? "bg-emerald-500 text-white" : i === at ? cn("bg-emerald-600 text-white ring-emerald-100", compact ? "ring-2" : "ring-4") : "bg-slate-100 text-slate-400",
              )}
            >
              {i < at ? <Check className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} /> : <t.icon className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} />}
            </div>
            <span className={cn("text-[10px] font-semibold leading-none", i <= at ? "text-emerald-800" : "text-slate-400")}>{t.label}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function DispatchApp() {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  const { user, loading: authLoading, signOut } = useAuth();
  const { currentOrganization, organizationRole, loading: orgLoading } = useOrganization();
  const { orgNavigate } = useOrgNavigation();
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const orgId = currentOrganization?.id;
  const isOwner = organizationRole === "admin" || organizationRole === "manager";
  const { staff, isLoading: accessLoading, loadFailed, retry } = useDispatchAppAccess(orgId, !!user && !isOwner);
  const canUse = isOwner || !!staff;
  const dataOrg = canUse ? orgId : undefined;
  const billsFrom = dispatchSaleBillsFrom((settings as { sale_settings?: unknown } | undefined)?.sale_settings);

  const [tab, setTab] = useState<DispatchStep>("pending");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [checked, setChecked] = useState<Record<string, string[]>>({});
  const [packFor, setPackFor] = useState<DispatchOrderRow | null>(null);
  const [packLoading, setPackLoading] = useState(false);
  const [detailsForm, setDetailsForm] = useState<DispatchDetailsForm>(EMPTY_DISPATCH_FORM);
  const [packNote, setPackNote] = useState("");
  const [packPhotos, setPackPhotos] = useState<string[]>([]);
  const [firstPack, setFirstPack] = useState(true);
  const [moreOpen, setMoreOpen] = useState(false);
  const [packError, setPackError] = useState("");
  const [photoUploading, setPhotoUploading] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);
  // A typed count clears the "enter cartons or bundles" message.
  useEffect(() => setPackError(""), [detailsForm]);
  const [startFor, setStartFor] = useState<DispatchOrderRow | null>(null);
  const [staffName, setStaffName] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  // Staff (or owner) of two or more shops switches shop here, like the Field Sales app.
  const dispatchShops = useDispatchAppShops();
  const [shopSwitcherOpen, setShopSwitcherOpen] = useState(false);
  // Another shop: nothing open from the last shop's orders.
  useEffect(() => {
    setOpenId(null);
    setChecked({});
    setPackFor(null);
    setStartFor(null);
    setSearch("");
    setTab("pending");
  }, [orgId]);

  useDispatchManifest(orgSlug, currentOrganization?.name);

  // Shop logo + name: the header, and the loading screen of the next opening.
  const billSettings = (settings as { bill_barcode_settings?: { logo_url?: string; login_display_name?: string } | null; business_name?: string | null } | undefined);
  const shopLogo = billSettings?.bill_barcode_settings?.logo_url || null;
  const brandName =
    billSettings?.bill_barcode_settings?.login_display_name ||
    billSettings?.business_name ||
    (currentOrganization ? shopDisplayName(currentOrganization, currentOrganization.name) : "");
  const [logoFailed, setLogoFailed] = useState(false);
  useEffect(() => setLogoFailed(false), [shopLogo]);
  useEffect(() => {
    if (!settings || !currentOrganization?.slug || !brandName) return;
    writeDispatchBootBrand({ slug: currentOrganization.slug, name: brandName, logo: shopLogo });
  }, [settings, currentOrganization?.slug, brandName, shopLogo]);
  useEffect(() => {
    document.title = currentOrganization?.name ? `Dispatch · ${currentOrganization.name}` : "Dispatch";
  }, [currentOrganization?.name]);

  // ── Data ────────────────────────────────────────────────────────────────────────────────
  const orders = useQuery({
    queryKey: ["dispatch-app-orders", dataOrg],
    enabled: !!dataOrg,
    staleTime: 10_000,
    refetchInterval: POLL_MS,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const [waiting, moving] = await Promise.all([
        fetchDispatchOrdersByStatus(db, dataOrg!, "pending", ACCEPTED),
        fetchDispatchOrdersByStatus(db, dataOrg!, "in_process", ACCEPTED),
      ]);
      return waiting === null || moving === null ? null : [...waiting, ...moving];
    },
  });
  const bills = useQuery({
    queryKey: ["dispatch-app-bills", dataOrg, billsFrom],
    enabled: !!dataOrg && !!billsFrom,
    staleTime: 30_000,
    refetchInterval: POLL_MS,
    refetchOnWindowFocus: true,
    queryFn: async () => (await fetchDispatchSaleBills(supabase, dataOrg!, billsFrom!)).rows,
  });
  const delivered = useQuery({
    queryKey: ["dispatch-app-delivered", dataOrg],
    enabled: !!dataOrg,
    staleTime: 30_000,
    queryFn: () => fetchDispatchOrdersByStatus(db, dataOrg!, "delivered", ACCEPTED),
  });

  const reload = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["dispatch-app-orders"] });
    void queryClient.invalidateQueries({ queryKey: ["dispatch-app-bills"] });
    void queryClient.invalidateQueries({ queryKey: ["dispatch-app-delivered"] });
  }, [queryClient]);

  // Live: a bill made at the counter or a step saved on another phone shows without Refresh.
  useEffect(() => {
    if (!dataOrg) return;
    let orderTimer: ReturnType<typeof setTimeout> | null = null;
    let billTimer: ReturnType<typeof setTimeout> | null = null;
    const ordersChanged = () => {
      if (orderTimer) clearTimeout(orderTimer);
      orderTimer = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ["dispatch-app-orders"] });
        void queryClient.invalidateQueries({ queryKey: ["dispatch-app-delivered"] });
      }, LIVE_DEBOUNCE_MS);
    };
    const billsChanged = () => {
      if (billTimer) clearTimeout(billTimer);
      billTimer = setTimeout(() => void queryClient.invalidateQueries({ queryKey: ["dispatch-app-bills"] }), LIVE_DEBOUNCE_MS * 3);
    };
    let channel = supabase
      .channel(`dispatch-app-live-${dataOrg}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "sale_orders", filter: `organization_id=eq.${dataOrg}` }, ordersChanged);
    if (billsFrom) {
      channel = channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table: "sales", filter: `organization_id=eq.${dataOrg}` },
        billsChanged,
      );
    }
    let connectedBefore = false;
    channel.subscribe((status) => {
      if (status !== "SUBSCRIBED") return;
      // Back after a dropped connection: changes meanwhile sent no event.
      if (connectedBefore) {
        ordersChanged();
        if (billsFrom) billsChanged();
      }
      connectedBefore = true;
    });
    return () => {
      if (orderTimer) clearTimeout(orderTimer);
      if (billTimer) clearTimeout(billTimer);
      void supabase.removeChannel(channel);
    };
  }, [dataOrg, billsFrom, queryClient]);

  const missingSql = orders.data === null;
  const activeRows = useMemo(
    () => mergeDispatchRows(orders.data ?? [], (bills.data ?? []).filter((r) => r.dispatch_status !== "delivered")),
    [orders.data, bills.data],
  );
  const deliveredRows = useMemo(
    () => mergeDispatchRows(delivered.data ?? [], (bills.data ?? []).filter((r) => r.dispatch_status === "delivered")),
    [delivered.data, bills.data],
  );
  const byStep = useMemo(() => {
    const out: Record<DispatchStep, DispatchOrderRow[]> = { pending: [], packing: [], in_process: [], delivered: [] };
    for (const r of activeRows) out[appStep(r)].push(r);
    out.in_process.push(...deliveredRows);
    return out;
  }, [activeRows, deliveredRows]);

  // New order alert: rows waiting to be packed that this phone has not seen yet.
  const waiting = orders.data && (!billsFrom || bills.data) ? byStep.pending : undefined;
  const alerts = useDispatchNewOrders({ orgId: dataOrg, userId: user?.id, waiting });
  const unreadSet = useMemo(() => new Set(alerts.unread), [alerts.unread]);

  const orderIds = useMemo(() => [...activeRows, ...deliveredRows].filter((r) => r.kind !== "bill").map((r) => r.id), [activeRows, deliveredRows]);
  const { data: billNos = {} } = useQuery({
    queryKey: ["dispatch-app-bill-numbers", dataOrg, orderIds.join(",")],
    enabled: orderIds.length > 0,
    staleTime: 60_000,
    queryFn: () => fetchInvoicedSaleNumbers(supabase, orderIds),
  });

  const allRows = useMemo(() => [...activeRows, ...deliveredRows], [activeRows, deliveredRows]);
  const openRow = openId ? allRows.find((r) => r.id === openId) ?? null : null;

  const lines = useQuery({
    queryKey: ["dispatch-app-lines", openRow?.id, openRow?.kind ?? "order"],
    enabled: !!openRow,
    staleTime: 60_000,
    queryFn: async (): Promise<DispatchLine[]> => {
      const raw = (openRow!.kind === "bill"
        ? await fetchSaleBillLines(supabase, openRow!.id)
        : await fetchSaleOrderLineItems(openRow!.id)) as Array<Record<string, unknown>>;
      return sortDispatchLines(await addDispatchLineStock(db, dataOrg!, toDispatchLines(raw), () => getSizeGroups(queryClient, dataOrg!)));
    },
  });
  const packed = useQuery({
    queryKey: ["dispatch-app-packed", openRow?.id, openRow?.packed_at ?? "", openRow?.dispatch_status ?? ""],
    enabled: !!openRow,
    queryFn: async () => {
      const target = await loadDispatchTarget(supabase, openRow!);
      return { details: dispatchDetailsOf(target.current), packing: packingOf(target.current), label: target.label };
    },
  });

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = byStep[tab];
    if (!q) return list;
    return list.filter(
      (r) =>
        r.order_number.toLowerCase().includes(q) ||
        r.customer_name.toLowerCase().includes(q) ||
        (r.customer_phone ?? "").includes(q) ||
        (r.dispatch_staff ?? "").toLowerCase().includes(q) ||
        (billNos[r.id] ?? "").toLowerCase().includes(q),
    );
  }, [byStep, tab, search, billNos]);

  // ── Actions ─────────────────────────────────────────────────────────────────────────────
  const save = async (row: DispatchOrderRow, action: DispatchAppAction, data: Record<string, unknown>, done: string, goTo?: DispatchStep) => {
    if (!orgId) return false;
    setBusy(row.id);
    try {
      await dispatchAppSave(rpc, orgId, row, action, data);
      alerts.markRead(row.id);
      toast.success(done);
      reload();
      if (goTo) setTab(goTo);
      return true;
    } catch (e) {
      toast.error("Not saved", { description: e instanceof Error ? e.message : undefined });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const openPack = async (row: DispatchOrderRow) => {
    setPackFor(row);
    setPackLoading(true);
    setDetailsForm(EMPTY_DISPATCH_FORM);
    setPackNote("");
    setPackPhotos([]);
    setMoreOpen(false);
    setPackError("");
    setFirstPack(!row.packed_at && row.dispatch_status === "pending");
    try {
      const target = await loadDispatchTarget(supabase, row);
      const form = dispatchDetailsToForm(target.current);
      const p: PackingInfo = packingOf(target.current);
      setDetailsForm(form);
      setPackNote(p.packing_note ?? "");
      setPackPhotos(p.packing_photos ?? []);
      setMoreOpen(!!(form.transporter_name || form.vehicle_no || form.lr_no || form.lr_date));
    } catch (e) {
      toast.error("Could not open packing", { description: e instanceof Error ? e.message : undefined });
      setPackFor(null);
    } finally {
      setPackLoading(false);
    }
  };

  const addPhotos = async (files: File[]) => {
    if (!packFor || !orgId || files.length === 0) return;
    setPhotoUploading(true);
    try {
      const urls: string[] = [];
      for (const file of files) {
        const blob = await prepareProductPhoto(file);
        const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
        const path = packingPhotoPath(orgId, packFor.id, ext);
        const { error } = await supabase.storage
          .from("product-images")
          .upload(path, blob, { contentType: blob.type || "image/jpeg", cacheControl: "31536000", upsert: false });
        if (error) throw new Error(/fetch|network/i.test(error.message) ? "No internet: the photo was not uploaded. Try again." : error.message);
        urls.push(supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl);
      }
      setPackPhotos((p) => [...p, ...urls]);
    } catch (e) {
      toast.error("Photo not added", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setPhotoUploading(false);
    }
  };

  const savePack = async () => {
    if (!packFor) return;
    let details;
    try {
      details = parseDispatchForm(detailsForm);
    } catch (e) {
      setPackError(e instanceof Error ? e.message : "Check the details");
      return;
    }
    if (firstPack && !((details.cartons ?? 0) > 0 || (details.rolls ?? 0) > 0)) {
      setPackError("Enter the number of cartons or bundles");
      return;
    }
    setPackError("");
    const row = packFor;
    const ok = await save(
      row,
      "pack",
      { ...details, packing_note: packNote.trim().slice(0, 300), packing_photos: packPhotos },
      firstPack ? `${row.order_number}: packed` : `${row.order_number}: packing saved`,
      firstPack ? "packing" : undefined,
    );
    if (ok) {
      setPackFor(null);
      if (firstPack) setOpenId(null);
      void queryClient.invalidateQueries({ queryKey: ["dispatch-app-packed"] });
    }
  };

  const start = (row: DispatchOrderRow) => {
    if (staff) {
      void save(row, "start", { staff: staff.employeeName }, `${row.order_number}: completed`, "in_process").then((ok) => ok && setOpenId(null));
      return;
    }
    setStaffName("");
    setStartFor(row);
  };
  const confirmStart = async () => {
    if (!startFor || !staffName.trim()) return;
    const row = startFor;
    setStartFor(null);
    const ok = await save(row, "start", { staff: staffName.trim() }, `${row.order_number}: completed by ${staffName.trim()}`, "in_process");
    if (ok) setOpenId(null);
  };
  const moveBack = async (row: DispatchOrderRow) => {
    const step = appStep(row);
    const to = step === "in_process" ? (row.packed_at ? "Packing done" : "Pending") : "Pending";
    // An old Delivered row goes back in one tap: Delivered → Dispatching first, quietly.
    if (row.dispatch_status === "delivered" && orgId) {
      try {
        await dispatchAppSave(rpc, orgId, row, "undo", {});
      } catch (e) {
        toast.error("Not saved", { description: e instanceof Error ? e.message : undefined });
        return;
      }
    }
    void save(row, step === "packing" ? "unpack" : "undo", {}, `${row.order_number}: moved back to ${to}`).then((ok) => ok && setOpenId(null));
  };

  // ── Gates ───────────────────────────────────────────────────────────────────────────────
  const spinner = <DispatchBootSplash message="Opening Dispatch…" />;
  if (authLoading) return spinner;
  if (!user) return <Navigate to={`/${orgSlug}/dispatch-app-login`} replace />;
  if (orgLoading || !currentOrganization || (!isOwner && accessLoading)) return spinner;

  const shopName = shopDisplayName(currentOrganization, currentOrganization.name);
  const logoutBtn = (
    <button type="button" className={QUIET_BTN} onClick={() => void signOut()}>
      <LogOut className="h-4 w-4" /> Logout
    </button>
  );
  if (!canUse && loadFailed) {
    return (
      <Notice title="No connection" text="Could not check your access. Check the internet and try again.">
        <button type="button" className={PRIMARY_BTN} onClick={retry}>Retry</button>
        {logoutBtn}
      </Notice>
    );
  }
  if (!canUse) {
    return (
      <Notice
        title="Dispatch app is not turned on for this login"
        text={`Ask the owner of ${shopName} to turn on "Dispatch App Access" for you in Employee Master.`}
      >
        {dispatchShops.shops.filter((s) => s.id !== orgId).map((shop) => (
          <button key={shop.id} type="button" className={PRIMARY_BTN} onClick={() => dispatchShops.openShop(shop.id)} data-testid="dispatch-no-access-shop">
            <Store className="h-4 w-4" /> Open {shopDisplayName(shop, shop.slug)}
          </button>
        ))}
        {logoutBtn}
      </Notice>
    );
  }

  // Complete (30 Dec 2026): finishes the order, packed or not. Goods leave only with a bill.
  const completeAction = (row: DispatchOrderRow) => ({
    label: "Complete",
    icon: CheckCircle2,
    run: () =>
      !billNos[row.id] && isUnbilledDispatchOrder(row)
        ? toast.error("Invoice pending", { description: `Make the Sale Bill for ${row.order_number} first, then complete.` })
        : start(row),
  });
  const primaryFor = (row: DispatchOrderRow) => {
    const step = appStep(row);
    if (step === "pending") return { label: "Pack", icon: Package, run: () => void openPack(row) };
    if (step === "packing") return completeAction(row);
    return null;
  };
  /** Pending: Complete without packing, beside Pack. */
  const secondaryFor = (row: DispatchOrderRow) => (appStep(row) === "pending" ? completeAction(row) : null);
  const loading = orders.isLoading || (!!billsFrom && bills.isLoading) || (tab === "in_process" && delivered.isLoading);
  const fetching = orders.isFetching || bills.isFetching || delivered.isFetching;
  const loadError = orders.error || bills.error || (tab === "in_process" ? delivered.error : null);
  const newCount = alerts.unread.length;
  const openStep = openRow ? appStep(openRow) : null;
  const openPrimary = openRow ? primaryFor(openRow) : null;
  const openChecked = openRow ? checked[openRow.id] ?? [] : [];
  const totalPcs = (lines.data ?? []).reduce((s, l) => s + l.qty, 0);
  // Same article, size group, colour and size in one row, across MRPs.
  const openGroups = groupDispatchLines(lines.data ?? []);
  const openSizeRows = openGroups.flatMap((g) => g.sections.flatMap((s) => s.rows));
  const openUnbilled = !!openRow && !billNos[openRow.id] && isUnbilledDispatchOrder(openRow);
  const openRowCount = openSizeRows.length;
  const openRowsChecked = openSizeRows.filter((r) => r.ids.every((id) => openChecked.includes(id))).length;

  const personLine = isOwner ? "Owner view · Dispatch" : `Dispatch · ${staff?.employeeName || "Staff"}`;

  return (
    <div
      className="flex h-dvh touch-manipulation select-none flex-col bg-slate-100 [-webkit-tap-highlight-color:transparent]"
      data-testid="dispatch-app"
    >
      {/* Header: shop (tap to switch), who, alerts; the four steps with their counts are the tabs. */}
      <header
        className="shrink-0 rounded-b-[26px] bg-gradient-to-br from-emerald-900 via-emerald-800 to-emerald-600 text-white shadow-lg shadow-emerald-900/20"
        style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
      >
        <div className="mx-auto w-full max-w-xl px-3.5 pb-3.5 pt-2.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShopSwitcherOpen(true)}
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl text-left transition-opacity active:opacity-75"
              aria-label={`${brandName}. Switch shop`}
              data-testid="dispatch-switch-shop"
            >
              {shopLogo && !logoFailed ? (
                <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white p-1 shadow-sm">
                  <img src={shopLogo} alt="" className="max-h-full max-w-full object-contain" onError={() => setLogoFailed(true)} data-testid="dispatch-app-logo" />
                </span>
              ) : (
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/20">
                  <Truck className="h-5 w-5" />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1">
                  <span className="truncate text-[17px] font-bold leading-tight" data-testid="dispatch-app-name">{brandName}</span>
                  <ChevronDown className="h-4 w-4 shrink-0 opacity-80" />
                </span>
                <span className="mt-0.5 block truncate text-xs font-medium text-emerald-100">{personLine}</span>
              </span>
            </button>
            <button
              type="button"
              aria-label={newCount > 0 ? `${newCount} new orders` : "No new orders"}
              onClick={() => setTab("pending")}
              className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 transition-colors active:bg-white/25"
              data-testid="dispatch-app-bell"
            >
              {newCount > 0 ? <BellRing className="h-5 w-5" /> : <Bell className="h-5 w-5" />}
              {newCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-400 px-1 text-[11px] font-bold text-emerald-950">
                  {newCount}
                </span>
              )}
            </button>
            <button
              type="button"
              aria-label="Menu"
              onClick={() => setMenuOpen(true)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 transition-colors active:bg-white/25"
            >
              <MoreVertical className="h-5 w-5" />
            </button>
          </div>

          <div className="mt-3 grid grid-cols-4 gap-1.5" role="tablist" aria-label="Dispatch steps">
            {TABS.map((t) => {
              const on = tab === t.step;
              const n = t.step === "in_process" && !delivered.data ? null : byStep[t.step].length;
              return (
                <button
                  key={t.step}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setTab(t.step)}
                  data-testid={`dispatch-app-tab-${t.step}`}
                  className={cn(
                    "flex min-w-0 flex-col items-center rounded-2xl px-0.5 py-2 transition-all duration-200",
                    on ? "bg-white text-emerald-900 shadow-md" : "bg-white/10 text-white ring-1 ring-white/10 active:bg-white/20",
                  )}
                >
                  <span className="flex h-6 items-center text-[22px] font-bold leading-none tabular-nums">{n ?? <t.icon className="h-5 w-5" />}</span>
                  <span className={cn("mt-1 w-full truncate text-center text-[11px] font-semibold leading-tight", on ? "text-emerald-700" : "text-emerald-100")}>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch]" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 20px)" }}>
        <div className="mx-auto w-full max-w-xl space-y-2.5 px-3.5 py-3">
          {alerts.permission === "prompt" && (
            <button
              type="button"
              onClick={() => void alerts.enableAlerts().then((p) => p === "granted" && toast.success("Order alerts are on"))}
              className="flex w-full items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-left transition-colors active:bg-emerald-100"
              data-testid="dispatch-app-enable-alerts"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                <BellRing className="h-[18px] w-[18px]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold leading-tight text-emerald-950">Turn on order alerts</span>
                <span className="mt-0.5 block truncate text-xs text-emerald-900/75">Ring when a new order is ready to pack</span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-emerald-700" />
            </button>
          )}

          {alerts.banner && (
            <div className="flex items-center gap-2.5 rounded-2xl bg-emerald-950 px-3 py-2.5 text-white shadow-lg shadow-emerald-900/30" role="status" data-testid="dispatch-app-alert">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-400 text-emerald-950">
                <BellRing className="h-[18px] w-[18px]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold">{alerts.banner.title}</span>
                <span className="block truncate text-xs text-emerald-100">{alerts.banner.body}</span>
              </span>
              <button
                type="button"
                onClick={() => { setTab("pending"); setSearch(""); alerts.dismissBanner(); }}
                className="h-9 shrink-0 rounded-full bg-white px-4 text-sm font-bold text-emerald-900 active:bg-emerald-50"
              >
                View
              </button>
            </div>
          )}

          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search order or customer"
                aria-label="Search orders by order no, customer or bill no"
                enterKeyHint="search"
                className={cn(
                  "no-uppercase h-11 w-full select-text rounded-2xl border border-slate-200 bg-white pl-10 text-[15px] text-slate-900 shadow-sm outline-none placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100",
                  search ? "pr-10" : "pr-3",
                )}
              />
              {search && (
                <button type="button" aria-label="Clear search" onClick={() => setSearch("")}
                  className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-slate-500 active:bg-slate-100">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <button
              type="button"
              aria-label="Refresh"
              onClick={reload}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-white text-emerald-700 shadow-sm active:bg-slate-50"
            >
              <RefreshCw className={cn("h-[18px] w-[18px]", fetching && "animate-spin")} />
            </button>
          </div>

          {missingSql ? (
            <p className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Run SQL 76 (dispatch) in the database first.</p>
          ) : loading ? (
            <div className="space-y-3" aria-label="Loading orders">
              {[0, 1, 2].map((i) => <div key={i} className="h-36 animate-pulse rounded-3xl bg-white/70" />)}
            </div>
          ) : loadError ? (
            <div className="rounded-3xl bg-white p-6 text-center shadow-sm">
              <p className="text-sm font-semibold text-red-600">Could not load the orders. Check the internet.</p>
              <button type="button" className={cn(QUIET_BTN, "mt-3")} onClick={reload}>Retry</button>
            </div>
          ) : shown.length === 0 ? (
            <div className="rounded-3xl bg-white px-6 py-10 text-center shadow-sm" data-testid="dispatch-app-empty">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50">
                <PackageCheck className="h-7 w-7 text-emerald-600" />
              </div>
              <p className="mt-3 text-base font-bold text-slate-900">
                {search ? "No order matches the search" : tab === "pending" ? "All packed" : tab === "packing" ? "Nothing waiting for dispatch" : "Nothing completed yet"}
              </p>
              {!search && tab === "pending" && (
                <p className="mt-1 text-sm text-slate-500">A new order shows here as soon as it is accepted. This phone rings for it.</p>
              )}
            </div>
          ) : (
            shown.map((r) => {
              const step = appStep(r);
              const primary = primaryFor(r);
              const secondary = secondaryFor(r);
              const isNew = unreadSet.has(r.id);
              const billNo = r.kind === "bill" ? "" : billNos[r.id] ?? "";
              const salesman = dispatchSalesmanLabel(r.salesman);
              return (
                <article
                  key={`${r.kind ?? "order"}-${r.id}`}
                  className={cn(
                    "overflow-hidden rounded-[22px] bg-white shadow-sm ring-1 transition-shadow",
                    isNew ? "ring-2 ring-emerald-500 shadow-emerald-500/10" : "ring-slate-200/70",
                  )}
                  data-testid="dispatch-app-card"
                >
                  <button
                    type="button"
                    className="block w-full px-3.5 pb-3 pt-3 text-left transition-colors active:bg-slate-50"
                    onClick={() => { setOpenId(r.id); alerts.markRead(r.id); }}
                    aria-label={`Open ${r.order_number}`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="min-w-0 truncate text-[13px] font-bold tracking-tight text-emerald-700">{r.order_number}</span>
                      {r.kind === "bill" && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600">Bill</span>}
                      {isNew && <span className="shrink-0 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white" data-testid="dispatch-app-new">New</span>}
                      <span className="ml-auto shrink-0 text-xs font-medium text-slate-500">{day(r.order_date)}</span>
                    </div>
                    <div className="mt-1 flex items-start gap-2">
                      <h2 className="line-clamp-2 min-w-0 flex-1 break-words text-[17px] font-bold leading-snug text-slate-900">{r.customer_name || "Customer"}</h2>
                      <ChevronRight className="mt-0.5 h-5 w-5 shrink-0 text-slate-300" />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 tabular-nums text-slate-700">{r.total_qty} pcs</span>
                      {billNo && <span className="max-w-full truncate rounded-full bg-slate-100 px-2.5 py-1 text-slate-700">Bill {billNo}</span>}
                      {!billNo && isUnbilledDispatchOrder(r) && (
                        <span className="rounded-full bg-amber-100 px-2.5 py-1 text-amber-800" data-testid="dispatch-app-unbilled">Invoice pending</span>
                      )}
                      {salesman && (
                        <span className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-slate-700" data-testid="dispatch-app-salesman">
                          <UserRound className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                          <span className="truncate">{salesman}</span>
                        </span>
                      )}
                    </div>
                    {step === "packing" && r.packed_at && <p className="mt-2 text-xs text-slate-500">Packed {dayTime(r.packed_at)}</p>}
                    {step === "in_process" && (
                      <p className="mt-2 truncate text-xs text-slate-500">
                        Completed{r.dispatch_started_at ? ` ${dayTime(r.dispatch_started_at)}` : ""}{r.dispatch_staff ? ` by ${r.dispatch_staff}` : ""}
                      </p>
                    )}
                  </button>
                  {primary && (
                    <div className="flex gap-2 border-t border-slate-100 bg-slate-50/70 px-3 py-2.5">
                      {r.customer_phone && (
                        <a
                          href={`tel:${r.customer_phone}`}
                          aria-label={`Call ${r.customer_name}`}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-white text-emerald-700 active:bg-slate-100"
                        >
                          <Phone className="h-5 w-5" />
                        </a>
                      )}
                      <button type="button" className={CARD_BTN} disabled={busy === r.id} onClick={primary.run} data-testid="dispatch-app-primary">
                        {busy === r.id ? <Loader2 className="h-5 w-5 animate-spin" /> : <primary.icon className="h-5 w-5" />}
                        {primary.label}
                      </button>
                      {secondary && (
                        <button type="button" className={SECOND_BTN} disabled={busy === r.id} onClick={secondary.run} data-testid="dispatch-app-complete">
                          <secondary.icon className="h-5 w-5" />
                          {secondary.label}
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </main>

      {/* One order: steps, packing, items to tick off, next action. */}
      <Sheet open={!!openRow} onOpenChange={(o) => !o && setOpenId(null)}>
        <SheetContent side="bottom" className={SHEET} data-testid="dispatch-app-order">
          {openRow && openStep && (
            <>
              <div className="shrink-0 px-4 pb-2 pt-3">
                <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-slate-200" />
                <SheetTitle className="line-clamp-2 pr-8 text-base font-bold leading-snug text-slate-900">{openRow.customer_name || "Customer"}</SheetTitle>
                <SheetDescription className="mt-0.5 truncate text-xs text-slate-500">
                  {openRow.order_number}
                  {openRow.kind !== "bill" && billNos[openRow.id] ? ` · Bill ${billNos[openRow.id]}` : ""} · {day(openRow.order_date)}
                </SheetDescription>
                {openUnbilled && (
                  <p className="mt-1.5 inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                    Invoice pending · you can pick and pack
                  </p>
                )}
                <div className="mt-2"><StepLine step={openStep} compact /></div>
              </div>
              <div className="min-h-0 flex-1 touch-pan-y space-y-3 overflow-y-auto overscroll-contain px-4 pb-3 [-webkit-overflow-scrolling:touch]">
                {openRow.customer_phone && (
                  <a href={`tel:${openRow.customer_phone}`} className="flex items-center gap-2.5 rounded-xl border border-slate-200 px-3 py-2 active:bg-slate-50">
                    <Phone className="h-4 w-4 shrink-0 text-emerald-700" />
                    <span className="text-sm font-bold text-slate-900">{openRow.customer_phone}</span>
                    <span className="ml-auto text-xs text-slate-500">Call</span>
                  </a>
                )}

                {openStep !== "pending" && (
                  <section className="rounded-2xl bg-emerald-50/70 p-3" data-testid="dispatch-app-packed">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-800">Packing</h3>
                      {openStep !== "in_process" && (
                        <button type="button" className="text-sm font-bold text-emerald-700 underline underline-offset-2" onClick={() => void openPack(openRow)}>
                          Edit
                        </button>
                      )}
                    </div>
                    {packed.isLoading ? (
                      <p className="mt-2 text-sm text-slate-500">Loading…</p>
                    ) : packed.data ? (
                      <>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <div className="rounded-xl bg-white p-2.5 text-center">
                            <div className="text-2xl font-bold tabular-nums text-slate-900">{packed.data.details.cartons ?? 0}</div>
                            <div className="text-[11px] font-semibold uppercase text-slate-500">Cartons</div>
                          </div>
                          <div className="rounded-xl bg-white p-2.5 text-center">
                            <div className="text-2xl font-bold tabular-nums text-slate-900">{packed.data.details.rolls ?? 0}</div>
                            <div className="text-[11px] font-semibold uppercase text-slate-500">Bundles</div>
                          </div>
                        </div>
                        {(packed.data.details.transporter_name || packed.data.details.vehicle_no || packed.data.details.lr_no) && (
                          <p className="mt-2 text-sm text-slate-700">
                            {[packed.data.details.transporter_name, packed.data.details.vehicle_no, packed.data.details.lr_no ? `LR ${packed.data.details.lr_no}` : ""].filter(Boolean).join(" · ")}
                          </p>
                        )}
                        {packed.data.packing.packing_note && <p className="mt-1 text-sm text-slate-700">Note: {packed.data.packing.packing_note}</p>}
                        {(packed.data.packing.packing_photos?.length ?? 0) > 0 && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {packed.data.packing.packing_photos!.map((url) => (
                              <a key={url} href={url} target="_blank" rel="noreferrer" className="h-16 w-16 overflow-hidden rounded-xl border border-white">
                                <img src={url} alt="Packing" className="h-full w-full object-cover" loading="lazy" />
                              </a>
                            ))}
                          </div>
                        )}
                        {openRow.dispatch_staff && openStep !== "packing" && (
                          <p className="mt-2 text-sm text-slate-700">
                            Dispatch by <b>{openRow.dispatch_staff}</b>{openRow.dispatch_started_at ? ` · ${dayTime(openRow.dispatch_started_at)}` : ""}
                          </p>
                        )}
                      </>
                    ) : null}
                  </section>
                )}

                <section>
                  <div className="flex items-end justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Items</h3>
                    <span className="text-xs font-semibold text-slate-500" data-testid="dispatch-app-checked">
                      {lines.data ? `${openRowsChecked} of ${openRowCount} checked · ${totalPcs} pcs` : ""}
                    </span>
                  </div>
                  {lines.isLoading ? (
                    <p className="py-4 text-sm text-slate-500">Loading items…</p>
                  ) : lines.error ? (
                    <p className="py-4 text-sm text-red-600">Could not load the items.</p>
                  ) : (
                    <div className="mt-2 space-y-2" data-testid="dispatch-app-items">
                      {openGroups.map((g) => (
                        <div key={g.key} className="overflow-hidden rounded-2xl border border-slate-200">
                          <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5">
                            <span className="min-w-0 flex-1">
                              <span className="block break-words text-sm font-bold leading-snug text-slate-900">{g.name}</span>
                              {(g.brand || (g.sections.length === 1 && g.sections[0].sizeGroup)) && (
                                <span className="block break-words text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                                  {[g.brand, g.sections.length === 1 ? g.sections[0].sizeGroup : ""].filter(Boolean).join(" · ")}
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 text-xs font-semibold text-slate-500">{g.qty} pcs</span>
                          </div>
                          {g.sections.map((s) => (
                            <div key={s.key}>
                              {g.sections.length > 1 && (
                                <div className="border-t border-slate-100 bg-emerald-50/70 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-emerald-800" data-testid="dispatch-app-size-group">
                                  {s.sizeGroup || "No size group"}
                                </div>
                              )}
                              <ul className="divide-y divide-slate-100">
                                {s.rows.map((r) => {
                                  const on = r.ids.every((id) => openChecked.includes(id));
                                  // After the bill the sold pieces have already left the stock.
                                  const short = openUnbilled && r.stock != null && r.stock < r.qty;
                                  return (
                                    <li key={r.key}>
                                      <button
                                        type="button"
                                        role="checkbox"
                                        aria-checked={on}
                                        onClick={() =>
                                          setChecked((c) => {
                                            const rest = (c[openRow.id] ?? []).filter((x) => !r.ids.includes(x));
                                            return { ...c, [openRow.id]: on ? rest : [...rest, ...r.ids] };
                                          })
                                        }
                                        className={cn("flex w-full items-center gap-2.5 px-3 py-1.5 text-left", on ? "bg-emerald-50" : "bg-white active:bg-slate-50")}
                                      >
                                        <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2", on ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-300")}>
                                          {on && <Check className="h-4 w-4" />}
                                        </span>
                                        {/* Size on its own line, never cut off by a long colour (DEEJAY, 29 Dec 2026). */}
                                        <span className="min-w-0 flex-1">
                                          {r.size && (
                                            <span className={cn("block text-[15px] font-bold leading-tight", on ? "text-emerald-900" : "text-slate-900")} data-testid="dispatch-app-item-size">
                                              Size {r.size}
                                            </span>
                                          )}
                                          {(r.color || !r.size) && <span className="block break-words text-xs font-medium leading-snug text-slate-600">{r.color || g.name}</span>}
                                        </span>
                                        {r.stock != null && (
                                          <span
                                            className={cn("shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums", short ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-800")}
                                            data-testid="dispatch-app-item-stock"
                                          >
                                            Stock {r.stock}
                                          </span>
                                        )}
                                        <span className="shrink-0 rounded-lg bg-slate-100 px-2 py-0.5 text-sm font-bold tabular-nums text-slate-900">{r.qty}</span>
                                      </button>
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
              <div className="shrink-0 space-y-2 border-t border-slate-100 bg-white px-5 pt-3" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 14px)" }}>
                {openPrimary && (
                  <button type="button" className={PRIMARY_BTN} disabled={busy === openRow.id} onClick={openPrimary.run} data-testid="dispatch-app-order-primary">
                    {busy === openRow.id ? <Loader2 className="h-5 w-5 animate-spin" /> : <openPrimary.icon className="h-5 w-5" />}
                    {openPrimary.label}
                  </button>
                )}
                {openRow && secondaryFor(openRow) && (
                  <button
                    type="button"
                    className={cn(SECOND_BTN, "h-12 w-full")}
                    disabled={busy === openRow.id}
                    onClick={secondaryFor(openRow)!.run}
                    data-testid="dispatch-app-order-complete"
                  >
                    <CheckCircle2 className="h-5 w-5" /> Complete without packing
                  </button>
                )}
                {openStep !== "pending" && (
                  <button type="button" className={QUIET_BTN} disabled={busy === openRow.id} onClick={() => moveBack(openRow)} data-testid="dispatch-app-back-step">
                    <Undo2 className="h-4 w-4" />
                    {openStep === "in_process" ? "Not completed: move back" : "Move back to Pending"}
                  </button>
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* Pack: cartons and bundles first; transport, note and photo if needed. */}
      <Sheet open={!!packFor} onOpenChange={(o) => !o && setPackFor(null)}>
        <SheetContent side="bottom" className={SHEET} data-testid="dispatch-app-pack">
          {packFor && (
            <>
              <div className="shrink-0 px-5 pb-3 pt-5">
                <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200" />
                <SheetTitle className="pr-8 text-xl font-bold text-slate-900">{firstPack ? "Pack order" : "Packing details"}</SheetTitle>
                <SheetDescription className="mt-0.5 text-sm text-slate-500">
                  {packFor.order_number} · {packFor.customer_name} · {packFor.total_qty} pcs
                </SheetDescription>
              </div>
              {packLoading ? (
                <div className="flex justify-center py-12"><Loader2 className="h-7 w-7 animate-spin text-emerald-600" /></div>
              ) : (
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-4">
                  <div className="grid grid-cols-2 gap-3">
                    <CountBox id="dispatch-app-cartons" label="Cartons" value={detailsForm.cartons} onChange={(v) => setDetailsForm((f) => ({ ...f, cartons: v }))} />
                    <CountBox id="dispatch-app-bundles" label="Bundles" value={detailsForm.rolls} onChange={(v) => setDetailsForm((f) => ({ ...f, rolls: v }))} />
                  </div>

                  <div>
                    <span className="block text-xs font-bold uppercase tracking-wide text-slate-500">Packing photo (if needed)</span>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {packPhotos.map((url) => (
                        <div key={url} className="relative h-20 w-20 overflow-hidden rounded-2xl border border-slate-200">
                          <img src={url} alt="Packing" className="h-full w-full object-cover" loading="lazy" />
                          <button type="button" aria-label="Remove photo" onClick={() => setPackPhotos((p) => p.filter((u) => u !== url))}
                            className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white">
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        disabled={photoUploading}
                        onClick={() => photoInputRef.current?.click()}
                        className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50 text-xs font-semibold text-emerald-700 active:bg-emerald-100 disabled:opacity-60"
                      >
                        {photoUploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}
                        Photo
                      </button>
                      <input
                        ref={photoInputRef}
                        type="file"
                        accept="image/*"
                        capture="environment"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          const files = Array.from(e.target.files ?? []);
                          e.target.value = "";
                          void addPhotos(files);
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="dispatch-app-note" className="block text-xs font-bold uppercase tracking-wide text-slate-500">Note</label>
                    <input id="dispatch-app-note" value={packNote} onChange={(e) => setPackNote(e.target.value)} placeholder="e.g. fragile, 1 loose bundle" className={cn(FIELD, "mt-2")} />
                  </div>

                  {moreOpen ? (
                    <div className="grid grid-cols-2 gap-3">
                      {(
                        [
                          ["transporter_name", "Transport", "text", "Transport name"],
                          ["vehicle_no", "Vehicle no", "text", "MH12AB1234"],
                          ["lr_no", "L.R. no", "text", "LR / docket no"],
                          ["lr_date", "L.R. date", "date", ""],
                        ] as const
                      ).map(([key, text, mode, ph]) => (
                        <div key={key}>
                          <label htmlFor={`dispatch-app-${key}`} className="block text-xs font-bold uppercase tracking-wide text-slate-500">{text}</label>
                          <input
                            id={`dispatch-app-${key}`}
                            type={mode}
                            value={detailsForm[key]}
                            placeholder={ph}
                            onChange={(e) => setDetailsForm((f) => ({ ...f, [key]: e.target.value }))}
                            className={cn(FIELD, "mt-2")}
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <button type="button" className={QUIET_BTN} onClick={() => setMoreOpen(true)}>
                      <Truck className="h-4 w-4" /> Add transport, vehicle, L.R.
                    </button>
                  )}
                </div>
              )}
              <div className="shrink-0 border-t border-slate-100 bg-white px-5 pt-3" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 14px)" }}>
                {packError && <p role="alert" className="mb-2 text-center text-sm font-semibold text-red-600">{packError}</p>}
                <button type="button" className={PRIMARY_BTN} disabled={packLoading || photoUploading || busy === packFor.id} onClick={() => void savePack()} data-testid="dispatch-app-pack-save">
                  {busy === packFor.id ? <Loader2 className="h-5 w-5 animate-spin" /> : <PackageCheck className="h-5 w-5" />}
                  {firstPack ? "Save: packed" : "Save"}
                </button>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* Owner view only: who takes the parcel (a staff login starts in its own name). */}
      <Sheet open={!!startFor} onOpenChange={(o) => !o && setStartFor(null)}>
        <SheetContent side="bottom" className={SHEET}>
          <div className="space-y-4 px-5 pt-5" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 14px)" }}>
            <div>
              <SheetTitle className="text-xl font-bold text-slate-900">Complete</SheetTitle>
              <SheetDescription className="mt-0.5 text-sm text-slate-500">
                {startFor ? `${startFor.order_number} · ${startFor.customer_name}` : ""}
              </SheetDescription>
            </div>
            <div>
              <label htmlFor="dispatch-app-staff" className="block text-xs font-bold uppercase tracking-wide text-slate-500">Staff</label>
              <input
                id="dispatch-app-staff"
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void confirmStart()}
                placeholder="Name of the staff who takes it"
                className={cn(FIELD, "mt-2")}
              />
            </div>
            <button type="button" className={PRIMARY_BTN} disabled={!staffName.trim()} onClick={() => void confirmStart()}>
              <CheckCircle2 className="h-5 w-5" /> Complete
            </button>
          </div>
        </SheetContent>
      </Sheet>

      {/* Menu: install, office screen (owner), logout. */}
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="bottom" className={SHEET}>
          <div className="space-y-3 px-5 pt-5" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 14px)" }}>
            <div>
              <SheetTitle className="text-xl font-bold text-slate-900">{isOwner ? "Dispatch app" : staff?.employeeName || "Dispatch app"}</SheetTitle>
              <SheetDescription className="mt-0.5 text-sm text-slate-500">{brandName}</SheetDescription>
            </div>
            <button
              type="button"
              className={QUIET_BTN}
              onClick={() => {
                setMenuOpen(false);
                setShopSwitcherOpen(true);
              }}
              data-testid="dispatch-menu-switch-shop"
            >
              <Store className="h-4 w-4" /> Change shop
            </button>
            <DispatchInstallCard />
            {isOwner && (
              <button type="button" className={QUIET_BTN} onClick={() => orgNavigate("/dispatch")}>
                <ArrowLeft className="h-4 w-4" /> Office Dispatch screen
              </button>
            )}
            <button type="button" className={cn(QUIET_BTN, "border-red-200 text-red-600")} onClick={() => void signOut()} data-testid="dispatch-app-logout">
              <LogOut className="h-4 w-4" /> Logout
            </button>
          </div>
        </SheetContent>
      </Sheet>

      <DispatchShopSwitcher
        open={shopSwitcherOpen}
        onOpenChange={setShopSwitcherOpen}
        shops={dispatchShops.shops.some((s) => s.id === orgId) ? dispatchShops.shops : [currentOrganization, ...dispatchShops.shops]}
        otherShops={dispatchShops.otherShops}
        currentShopId={orgId}
        onPick={dispatchShops.openShop}
      />
    </div>
  );
}
