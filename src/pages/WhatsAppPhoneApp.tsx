import { useEffect, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import { ChartNoAxesColumn, House, Link2, Megaphone, MessageCircleReply, MessagesSquare, type LucideIcon } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useSettings } from "@/hooks/useSettings";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { useWaAppManifest } from "@/hooks/useWaAppManifest";
import { shopDisplayName } from "@/lib/shopShortName";
import { canOpenWaApp, num, WA_APP_NAME, waAppAccess, waAppLoginPath } from "@/lib/waApp";
import { writeWaAppBootBrand } from "@/lib/waAppBootBrand";
import { isBulkWhatsAppEnabled } from "@/utils/whatsappFeatureSwitches";
import { AnalysisScreen } from "@/components/waapp/AnalysisScreen";
import { Bubbles, MessagesMark } from "@/components/waapp/bits";
import { ChatScreen } from "@/components/waapp/BulkChatScreen";
import { BulkScreen, CampaignScreen } from "@/components/waapp/BulkScreens";
import { CustomersScreen } from "@/components/waapp/CustomersScreen";
import { HomeScreen } from "@/components/waapp/HomeScreen";
import { InboxScreen, NewChatScreen, ShopChatScreen } from "@/components/waapp/InboxScreens";
import { LinkScreen } from "@/components/waapp/LinkScreen";
import { MessagesScreen } from "@/components/waapp/MessagesScreen";
import { NewBulkScreen } from "@/components/waapp/NewBulkScreen";
import { NewMessageButton } from "@/components/waapp/NewMessageButton";
import { SettingsScreen, ShopsSheet } from "@/components/waapp/SettingsScreen";
import { useWaAppShops, type WaAppShops } from "@/components/waapp/useWaAppShops";
import { useInboxLive, useInboxUnread } from "@/components/waapp/useWaInbox";
import { WaAppBootSplash } from "@/components/waapp/WaAppBootSplash";
import { WaAppProvider, useWaApp } from "@/components/waapp/WaAppContext";
import { WaitingBillsScreen } from "@/components/waapp/WaitingBillsScreen";
import "@/components/leadsapp/leadsApp.css";
import "@/components/waapp/waApp.css";

/**
 * WhatsApp phone app ("Ezzy Messages", Dec 2026): /{shop}/whatsapp-app. The shop's message logs
 * and analysis, the Inbox (customers' replies, answering them, a new message to a customer), linking WhatsApp again with an 8-letter code when it is logged out, bills that
 * waited, and bulk messages where the shop has them. Same server (Railway), tables, limits and
 * User Rights as the computer's WhatsApp Logs, Settings → WhatsApp and Bulk WhatsApp; no SQL of
 * its own. Screens are in src/components/waapp/.
 */

function Notice({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="leads-app wa-app la-back">
      <div className="la-phone" style={{ background: "var(--la-night)", alignItems: "center", justifyContent: "center", padding: 20 }}>
        <Bubbles size={640} style={{ left: "50%", top: -120, marginLeft: -320 }} />
        <div style={{ position: "relative", width: "100%", padding: 24, borderRadius: 26, background: "#fff", textAlign: "center" }}>
          <div style={{ display: "flex", justifyContent: "center" }}>
            <MessagesMark size={64} />
          </div>
          <h1 style={{ margin: "14px 0 0", fontSize: 23, lineHeight: 1.15, fontWeight: 700 }}>{title}</h1>
          <p className="la-muted" style={{ margin: "8px 0 0" }}>
            {text}
          </p>
          {children && <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 18 }}>{children}</div>}
        </div>
      </div>
    </div>
  );
}

type Tab = { sub: string; label: string; icon: LucideIcon; count?: number };

/** Home, Inbox, Messages, Analysis and Bulk (or Link): what this login may use, five at most. */
function BottomBar() {
  const { access, path, go } = useWaApp();
  const { pathname } = useLocation();
  const here = pathname.replace(/\/+$/, "");
  const unread = useInboxUnread();
  const tabs: Tab[] = [{ sub: "", label: "Home", icon: House }];
  if (access.inbox || access.bulk) tabs.push({ sub: "inbox", label: "Inbox", icon: MessageCircleReply, count: unread });
  if (access.logs) tabs.push({ sub: "messages", label: "Messages", icon: MessagesSquare });
  tabs.push({ sub: "analysis", label: "Analysis", icon: ChartNoAxesColumn });
  if (access.bulk) tabs.push({ sub: "bulk", label: "Bulk", icon: Megaphone });
  else if (access.manage) tabs.push({ sub: "link", label: "Link", icon: Link2 });
  return (
    <nav className="la-nav" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }} aria-label="Main">
      {tabs.map((t) => {
        const on = here === path(t.sub);
        return (
          <button key={t.label} type="button" className="la-nav-btn" aria-current={on ? "page" : undefined} onClick={() => !on && go(t.sub, { replace: here !== path("") })}>
            <span style={{ position: "relative" }}>
              <t.icon size={23} />
              {!!t.count && (
                <span className="wa-count" style={{ position: "absolute", top: -4, right: 2 }}>
                  {num(t.count)}
                </span>
              )}
            </span>
            {t.label}
          </button>
        );
      })}
    </nav>
  );
}

const withBar = (screen: ReactNode, plus?: "all" | "chat" | "bulk") => (
  <>
    {screen}
    {plus && <NewMessageButton kind={plus} />}
    <BottomBar />
  </>
);

