import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, startOfDay } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { useWhatsAppAPI } from "@/hooks/useWhatsAppAPI";
import { useActiveStaff } from "@/lib/data/employees";
import { fetchLeadsWithStages, isLeadActive, type Lead } from "@/lib/data/leads";
import { fetchFollowedUpSince, fetchLeadMessages } from "@/lib/data/leadsApp";
import { leadDue, leadsAppHomePath, todayLists, type MessageKind, type MessageTexts } from "@/lib/leadsApp";
import type { LeadsAppStaff } from "@/hooks/useLeadsAppAccess";
import { isWappConnectSendProvider } from "@/constants/whatsappSendProvider";
import { mobileDigits } from "@/utils/mobileNumberValidation";

/** Which sheet is open, over whichever screen. */
export type LeadsSheet =
  | { kind: "form"; leadId?: string }
  | { kind: "follow"; leadId: string }
  | { kind: "close"; leadId: string; result?: "confirmed" | "hold" | "cancelled" }
  | { kind: "wa"; leadId: string; message?: MessageKind; quotationId?: string }
  /** Only the next date and time, without a call result. */
  | { kind: "date"; leadId: string }
  /** Check the details, save in Customer Master, then make the Sale Order when asked. */
  | { kind: "customer"; leadId: string; orderFrom?: string }
  | { kind: "shops" };

export type LeadsAppValue = {
  orgId: string;
  slug: string;
  shopName: string;
  shopLogo: string | null;
  /** The shop's settings row (bill format, terms, logo). */
  settings: unknown;
  userId: string;
  staff: LeadsAppStaff | null;
  isOwner: boolean;
  /** Owner, manager, or a staff login with "Can see all leads". */
  seesAll: boolean;
  /** Highest discount % this login may give; null = no limit. */
  maxDiscount: number | null;
  today: string;
  now: Date;
  /** Every lead this login may see. */
  leads: Lead[];
  /** Of the person picked on Today / Leads (everyone when not picked). */
  shown: Lead[];
  loading: boolean;
  failed: boolean;
  /** SQL 233 is not run in the database yet. */
  missingSql: boolean;
  reload: () => void;
  /** "" = everyone. */
  person: string;
  setPerson: (id: string) => void;
  staffList: { id: string; employee_name: string }[];
  staffName: (id: string | null) => string;
  /** Today's follow-ups already made (leads no longer due), for the shown person. */
  doneToday: number;
  messages: MessageTexts;
  /** The shop's own WhatsApp is linked and can send by itself. */
  shopWhatsApp: boolean;
  sheet: LeadsSheet | null;
  openSheet: (s: LeadsSheet) => void;
  closeSheet: () => void;
  /** Path of an app screen: "" = Today, "leads", "lead/<id>"… */
  path: (sub: string) => string;
  go: (sub: string, opts?: { replace?: boolean }) => void;
  /** Changes a screen after the open sheet is gone, so Back does not come to the sheet's page twice. */
  goAfterSheet: (sub: string, opts?: { replace?: boolean }) => void;
  back: (fallback: string) => void;
  say: (text: string) => void;
  call: (lead: Lead) => void;
  /** Shows a saved change at once; the list is read again behind it. */
  patchLead: (id: string, patch: Partial<Lead>) => void;
  /** A lead just added, before the list is read again. */
  putLead: (lead: Lead) => void;
  refresh: () => void;
  nextDue: (exceptId?: string) => Lead | null;
};

const Ctx = createContext<LeadsAppValue | null>(null);
export function useLeadsApp(): LeadsAppValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("Leads app screen outside LeadsAppProvider");
  return v;
}

const POLL_MS = 60_000;
export const leadsAppListKey = (orgId: string | undefined, userId: string | undefined) => ["leads-app", "list", orgId, userId] as const;

const personKey = (orgId: string, userId: string) => `leads-app:person:${orgId}:${userId}`;
function readPerson(orgId: string, userId: string): string | null {
  try {
    return localStorage.getItem(personKey(orgId, userId));
  } catch {
    return null;
  }
}

