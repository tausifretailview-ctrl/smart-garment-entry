import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useWhatsAppAPI, type WhatsAppSettings } from "@/hooks/useWhatsAppAPI";
import { fetchOrgGroupWhatsApp } from "@/lib/data/orgGroupWhatsApp";
import { dayText, WA_OWNER_SLUG, waAppHomePath, type WaAppAccess } from "@/lib/waApp";
import { emptyDraft, type BulkDraft } from "./bulkDraft";
import { useWaLink, type WaLink } from "./useWaLink";
import type { WaScope } from "@/lib/waAppScope";

/** Where this shop's bills and messages go from. */
export type ShopNumber =
  | { kind: "loading" }
  /** Its own number, linked here (Ezzy ERP WhatsApp). */
  | { kind: "own" }
  /** The group's main shop links one number for all (Common WhatsApp, SQL 106). */
  | { kind: "main"; name: string; connected: boolean; number: string | null }
  /** Another service is set on the computer: nothing to link in this app. */
  | { kind: "wappconnect"; number: string | null }
  | { kind: "meta" };

export type WaAppValue = {
  /** One shop, or all shops of the login together. */
  scope: WaScope;
  /** The open shop; with all shops on the screens, the one opened last. "" in the software owner's view of all. */
  orgId: string;
  slug: string;
  shopName: string;
  shopLogo: string | null;
  userId: string;
  access: WaAppAccess;
  /** Owner: may also stop or resend other logins' bulk messages. */
  isAdmin: boolean;
  /** Business type "whatsapp": no bills, no Customer Master. */
  whatsappOnlyShop: boolean;
  today: string;
  now: Date;
  /** Settings → WhatsApp of this shop (owner / manager only; null for staff). */
  settings: WhatsAppSettings | null;
  shopNumber: ShopNumber;
  /** Turns the shop's automatic sending on (Settings → WhatsApp → Enable). */
  turnOnSending: () => void;
  turningOn: boolean;
  /** The number the shop's bills go from. */
  shopLink: WaLink;
  /** This login's own number, for bulk messages. */
  bulkLink: WaLink;
  /** The bulk message being written; kept while the user looks at another screen. */
  draft: BulkDraft;
  setDraft: React.Dispatch<React.SetStateAction<BulkDraft>>;
  shopsOpen: boolean;
  setShopsOpen: (open: boolean) => void;
  path: (sub: string) => string;
  go: (sub: string, opts?: { replace?: boolean }) => void;
  back: (fallback: string) => void;
  say: (text: string) => void;
  /** Sends a failed message again (this shop's messages, owner / manager). */
  sendAgain: ReturnType<typeof useWhatsAppAPI>["retryMessage"];
};

const Ctx = createContext<WaAppValue | null>(null);
export function useWaApp(): WaAppValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("WhatsApp app screen outside WaAppProvider");
  return v;
}

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const t = setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return now;
}

/** Short messages at the bottom: `say` shows one, `line` draws it. */
function useSay(): { say: (text: string) => void; line: ReactNode } {
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback((text: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(text);
    toastTimer.current = setTimeout(() => setToast(""), 4200);
  }, []);
  useEffect(() => () => void (toastTimer.current && clearTimeout(toastTimer.current)), []);
  // Just above the buttons of the screen or sheet on top, and gone at the next tap.
  const [toastUp, setToastUp] = useState(100);
  useEffect(() => {
    if (!toast) return;
    const place = () => {
      const footEls = [...document.querySelectorAll<HTMLElement>(".wa-app .la-foot, .wa-app .wa-reply, .wa-app .wa-fab")].filter((el) => el.offsetHeight > 0);
      const foot = footEls[footEls.length - 1];
      setToastUp(Math.max(100, foot ? window.innerHeight - foot.getBoundingClientRect().top + 12 : 0));
    };
    place();
    const again = [150, 400].map((ms) => setTimeout(place, ms)); // a sheet closes, the next screen opens
    const shownAt = performance.now();
    const tapped = () => performance.now() - shownAt > 600 && setToast("");
    document.addEventListener("pointerdown", tapped, true);
    return () => {
      again.forEach(clearTimeout);
      document.removeEventListener("pointerdown", tapped, true);
    };
  }, [toast]);
  return {
    say,
    line: toast
      ? createPortal(
          <div className="leads-app wa-app la-toast-wrap" style={{ bottom: toastUp }}>
            <div role="status" className="la-toast">
              {toast}
            </div>
          </div>,
          document.body,
        )
      : null,
  };
}

/** Moving between the app's screens. `slug`: the shop's, or the software owner's view. */
function useMoves(slug: string) {
  const navigate = useNavigate();
  const path = useCallback((sub: string) => `${waAppHomePath(slug)}${sub ? `/${sub}` : ""}`, [slug]);
  const go = useCallback((sub: string, opts?: { replace?: boolean }) => navigate(path(sub), { replace: opts?.replace === true }), [navigate, path]);
  const back = useCallback(
    (fallback: string) => {
      const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
      if (idx > 0) navigate(-1);
      else navigate(path(fallback), { replace: true });
    },
    [navigate, path],
  );
  return { path, go, back };
}

