import { useNavigate } from "react-router-dom";
import { ChevronRight, Clock3, Link2, LogOut, MonitorSmartphone, ShieldCheck, Store, Users } from "lucide-react";
import { LegalLinks } from "@/components/LegalLinks";
import { BackBar } from "@/components/leadsapp/bits";
import { formatLinkedNumber } from "@/lib/data/orgGroupWhatsApp";
import { useOrganization } from "@/contexts/OrganizationContext";
import { num, waAppHomePath } from "@/lib/waApp";
import { isWaAppMode } from "@/lib/waAppMode";
import { useWaApp } from "./WaAppContext";
import type { WaLink } from "./useWaLink";
import { WaInstallCard } from "./WaInstallCard";

const linkWords = (l: WaLink) => (l.connected ? (l.number ? formatLinkedNumber(l.number) : "Linked") : l.checking ? "Checking" : l.unreachable ? "Could not check" : "Not linked");

export function SettingsScreen({ onLogout }: { onLogout: () => void }) {
  const { scope, back, go, access, slug, shopNumber, shopLink, bulkLink, setShopsOpen } = useWaApp();
  const navigate = useNavigate();
  // The software owner's view: the way back to a shop of the same login, when it has one.
  const own = useOrganization().currentOrganization;
  const shopWords = shopNumber.kind === "own" ? linkWords(shopLink) : shopNumber.kind === "main" ? `Through ${shopNumber.name}` : shopNumber.kind === "meta" ? "WhatsApp Business API" : shopNumber.kind === "wappconnect" ? "WappConnect" : "Checking";
  const row = (icon: React.ReactNode, title: string, sub: string | null, onClick: () => void, color?: string) => (
    <button type="button" className="la-line-btn" style={{ minHeight: 60, color }} onClick={onClick}>
      {icon}
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block" }}>{title}</span>
        {sub && (
          <span className="la-muted la-one" style={{ display: "block", fontSize: 14.5, fontWeight: 400 }}>
            {sub}
          </span>
        )}
      </span>
      {!color && <ChevronRight size={19} color="#667781" />}
    </button>
  );
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }} data-testid="wa-settings">
      <BackBar title="Settings" sub={scope.name} onBack={() => back("")} />
      <main className="la-scroll" style={{ paddingBottom: 28 }}>
        {(access.manage || access.bulk) && (
          <section className="la-panel" style={{ padding: "0 16px" }}>
            {access.manage && row(<Link2 size={21} />, "Shop’s WhatsApp number", shopWords, () => go("link"))}
            {access.bulk && row(<Users size={21} />, "My number for bulk messages", linkWords(bulkLink), () => go("link?number=bulk"))}
            {access.manage && (shopNumber.kind === "own" || shopNumber.kind === "main") && row(<Clock3 size={21} />, "Waiting bills", "Not sent while WhatsApp was logged out", () => go("waiting"))}
          </section>
        )}
        <section className="la-panel" style={{ padding: "0 16px" }}>
          {scope.choices.length > 1 && row(<Store size={21} />, "Change shop", scope.all ? "All shops together now" : `${num(scope.choices.length)} shops`, () => setShopsOpen(true))}
          {scope.every && own && row(<Store size={21} />, "Open my own shop", own.name, () => navigate(waAppHomePath(own.slug), { replace: true }))}
          {scope.every && !isWaAppMode() && row(<ShieldCheck size={21} />, "Open Platform Admin", "All organizations and users", () => navigate("/platform-admin"))}
          {!scope.every && !isWaAppMode() && row(<MonitorSmartphone size={21} />, "Open Ezzy ERP", "Bills, stock and reports", () => navigate(`/${slug}`))}
          {row(<LogOut size={21} />, "Log out of this app", null, onLogout, "#B3261A")}
        </section>
        <div className="la-muted" style={{ padding: "8px 20px 0", fontSize: 14.5 }}>
          Logging out of this app does not unlink your WhatsApp. Bills keep going.
        </div>
        <WaInstallCard card />
        <LegalLinks className="mt-4" />
      </main>
    </div>
  );
}