export function LeadsAppProvider({
  org,
  shopName,
  shopLogo,
  settings,
  userId,
  staff,
  isOwner,
  children,
}: {
  org: { id: string; slug: string };
  shopName: string;
  shopLogo: string | null;
  settings: unknown;
  userId: string;
  staff: LeadsAppStaff | null;
  isOwner: boolean;
  children: ReactNode;
}) {
  const orgId = org.id;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const seesAll = isOwner || !!staff?.seeAll;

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
  const today = format(now, "yyyy-MM-dd");

  // ── Data ──────────────────────────────────────────────────────────────────────────────
  const list = useQuery({
    queryKey: leadsAppListKey(orgId, userId),
    queryFn: () => fetchLeadsWithStages(orgId),
    staleTime: 10_000,
    refetchInterval: POLL_MS,
    refetchOnWindowFocus: true,
  });
  const done = useQuery({
    queryKey: ["leads-app", "done", orgId, userId, today],
    queryFn: () => fetchFollowedUpSince(orgId, startOfDay(new Date()).toISOString()),
    staleTime: 10_000,
    refetchInterval: POLL_MS,
  });
  const staffQuery = useActiveStaff();
  const messages = useQuery({
    queryKey: ["leads-app", "messages", orgId],
    queryFn: () => fetchLeadMessages(orgId),
    staleTime: 5 * 60_000,
  });
  const { settings: whatsApp } = useWhatsAppAPI();

  // Live: a lead given by the owner, or changed on another phone, shows without Refresh.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const changed = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void queryClient.invalidateQueries({ queryKey: ["leads-app"] }), 800);
    };
    let connectedBefore = false;
    const channel = supabase
      .channel(`leads-app-live-${orgId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "leads", filter: `organization_id=eq.${orgId}` }, changed)
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        // Back after a dropped connection: changes meanwhile sent no event.
        if (connectedBefore) changed();
        connectedBefore = true;
      });
    return () => {
      if (timer) clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [orgId, queryClient]);

  const leads = useMemo(() => list.data?.leads ?? [], [list.data]);
  const staffList = useMemo(() => staffQuery.data ?? [], [staffQuery.data]);
  const names = useMemo(() => {
    const m = new Map(staffList.map((s) => [s.id, s.employee_name]));
    if (staff) m.set(staff.employeeId, staff.employeeName);
    return m;
  }, [staffList, staff]);
  const staffName = useCallback((id: string | null) => (id ? names.get(id) ?? "Staff" : "Nobody yet"), [names]);

  // Whose leads: the owner starts with everyone, staff who see all start with their own.
  const [picked, setPicked] = useState<string | null>(() => readPerson(orgId, userId));
  const person = !seesAll ? "" : picked ?? (isOwner ? "" : staff?.employeeId ?? "");
  const setPerson = useCallback(
    (id: string) => {
      setPicked(id);
      try {
        localStorage.setItem(personKey(orgId, userId), id);
      } catch {
        /* storage blocked: the choice lasts until the app closes */
      }
    },
    [orgId, userId],
  );
  const shown = useMemo(() => (person ? leads.filter((l) => l.assigned_employee_id === person) : leads), [leads, person]);

  const doneToday = useMemo(() => {
    const ids = new Set((done.data ?? []).map((r) => r.lead_id));
    return shown.filter((l) => ids.has(l.id) && !(isLeadActive(l.status) && l.follow_up_date && l.follow_up_date <= today)).length;
  }, [done.data, shown, today]);

  // ── Messages at the bottom ────────────────────────────────────────────────────────────
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback((text: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(text);
    toastTimer.current = setTimeout(() => setToast(""), 3600);
  }, []);
  useEffect(() => () => void (toastTimer.current && clearTimeout(toastTimer.current)), []);
  // Just above the buttons of the screen or sheet on top, and gone at the next tap.
  const [toastUp, setToastUp] = useState(100);
  useEffect(() => {
    if (!toast) return;
    const place = () => {
      const footEls = [...document.querySelectorAll<HTMLElement>(".la-foot")].filter((el) => el.offsetHeight > 0);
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

  // ── Moving between screens ────────────────────────────────────────────────────────────
  const [sheet, setSheet] = useState<LeadsSheet | null>(null);
  const openSheet = useCallback((s: LeadsSheet) => setSheet(s), []);
  const closeSheet = useCallback(() => setSheet(null), []);
  const path = useCallback((sub: string) => `${leadsAppHomePath(org.slug)}${sub ? `/${sub}` : ""}`, [org.slug]);
  const go = useCallback(
    (sub: string, opts?: { replace?: boolean }) => navigate(path(sub), { replace: opts?.replace === true }),
    [navigate, path],
  );
  const goAfterSheet = useCallback(
    (sub: string, opts?: { replace?: boolean }) => {
      setSheet(null);
      // The sheet takes its own step off the phone's Back list first (src/lib/overlayBack.ts).
      setTimeout(() => navigate(path(sub), { replace: opts?.replace === true }), 90);
    },
    [navigate, path],
  );
  const back = useCallback(
    (fallback: string) => {
      const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
      if (idx > 0) navigate(-1);
      else navigate(path(fallback), { replace: true });
    },
    [navigate, path],
  );

  // ── Leads ─────────────────────────────────────────────────────────────────────────────
  const patchLead = useCallback(
    (id: string, patch: Partial<Lead>) => {
      queryClient.setQueryData<Awaited<ReturnType<typeof fetchLeadsWithStages>>>(leadsAppListKey(orgId, userId), (old) =>
        old ? { ...old, leads: old.leads.map((l) => (l.id === id ? { ...l, ...patch } : l)) } : old,
      );
    },
    [queryClient, orgId, userId],
  );
  const putLead = useCallback(
    (lead: Lead) => {
      queryClient.setQueryData<Awaited<ReturnType<typeof fetchLeadsWithStages>>>(leadsAppListKey(orgId, userId), (old) =>
        old ? { ...old, leads: [lead, ...old.leads.filter((l) => l.id !== lead.id)] } : old,
      );
    },
    [queryClient, orgId, userId],
  );
  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["leads-app"] });
    // The office Leads page and the calendar, when the same login has them open.
    void queryClient.invalidateQueries({ queryKey: ["leads", orgId] });
    void queryClient.invalidateQueries({ queryKey: ["planner-lead-follow-ups"] });
  }, [queryClient, orgId]);

  const call = useCallback(
    (lead: Lead) => {
      const digits = mobileDigits(lead.mobile);
      if (!digits) {
        say(`Add ${lead.name}'s mobile number first`);
        return;
      }
      window.location.href = `tel:${digits.length === 10 ? digits : `+${digits}`}`;
      // Back from the call, the result is one tap away.
      setSheet({ kind: "follow", leadId: lead.id });
    },
    [say],
  );

  const nextDue = useCallback(
    (exceptId?: string) => {
      const due = todayLists(shown, today);
      return [...due.late, ...due.today].find((l) => l.id !== exceptId) ?? null;
    },
    [shown, today],
  );

  const value: LeadsAppValue = {
    orgId,
    slug: org.slug,
    shopName,
    shopLogo,
    settings,
    userId,
    staff,
    isOwner,
    seesAll,
    maxDiscount: isOwner ? null : staff?.maxDiscount ?? null,
    today,
    now,
    leads,
    shown,
    loading: list.isLoading,
    failed: list.isError && !list.data,
    missingSql: list.data === null || list.data?.hasStages === false,
    reload: () => void queryClient.invalidateQueries({ queryKey: ["leads-app"] }),
    person,
    setPerson,
    staffList,
    staffName,
    doneToday,
    messages: messages.data ?? {},
    shopWhatsApp: !!whatsApp?.is_active && isWappConnectSendProvider(whatsApp.send_provider),
    sheet,
    openSheet,
    closeSheet,
    path,
    go,
    goAfterSheet,
    back,
    say,
    call,
    patchLead,
    putLead,
    refresh,
    nextDue,
  };

  return (
    <Ctx.Provider value={value}>
      {children}
      {toast &&
        createPortal(
          <div className="leads-app la-toast-wrap" style={{ bottom: toastUp }}>
            <div role="status" className="la-toast">
              {toast}
            </div>
          </div>,
          document.body,
        )}
    </Ctx.Provider>
  );
}

/** Late follow-ups of a list (for the bell and the 6 PM reminder). */
export const lateCount = (leads: readonly Lead[], today: string) => leads.filter((l) => leadDue(l, today).late).length;
