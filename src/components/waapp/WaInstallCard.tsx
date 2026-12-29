import { useState } from "react";
import { Download, MoreVertical, Share } from "lucide-react";
import { useInstallPrompt } from "@/hooks/useInstallPrompt";
import { WA_APP_NAME } from "@/lib/waApp";

/** "Put this app on the phone", hidden inside the installed app. `card` = on the grey page. The page must use useWaAppManifest. */
export function WaInstallCard({ card }: { card?: boolean }) {
  const { isInstallable, isInstalled, canOfferInstall, isIOS, promptInstall } = useInstallPrompt();
  const [showSteps, setShowSteps] = useState(false);
  if (!canOfferInstall || isInstalled) return null;
  return (
    <div className={card ? "la-panel" : undefined} style={card ? undefined : { padding: 14, borderRadius: 18, background: "var(--la-page)" }} data-testid="wa-install-card">
      <div style={{ fontSize: 16.5, fontWeight: 650 }}>Install {WA_APP_NAME}</div>
      <div className="la-muted" style={{ fontSize: 14.5 }}>
        Get the green icon on this phone.
      </div>
      {isIOS ? (
        <p style={{ margin: "8px 0 0", fontSize: 15 }}>
          In Safari tap <Share size={16} style={{ display: "inline", verticalAlign: "text-bottom" }} /> <b>Share</b>, then <b>Add to Home Screen</b>.
        </p>
      ) : (
        <>
          <button type="button" className="la-ghost" style={{ width: "100%", marginTop: 10 }} onClick={() => void promptInstall().then((ok) => !ok && setShowSteps(true))}>
            <Download size={18} />
            Install the app
          </button>
          {(showSteps || !isInstallable) && (
            <p className="la-muted" style={{ margin: "8px 0 0", fontSize: 14 }}>
              If no window opens: tap Chrome’s <MoreVertical size={14} style={{ display: "inline", verticalAlign: "text-bottom" }} /> menu, then <b>Install app</b> or <b>Add to Home screen</b>.
            </p>
          )}
        </>
      )}
    </div>
  );
}
