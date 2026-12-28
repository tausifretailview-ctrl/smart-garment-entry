import { useState } from "react";
import { Download, MoreVertical, Share } from "lucide-react";
import { toast } from "sonner";
import { useInstallPrompt } from "@/hooks/useInstallPrompt";

/**
 * "Install the Leads app" on the Leads login and in its settings. Android Chrome: one tap when
 * Chrome offers it, else the Chrome menu steps. iPhone: Safari Share, Add to Home Screen. Hidden
 * inside the installed app. The page must use useLeadsManifest.
 */
export function LeadsInstallCard() {
  const { isInstallable, isInstalled, canOfferInstall, isIOS, promptInstall } = useInstallPrompt();
  const [showSteps, setShowSteps] = useState(false);
  if (!canOfferInstall || isInstalled) return null;

  const install = async () => {
    if (await promptInstall()) toast.success("Leads app installed. Open it from your home screen.");
    else setShowSteps(true);
  };

  return (
    <div style={{ padding: 14, borderRadius: 18, background: "#F5F3F8" }} data-testid="leads-install-card">
      <div style={{ fontSize: 16.5, fontWeight: 650 }}>Install the Leads app</div>
      <div className="la-muted" style={{ fontSize: 14.5 }}>
        Get the violet Leads icon on this phone.
      </div>
      {isIOS ? (
        <p style={{ margin: "8px 0 0", fontSize: 15 }}>
          In Safari tap <Share size={16} style={{ display: "inline", verticalAlign: "text-bottom" }} /> <b>Share</b>, then <b>Add to Home Screen</b>.
        </p>
      ) : (
        <>
          <button type="button" className="la-ghost" style={{ width: "100%", marginTop: 10 }} onClick={() => void install()}>
            <Download size={18} />
            Install Leads app
          </button>
          {(showSteps || !isInstallable) && (
            <p className="la-muted" style={{ margin: "8px 0 0", fontSize: 14 }}>
              If no window opens: tap Chrome&apos;s <MoreVertical size={14} style={{ display: "inline", verticalAlign: "text-bottom" }} /> menu, then{" "}
              <b>Install app</b> or <b>Add to Home screen</b>.
            </p>
          )}
        </>
      )}
    </div>
  );
}
