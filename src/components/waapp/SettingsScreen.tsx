import { useNavigate } from "react-router-dom";
import { Check, ChevronRight, Clock3, Link2, LogOut, MonitorSmartphone, Store, Users } from "lucide-react";
import { LegalLinks } from "@/components/LegalLinks";
import { BackBar } from "@/components/leadsapp/bits";
import { formatLinkedNumber } from "@/lib/data/orgGroupWhatsApp";
import { overlaysClosed } from "@/lib/overlayBack";
import { initials } from "@/lib/waApp";
import { isWaAppMode } from "@/lib/waAppMode";
import { useWaApp } from "./WaAppContext";
import { WaSheet } from "./bits";
import type { WaLink } from "./useWaLink";
import { WaInstallCard } from "./WaInstallCard";
import type { WaAppShops } from "./useWaAppShops";

const linkWords = (l: WaLink) => (l.connected ? (l.number ? formatLinkedNumber(l.number) : "Linked") : l.checking ? "Checking" : l.unreachable ? "Could not check" : "Not linked");

export function SettingsScreen({ shops, onLogout }: { shops: WaAppShops; onLogout: () => void }) {
  const { back, go, access, slug, shopName, shopNumber, shopLink, bulkLink, setShopsOpen } = useWaApp();
  const navigate = useNavigate();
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
      <BackBar title="Settings" sub={shopName} onBack={() => back("")} />
      <main className="la-scroll" style={{ paddingBottom: 28 }}>
        <section className="la-panel" style={{ padding: "0 16px" }}>
          {access.manage && row(<Link2 size={21} />, "Shop’s WhatsApp number", shopWords, () => go("link"))}
          {access.bulk && row(<Users size={21} />, "My number for bulk messages", linkWords(bulkLink), () => go("link?number=bulk"))}
          {access.manage && (shopNumber.kind === "own" || shopNumber.kind === "main") && row(<Clock3 size={21} />, "Waiting bills", "Not sent while WhatsApp was logged out", () => go("waiting"))}
        </section>
        <section className="la-panel" style={{ padding: "0 16px" }}>
          {shops.shops.length > 1 && row(<Store size={21} />, "Change shop", `${shops.shops.length} shops`, () => setShopsOpen(true))}
          {!isWaAppMode() && row(<MonitorSmartphone size={21} />, "Open Ezzy ERP", "Bills, stock and reports", () => navigate(`/${slug}`))}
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

export function ShopsSheet({ shops }: { shops: WaAppShops }) {
  const { orgId, shopName, setShopsOpen } = useWaApp();
  return (
    <WaSheet title="Change shop" onClose={() => setShopsOpen(false)} testId="wa-shops">
      <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingBottom: 12 }}>
        {shops.shops.map((s) => {
          const here = s.id === orgId;
          return (
            <button
              key={s.id}
              type="button"
              className="wa-pickcard"
              aria-pressed={here}
              onClick={() => {
                setShopsOpen(false);
                if (!here) void overlaysClosed().then(() => shops.openShop(s.id));
              }}
            >
              <span className="wa-ava" style={here ? { background: "var(--la-violet)", color: "#fff" } : undefined}>
                {initials(here ? shopName : s.name)}
              </span>
              <span style={{ flex: 1, fontSize: 17, fontWeight: 650 }}>{here ? shopName : s.name}</span>
              {here ? <Check size={21} color="#00705C" /> : <ChevronRight size={19} color="#667781" />}
            </button>
          );
        })}
        {shops.shops.length <= 1 && (
          <div className="la-muted" style={{ fontSize: 15 }}>
            This login has one shop.
          </div>
        )}
      </div>
    </WaSheet>
  );
}
