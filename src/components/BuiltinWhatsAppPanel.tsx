import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, LogOut, QrCode, ShieldAlert, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { getEdgeFunctionErrorMessage } from "@/utils/edgeFunctionError";
import { WhatsAppLinkMethods, type LinkMethod } from "@/components/whatsapp/WhatsAppLinkMethods";
import { WhatsAppMessageBalance } from "@/components/whatsapp/WhatsAppMessageBalance";
import { BillCustomerGroupSettings } from "@/components/whatsapp/BillCustomerGroupSettings";
import { describeMainLogin, fetchOrgGroupWhatsApp } from "@/lib/data/orgGroupWhatsApp";

type GatewayStatus = "connected" | "connecting" | "qr" | "disconnected" | "logged_out";

interface ControlResponse {
  success?: boolean;
  status?: GatewayStatus;
  qr?: string | null;
  pairingCode?: string | null;
  connectedNumber?: string | null;
  /** Other shops where this same phone number is linked too. */
  sharedWith?: string[];
  error?: string;
}

/** While the QR is on screen: how soon the page notices the scan. */
const POLL_MS = 2000;
/** Asked for, but no QR or code yet. */
const POLL_NO_QR_MS = 1000;

const STATUS_LABELS: Record<GatewayStatus, string> = {
  connected: "Connected",
  connecting: "Connecting…",
  qr: "Waiting for scan or code",
  disconnected: "Not connected",
  logged_out: "Not connected",
};