export function WaAppProvider({
  org,
  scope,
  shopName,
  shopLogo,
  userId,
  access,
  role,
  whatsappOnlyShop,
  children,
}: {
  org: { id: string; slug: string };
  scope: WaScope;
  shopName: string;
  shopLogo: string | null;
  userId: string;
  access: WaAppAccess;
  role: string | null;
  whatsappOnlyShop: boolean;
  children: ReactNode;
}) {
  const now = useNow();
  const { savedSettings, settingsLoading, retryMessage, updateSettings, isUpdating } = useWhatsAppAPI();
  const settings = savedSettings ?? null;
  // Before SQL 106 the read fails and the shop links its own number, as on the computer.
  const common = useQuery({
    queryKey: ["org-group-whatsapp", org.id],
    enabled: access.manage,
    staleTime: 30_000,
    retry: false,
    queryFn: () => fetchOrgGroupWhatsApp(supabase as never, org.id).catch(() => null),
  });
  const shopNumber = useMemo<ShopNumber>(() => {
    if (!access.manage || settingsLoading || common.isPending) return { kind: "loading" };
    if (common.data?.uses_main) {
      return { kind: "main", name: common.data.main_name, connected: common.data.main_status === "connected", number: common.data.main_number };
    }
    // Set up and in use with another service; otherwise the shop links its own number.
    if (settings?.is_active && settings.send_provider === "wappconnect") return { kind: "wappconnect", number: settings.wappconnect_connected_number };
    if (settings?.is_active && settings.send_provider === "existing") return { kind: "meta" };
    return { kind: "own" };
  }, [access.manage, settingsLoading, common.isPending, common.data, settings]);
  const turnOnSending = useCallback(() => updateSettings({ is_active: true }), [updateSettings]);
  const { say, line } = useSay();

  const shopLink = useWaLink("shop", org.id, shopNumber.kind === "own", () => say("WhatsApp is linked"));
  const bulkLink = useWaLink("bulk", org.id, access.bulk, () => say("Your bulk number is linked"));

  const [draft, setDraft] = useState<BulkDraft>(() => emptyDraft(org.id));
  const [shopsOpen, setShopsOpen] = useState(false);

  const { path, go, back } = useMoves(org.slug);

  const value = useMemo<WaAppValue>(
    () => ({
      scope,
      orgId: org.id,
      slug: org.slug,
      shopName,
      shopLogo,
      userId,
      access,
      isAdmin: role === "admin",
      whatsappOnlyShop,
      today: dayText(now),
      now,
      settings,
      shopNumber,
      turnOnSending,
      turningOn: isUpdating,
      shopLink,
      bulkLink,
      draft,
      setDraft,
      shopsOpen,
      setShopsOpen,
      path,
      go,
      back,
      say,
      sendAgain: retryMessage,
    }),
    [scope, org.id, org.slug, shopName, shopLogo, userId, access, role, whatsappOnlyShop, now, settings, shopNumber, turnOnSending, isUpdating, shopLink, bulkLink, draft, shopsOpen, path, go, back, say, retryMessage],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      {line}
    </Ctx.Provider>
  );
}

const OWNER_ACCESS: WaAppAccess = { manage: false, logs: true, bulk: false, inbox: true };
const nothing = () => undefined;

/** The software owner's view of every shop: the same screens, to read only. No shop is open in it. */
export function WaOwnerProvider({ scope, userId, children }: { scope: WaScope; userId: string; children: ReactNode }) {
  const now = useNow();
  const { say, line } = useSay();
  const { path, go, back } = useMoves(WA_OWNER_SLUG);
  const [shopsOpen, setShopsOpen] = useState(false);
  const orgId = scope.all ? "" : (scope.logs[0]?.id ?? "");
  const noLink = useWaLink("shop", orgId, false);
  const draft = useMemo(() => emptyDraft(orgId), [orgId]);
  const value = useMemo<WaAppValue>(
    () => ({
      scope,
      orgId,
      slug: WA_OWNER_SLUG,
      shopName: scope.name,
      shopLogo: null,
      userId,
      access: OWNER_ACCESS,
      isAdmin: false,
      whatsappOnlyShop: false,
      today: dayText(now),
      now,
      settings: null,
      shopNumber: { kind: "loading" },
      turnOnSending: nothing,
      turningOn: false,
      shopLink: noLink,
      bulkLink: noLink,
      draft,
      setDraft: nothing,
      shopsOpen,
      setShopsOpen,
      path,
      go,
      back,
      say,
      sendAgain: nothing,
    }),
    [scope, orgId, userId, now, noLink, draft, shopsOpen, path, go, back, say],
  );
  return (
    <Ctx.Provider value={value}>
      {children}
      {line}
    </Ctx.Provider>
  );
}
