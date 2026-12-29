import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { callBulkWhatsApp } from "@/components/bulk-whatsapp/bulkWhatsAppApi";
import { callShopLink, sendBillsFromOwnNumber, type LinkAnswer } from "@/lib/data/waApp";

/** The shop's bill number, or the login's own number for bulk messages. */
export type LinkKind = "shop" | "bulk";

export const waLinkKey = (kind: LinkKind, orgId: string) => ["wa-app", "link", kind, orgId] as const;

const ask = (kind: LinkKind, orgId: string, action: "start" | "status" | "logout", phone?: string): Promise<LinkAnswer> =>
  kind === "shop" ? callShopLink(orgId, action, phone) : callBulkWhatsApp<LinkAnswer>(orgId, `session-${action}`, phone ? { phone } : {});

/** While a code or QR waits for the phone, else only to notice a logout or a return. */
const FAST_MS = 3000;
const SLOW_MS = 60_000;

/**
 * Is the number linked, and linking it. One shared answer per number (Home, Link and the bulk
 * screens show the same). `waiting` = a code or QR is out and the phone has not used it yet.
 */
export function useWaLink(kind: LinkKind, orgId: string, enabled: boolean, onLinked?: () => void) {
  const queryClient = useQueryClient();
  const [waiting, setWaiting] = useState(false);
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState<"start" | "logout" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** A code or QR asked here, and the phone has not used it yet (also after "Change number"). */
  const askedHere = useRef(false);
  /** The code the user turned away from: it stays valid on the server, but is not shown again. */
  const [leftCode, setLeftCode] = useState<string | null>(null);

  const query = useQuery({
    queryKey: waLinkKey(kind, orgId),
    queryFn: () => ask(kind, orgId, "status"),
    enabled,
    staleTime: 15_000,
    refetchInterval: waiting ? FAST_MS : SLOW_MS,
    refetchOnWindowFocus: true,
    retry: 1,
  });
  const answer = query.data;
  const status = answer?.status ?? null;

  const linkedRef = useRef(onLinked);
  linkedRef.current = onLinked;
  const linked = useCallback(async () => {
    askedHere.current = false;
    setWaiting(false);
    setExpired(false);
    if (kind === "shop") {
      await sendBillsFromOwnNumber(orgId).catch((e) => console.warn("set_whatsapp_send_provider failed:", e));
      void queryClient.invalidateQueries({ queryKey: ["whatsapp-api-settings"] });
      void queryClient.invalidateQueries({ queryKey: ["whatsapp-waiting-bills", orgId] });
    }
    void queryClient.invalidateQueries({ queryKey: ["wa-app", "shop-links"] });
    linkedRef.current?.();
  }, [kind, orgId, queryClient]);

  // The phone used the code, or the server stopped waiting for it.
  useEffect(() => {
    if (busy) return;
    if (status === "connected") {
      if (waiting || askedHere.current) void linked();
    } else if (waiting && (status === "disconnected" || status === "logged_out")) {
      askedHere.current = false;
      setWaiting(false);
      setExpired(true);
    }
  }, [waiting, busy, status, linked, query.dataUpdatedAt]);

  /** With a number: an 8-character code. Without: a QR code. */
  const start = useCallback(
    async (phone?: string) => {
      setBusy("start");
      setProblem(null);
      setExpired(false);
      try {
        // A status asked before this must not arrive after it and look like "expired".
        await queryClient.cancelQueries({ queryKey: waLinkKey(kind, orgId) });
        const res = await ask(kind, orgId, "start", phone);
        queryClient.setQueryData(waLinkKey(kind, orgId), res);
        if (res.status === "connected") await linked();
        else {
          askedHere.current = true;
          setLeftCode(null);
          setWaiting(true);
        }
      } catch (e) {
        setWaiting(false);
        setProblem(e instanceof Error ? e.message : "Could not reach the WhatsApp server");
      } finally {
        setBusy(null);
      }
    },
    [kind, orgId, queryClient, linked],
  );

  const unlink = useCallback(async (): Promise<boolean> => {
    setBusy("logout");
    setProblem(null);
    try {
      await queryClient.cancelQueries({ queryKey: waLinkKey(kind, orgId) });
      await ask(kind, orgId, "logout");
      askedHere.current = false;
      setWaiting(false);
      queryClient.setQueryData<LinkAnswer>(waLinkKey(kind, orgId), { status: "logged_out" });
      if (kind === "shop") void queryClient.invalidateQueries({ queryKey: ["whatsapp-api-settings"] });
      void queryClient.invalidateQueries({ queryKey: ["wa-app", "shop-links"] });
      return true;
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Could not unlink");
      return false;
    } finally {
      setBusy(null);
    }
  }, [kind, orgId, queryClient]);

  const code = answer?.pairingCode ?? null;
  return {
    status,
    connected: status === "connected",
    /** The server said it is not linked (not: still asking, or no answer). */
    loggedOut: status === "disconnected" || status === "logged_out",
    checking: enabled && query.isPending,
    unreachable: query.isError && !answer,
    number: answer?.connectedNumber ?? null,
    // While a new one is asked, the old code (maybe of another number) is not shown.
    code: busy === "start" ? null : code,
    qr: answer?.qr ?? null,
    sharedWith: answer?.sharedWith ?? [],
    lastDisconnect: answer?.lastDisconnect ?? null,
    waiting,
    expired,
    busy,
    problem,
    start,
    unlink,
    /** A code is already out (asked before this screen was closed): show it and watch for the phone. */
    codeOut: status === "qr" && !!code && code !== leftCode,
    watch: useCallback(() => setWaiting(true), []),
    /** Back to the number: another number, or the other way to link. */
    forget: useCallback(() => {
      setLeftCode(code);
      setWaiting(false);
      setExpired(false);
    }, [code]),
    again: () => void query.refetch(),
  };
}
export type WaLink = ReturnType<typeof useWaLink>;