/** "Ezzy ERP WhatsApp" setup: link the shop's own number by scanning a QR (no third-party service). */
export function BuiltinWhatsAppPanel({
  lastStatus,
  onStatus,
}: {
  lastStatus?: string | null;
  /**
   * The live link status from the WhatsApp server. Settings enables "Enable WhatsApp API
   * Integration" on it: in a new shop the saved status can still be empty right after linking.
   */
  onStatus?: (status: GatewayStatus | null) => void;
}) {
  const { currentOrganization } = useOrganization();
  const queryClient = useQueryClient();
  const orgId = currentOrganization?.id;
  const [status, setStatus] = useState<GatewayStatus | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [method, setMethod] = useState<LinkMethod>("qr");
  const [number, setNumber] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Connect was clicked and its answer is not here yet. */
  const [asking, setAsking] = useState(false);
  /** A QR of this try was on screen: when it goes and the server is connecting, the phone scanned it. */
  const [qrShown, setQrShown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [polling, setPolling] = useState(false);
  const [sharedWith, setSharedWith] = useState<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Counts Connect / Disconnect clicks: a status asked before the click must not replace its answer. */
  const actionSeq = useRef(0);

  // Common WhatsApp (SQL 106): this shop sends through its group's main shop login, so there is
  // nothing to link here. Before that SQL is run the read fails and the shop links as before.
  const { data: common } = useQuery({
    queryKey: ["org-group-whatsapp", orgId],
    enabled: !!orgId,
    staleTime: 30_000,
    retry: false,
    queryFn: () => fetchOrgGroupWhatsApp(supabase as never, orgId!).catch(() => null),
  });
  const usesMain = common?.uses_main === true;

  const call = useCallback(
    async (action: "start" | "status" | "logout", phone?: string): Promise<ControlResponse> => {
      const { data, error } = await supabase.functions.invoke("whatsapp-gateway-proxy", {
        body: { action, organizationId: orgId, ...(phone ? { phone } : {}) },
      });
      if (error) throw new Error(await getEdgeFunctionErrorMessage(error, data, "Gateway request failed"));
      return (data ?? {}) as ControlResponse;
    },
    [orgId],
  );

  const lastStatusRef = useRef(lastStatus);
  lastStatusRef.current = lastStatus;
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;
  useEffect(() => {
    onStatusRef.current?.(status);
  }, [status]);

  const apply = useCallback((res: ControlResponse) => {
    setStatus(res.status ?? null);
    setQr(res.qr ?? null);
    if (res.qr) setQrShown(true);
    setPairingCode(res.pairingCode ?? null);
    setNumber(res.connectedNumber ?? null);
    setSharedWith(res.sharedWith ?? []);
  }, []);

  /**
   * Linking the number means this shop sends through Ezzy ERP WhatsApp: save the provider first,
   * so the settings reload below doesn't put the dropdown back on the old saved provider.
   * In a new shop that call makes the shop's WhatsApp settings row, and the server could not save
   * "connected" before the row was there (it only updates the row; Rajhans, Dec 2026): ask for
   * the status once more so it is saved now.
   */
  const onLinked = useCallback(async () => {
    if (orgId) {
      const { error } = await supabase.rpc("set_whatsapp_send_provider", {
        p_organization_id: orgId,
        p_send_provider: "builtin",
      });
      if (error) console.warn("set_whatsapp_send_provider failed:", error);
      else await call("status").catch(() => null);
    }
    await queryClient.invalidateQueries({ queryKey: ["whatsapp-api-settings"] });
  }, [orgId, queryClient, call]);

  // Initial status
  useEffect(() => {
    if (!orgId) return;
    const seq = actionSeq.current;
    call("status")
      .then((res) => {
        // Connect was clicked before this came back: it would wipe the QR off the screen again.
        if (seq !== actionSeq.current) return;
        apply(res);
        // The server saves the status it reports; reload the saved settings when they say otherwise.
        if (res.status === "connected" && lastStatusRef.current !== "connected") {
          void queryClient.invalidateQueries({ queryKey: ["whatsapp-api-settings"] });
        }
      })
      .catch(() => {
        if (seq === actionSeq.current) setStatus("disconnected");
      });
  }, [orgId, call, apply, queryClient]);

  // Poll while waiting for the scan
  useEffect(() => {
    if (!polling || !orgId) return;
    let stopped = false;
    const tick = async () => {
      const seq = actionSeq.current;
      let next = POLL_MS;
      try {
        const res = await call("status");
        if (stopped) return;
        if (seq !== actionSeq.current) {
          timer.current = setTimeout(tick, next);
          return;
        }
        apply(res);
        if (!res.qr) next = POLL_NO_QR_MS;
        if (res.status === "connected" || res.status === "logged_out" || res.status === "disconnected") {
          setPolling(false);
          if (res.status === "connected") {
            toast.success("WhatsApp linked");
            void onLinked();
          }
          // The server stops making QR codes after a while without a scan.
          else toast.info("The QR code / link code expired. Get a new one to try again.");
          return;
        }
      } catch {
        /* keep polling */
      }
      if (!stopped) timer.current = setTimeout(tick, next);
    };
    timer.current = setTimeout(tick, POLL_NO_QR_MS);
    return () => {
      stopped = true;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [polling, orgId, call, apply, onLinked]);

  const run = async (action: "start" | "logout", phone?: string) => {
    setBusy(true);
    actionSeq.current += 1;
    setAsking(action === "start");
    setQrShown(false);
    setError(null);
    try {
      const res = await call(action, phone);
      if (action === "logout") {
        setStatus("logged_out");
        setQr(null);
        setPairingCode(null);
        setNumber(null);
        setPolling(false);
        void queryClient.invalidateQueries({ queryKey: ["whatsapp-api-settings"] });
        toast.success("WhatsApp disconnected");
      } else {
        apply(res);
        setPolling(res.status !== "connected");
        if (res.status === "connected") void onLinked();
      }
      setError(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Request failed";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };

  const connected = status === "connected";

  if (usesMain && common) {
    return (
      <div className="space-y-4" data-testid="common-whatsapp-member">
        <WhatsAppMessageBalance />
        <Alert>
          <Smartphone className="h-4 w-4" />
          <AlertTitle>This shop uses the common WhatsApp login of {common.main_name}</AlertTitle>
          <AlertDescription className="text-sm space-y-1">
            <p>
              Bills and messages of this shop go from {common.main_name}'s WhatsApp number. There is nothing to link
              here: no QR code for this shop.
            </p>
            <p className="font-medium">{describeMainLogin(common)}</p>
            <p className="text-xs text-muted-foreground">
              To link, unlink or change the number, open Settings → WhatsApp in {common.main_name}. Message templates
              and the automatic-send switches on this page stay this shop's own. Customer replies come to {common.main_name}.
            </p>
          </AlertDescription>
        </Alert>
        <Badge variant={common.main_status === "connected" ? "default" : "secondary"}>
          {common.main_status === "connected" ? "Connected through the main shop" : "Main shop not linked"}
        </Badge>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <WhatsAppMessageBalance />
      <Alert>
        <Smartphone className="h-4 w-4" />
        <AlertTitle>Ezzy ERP WhatsApp — send from your own number</AlertTitle>
        <AlertDescription className="text-sm space-y-1">
          <p>
            Click Connect WhatsApp, then on the shop phone open WhatsApp → Settings → Linked devices → Link a
            device and scan the QR below (or use Link with phone number to type a code instead). Bills, reminders and offers then go from your own number.
          </p>
          <p className="text-xs text-muted-foreground">
            After it shows Connected, turn the integration on and click Save Settings so sends use it.
          </p>
        </AlertDescription>
      </Alert>

      <Alert variant="destructive">
        <ShieldAlert className="h-4 w-4" />
        <AlertTitle>Use responsibly</AlertTitle>
        <AlertDescription className="text-xs">
          Ezzy ERP WhatsApp links through WhatsApp Web (unofficial), like WappConnect. WhatsApp may restrict or ban
          numbers used for bulk messaging or spam. Messages are spaced a few seconds apart and capped per day to
          lower that risk. For fully compliant business messaging, use the Meta WhatsApp Business API.
        </AlertDescription>
      </Alert>

      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={connected ? "default" : "secondary"}>
          {connected ? `Connected${number ? ` · +${number}` : ""}` : status ? STATUS_LABELS[status] ?? status : "Checking…"}
        </Badge>
        {!connected && (
          <Button
            type="button"
            size="sm"
            disabled={busy || !orgId}
            onClick={() => {
              setMethod("qr");
              void run("start");
            }}
          >
            {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <QrCode className="h-4 w-4 mr-2" />}
            {qr ? "Refresh QR" : "Connect WhatsApp"}
          </Button>
        )}
        {connected && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="text-destructive hover:text-destructive"
            disabled={busy}
            onClick={() => void run("logout")}
          >
            <LogOut className="h-4 w-4 mr-2" /> Disconnect
          </Button>
        )}
      </div>

      {status === "connecting" && !(method === "qr" && polling) && (
        <p className="text-sm text-muted-foreground flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> Connecting…
        </p>
      )}
      {error && <p className="text-sm text-destructive">Connection error: {error}</p>}
      {connected && sharedWith.length > 0 && (
        <Alert>
          <ShieldAlert className="h-4 w-4" />
          <AlertTitle>This number is also linked in {sharedWith.join(", ")}</AlertTitle>
          <AlertDescription className="text-xs">
            Both shops send from the same WhatsApp number, so they share its daily limit and ban risk, customer
            replies reach both shops, and it uses two of the phone's 4 linked devices. Use a separate number per
            shop if you can.
          </AlertDescription>
        </Alert>
      )}
      {!connected && !qr && lastStatus && status !== "connecting" && (
        <p className="text-xs text-muted-foreground">Last known status: {lastStatus}</p>
      )}

      {connected && <BillCustomerGroupSettings />}

      {!connected && (status || asking) && orgId && (
        <WhatsAppLinkMethods
          method={method}
          onMethodChange={setMethod}
          qr={qr}
          pairingCode={pairingCode}
          busy={busy}
          loadingQr={asking || polling ? (qrShown ? "Scanned. Linking your WhatsApp…" : "Making your QR code…") : undefined}
          onRequestCode={(phone) => void run("start", phone)}
          qrHint="Click Connect WhatsApp to get the QR code, or link with the shop's phone number instead."
        />
      )}
    </div>
  );
}