function Screens({ shops, onLogout }: { shops: WaAppShops; onLogout: () => void }) {
  const { access, path, shopsOpen } = useWaApp();
  const linkTab = access.manage && !access.bulk;
  // Staff with the Inbox right alone: the Inbox is the whole app, without a bar.
  const inboxOnly = access.inbox && !access.logs && !access.bulk;
  const inbox = inboxOnly ? (
    <>
      <InboxScreen only />
      <NewMessageButton kind="chat" alone />
    </>
  ) : (
    withBar(<InboxScreen />, "chat")
  );
  useInboxLive();
  return (
    <div className="leads-app wa-app la-back" data-testid="wa-app">
      <div className="la-phone">
        <Routes>
          <Route index element={inboxOnly ? inbox : withBar(<HomeScreen />, "all")} />
          {(access.inbox || access.bulk) && <Route path="inbox" element={inbox} />}
          {access.inbox && (
            <>
              <Route path="inbox/new" element={<NewChatScreen />} />
              <Route path="inbox/:phone" element={<ShopChatScreen />} />
            </>
          )}
          {access.logs && <Route path="messages" element={withBar(<MessagesScreen />, "all")} />}
          {!inboxOnly && <Route path="analysis" element={withBar(<AnalysisScreen />)} />}
          {(access.manage || access.bulk) && <Route path="link" element={linkTab ? withBar(<LinkScreen tab />) : <LinkScreen tab={false} />} />}
          {access.manage && <Route path="waiting" element={<WaitingBillsScreen />} />}
          {access.bulk && (
            <>
              <Route path="bulk" element={withBar(<BulkScreen />, "bulk")} />
              <Route path="bulk/new" element={<NewBulkScreen />} />
              <Route path="bulk/new/customers" element={<CustomersScreen />} />
              <Route path="bulk/replies" element={<Navigate to={`${path("inbox")}?show=bulk`} replace />} />
              <Route path="bulk/replies/:id" element={<ChatScreen />} />
              <Route path="bulk/:id" element={<CampaignScreen />} />
            </>
          )}
          <Route path="settings" element={<SettingsScreen shops={shops} onLogout={onLogout} />} />
          <Route path="*" element={<Navigate to={path("")} replace />} />
        </Routes>
        {shopsOpen && <ShopsSheet shops={shops} />}
      </div>
    </div>
  );
}

export default function WhatsAppPhoneApp() {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  const { user, loading: authLoading, signOut } = useAuth();
  const { currentOrganization: org, organizationRole, loading: orgLoading } = useOrganization();
  const { data: settings, isPending: settingsLoading, isError: settingsFailed, refetch } = useSettings();
  const { permissions, loading: permissionsLoading } = useUserPermissions();
  const shops = useWaAppShops();

  useWaAppManifest(orgSlug, org?.name);

  // Shop logo + name: the header, and the loading screen of the next opening.
  const shop = settings as { bill_barcode_settings?: { logo_url?: string; login_display_name?: string } | null; business_name?: string | null; sale_settings?: unknown } | null | undefined;
  const shopLogo = shop?.bill_barcode_settings?.logo_url || null;
  const shopName = shop?.bill_barcode_settings?.login_display_name || shop?.business_name || (org ? shopDisplayName(org, org.name) : "");
  const slug = org?.slug;
  useEffect(() => {
    if (!settings || !slug || !shopName) return;
    writeWaAppBootBrand({ slug, name: shopName, logo: shopLogo });
  }, [settings, slug, shopName, shopLogo]);
  useEffect(() => {
    document.title = org?.name ? `${WA_APP_NAME} · ${org.name}` : WA_APP_NAME;
  }, [org?.name]);

  if (authLoading) return <WaAppBootSplash />;
  if (!user) return <Navigate to={waAppLoginPath(orgSlug ?? "")} replace />;
  if (orgLoading || !org || permissionsLoading || (settingsLoading && !settingsFailed)) return <WaAppBootSplash />;

  const access = waAppAccess({
    role: organizationRole,
    organizationType: org.organization_type,
    permissions,
    bulkEnabled: isBulkWhatsAppEnabled(shop?.sale_settings),
  });
  const logout = () => void signOut();

  if (!canOpenWaApp(access)) {
    return (
      <Notice
        title={settingsFailed ? "No connection" : "Not turned on for you"}
        text={settingsFailed ? "Could not load the shop. Check the internet and try again." : `Ask the owner of ${shopName || "the shop"} to give you WhatsApp Logs, WhatsApp Inbox or Bulk WhatsApp in User Rights.`}
      >
        <button type="button" className="la-cta" onClick={() => (settingsFailed ? void refetch() : window.location.reload())}>
          {settingsFailed ? "Try again" : "Check again"}
        </button>
        {shops.shops
          .filter((s) => s.id !== org.id)
          .map((s) => (
            <button key={s.id} type="button" className="la-cta-2" onClick={() => shops.openShop(s.id)}>
              Open {s.name}
            </button>
          ))}
        <button type="button" className="la-cta-2" onClick={logout}>
          Log out
        </button>
      </Notice>
    );
  }

  return (
    // `key`: another shop starts fresh, nothing kept from the last shop.
    <WaAppProvider
      key={org.id}
      org={{ id: org.id, slug: org.slug }}
      shopName={shopName}
      shopLogo={shopLogo}
      userId={user.id}
      access={access}
      role={organizationRole}
      whatsappOnlyShop={org.organization_type === "whatsapp"}
    >
      <Screens shops={shops} onLogout={logout} />
    </WaAppProvider>
  );
}
