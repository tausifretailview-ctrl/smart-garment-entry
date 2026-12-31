import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useAuth } from "@/contexts/AuthContext";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { openTeamChat } from "@/hooks/useShopChat";
import { alertTapPlace } from "@/lib/ownerAlertTap";
import { shopDisplayName } from "@/lib/shopShortName";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  dismissOwnerAlertsPrompt,
  enableOwnerAlertsOnThisPhone,
  isOwnerAlertsApp,
  isOwnerPushSupported,
  listenForOwnerAlertTaps,
  ownerAlertErrorText,
  refreshOwnerAlertsToken,
  shouldOfferOwnerAlertsPrompt,
} from "@/lib/ownerPush";

/** Wait after login before asking, so the prompt doesn't cover the first screen while it loads. */
const PROMPT_DELAY_MS = 4_000;

/**
 * Android app only: keep this phone's owner-alert token fresh, open the right
 * screen (or shop chat) when an alert is tapped, and ask an admin once whether to turn alerts on.
 * Renders nothing on web / Electron.
 */
export function OwnerPushBridge() {
  const { currentOrganization, organizationRole, organizations, hasResolvedOrganizations, switchOrganization } = useOrganization();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { orgNavigate } = useOrgNavigation();
  const navigateRef = useRef(orgNavigate);
  navigateRef.current = orgNavigate;
  const orgId = currentOrganization?.id;
  const userId = user?.id;
  const [promptOpen, setPromptOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // A tapped alert (its screen, or the chat to open), opened once the shop has loaded (a cold
  // start would otherwise be sent back to the home screen by the startup redirect).
  const [tapped, setTapped] = useState<{ path?: string; chatUserId?: string; orgId: string | null } | null>(null);

  useEffect(() => {
    if (!isOwnerPushSupported() || !orgId || !userId) return;
    void refreshOwnerAlertsToken(orgId, userId);
  }, [orgId, userId]);

  useEffect(() => {
    if (!orgId || !userId || organizationRole !== "admin" || !shouldOfferOwnerAlertsPrompt()) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void isOwnerAlertsApp().then((ok) => {
        if (ok && !cancelled) setPromptOpen(true);
      });
    }, PROMPT_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [orgId, userId, organizationRole]);

  useEffect(() => {
    if (!isOwnerPushSupported()) return;
    let cleanup: (() => void) | null = null;
    let cancelled = false;
    void listenForOwnerAlertTaps(
      (path, alertOrgId) => setTapped({ path, orgId: alertOrgId }),
      (chatUserId, alertOrgId) => setTapped({ chatUserId, orgId: alertOrgId }),
    ).then((fn) => {
      if (cancelled) fn();
      else cleanup = fn;
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);

  useEffect(() => {
    if (!tapped || !orgId) return;
    // An owner of several shops gets every shop's alerts on this phone: open the alert in its
    // own shop (a bill of another shop is not found in the shop that is open).
    const place = alertTapPlace(tapped.orgId, orgId, organizations, hasResolvedOrganizations);
    if (place.kind === "wait") return;
    const timer = window.setTimeout(() => {
      setTapped(null);
      if (place.kind === "no-access") {
        toast.error("This alert is from another shop", { description: "This login cannot open that shop." });
        return;
      }
      if (place.kind === "switch") {
        switchOrganization(place.shop.id);
        navigate(`/${place.shop.slug}${tapped.path ?? ""}`);
        toast.success(`Now in ${shopDisplayName(place.shop, place.shop.slug)}`, { position: "top-center", duration: 2500 });
      } else if (tapped.path) {
        navigateRef.current(tapped.path);
      }
      // A chat message opens that chat in the panel (state is kept until the shop has loaded).
      if (tapped.chatUserId) openTeamChat(tapped.chatUserId);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [tapped, orgId, organizations, hasResolvedOrganizations, switchOrganization, navigate]);

  const notNow = () => {
    dismissOwnerAlertsPrompt();
    setPromptOpen(false);
  };

  const turnOn = async () => {
    if (!orgId || !userId) return;
    setBusy(true);
    // Answered: kept before Android is asked, so an app that closes midway does not ask again.
    dismissOwnerAlertsPrompt();
    try {
      await enableOwnerAlertsOnThisPhone(orgId, userId);
      toast.success("This phone will get owner alerts", {
        description: "Choose which alerts in Settings → Reports → Owner alerts.",
      });
      setPromptOpen(false);
    } catch (e) {
      toast.error("Could not turn on alerts", {
        description: `${ownerAlertErrorText(e)} You can try again in Settings → Reports → Owner alerts.`,
      });
      notNow();
    } finally {
      setBusy(false);
    }
  };

  if (!promptOpen) return null;

  return (
    <Dialog open={promptOpen} onOpenChange={(open) => {
        if (!open) notNow();
      }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Get shop alerts on this phone?</DialogTitle>
          <DialogDescription>
            Business report, low stock, big bills and the day-end summary, even when the app is closed. Tap Turn on, then
            choose Allow.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={busy} onClick={notNow}>
            Not now
          </Button>
          <Button disabled={busy} onClick={() => void turnOn()}>
            {busy ? "Turning on…" : "Turn on"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
