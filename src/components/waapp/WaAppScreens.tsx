import type { ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { ChartNoAxesColumn, House, Link2, Megaphone, MessageCircleReply, MessagesSquare, type LucideIcon } from "lucide-react";
import { num } from "@/lib/waApp";
import { AnalysisScreen } from "./AnalysisScreen";
import { Bubbles, MessagesMark } from "./bits";
import { ChatScreen } from "./BulkChatScreen";
import { BulkScreen, CampaignScreen } from "./BulkScreens";
import { CustomersScreen } from "./CustomersScreen";
import { HomeScreen } from "./HomeScreen";
import { InboxScreen, NewChatScreen, ShopChatScreen } from "./InboxScreens";
import { LinkScreen } from "./LinkScreen";
import { MessagesScreen } from "./MessagesScreen";
import { NewBulkScreen } from "./NewBulkScreen";
import { NewMessageButton } from "./NewMessageButton";
import { ShopsSheet } from "./ScopeSheet";
import { SettingsScreen } from "./SettingsScreen";
import { useInboxLive, useInboxUnread } from "./useWaInbox";
import { useWaApp } from "./WaAppContext";
import { WaitingBillsScreen } from "./WaitingBillsScreen";
import "@/components/leadsapp/leadsApp.css";
import "./waApp.css";

/** The app's screens and bottom bar: of a shop (WhatsAppPhoneApp) and of every shop (WhatsAppOwnerApp). */

export function Notice({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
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

/**
 * Home, Inbox, Messages, Analysis and Bulk (or Link): what this login may use, five at most. Bulk
 * and Link belong to one shop, so they are away while all shops are on the screens.
 */
function BottomBar() {
  const { scope, access, path, go } = useWaApp();
  const { pathname } = useLocation();
  const here = pathname.replace(/\/+$/, "");
  const unread = useInboxUnread();
  const tabs: Tab[] = [{ sub: "", label: "Home", icon: House }];
  if (scope.inbox.length || scope.bulk.length) tabs.push({ sub: "inbox", label: "Inbox", icon: MessageCircleReply, count: unread });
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

export function Screens({ onLogout }: { onLogout: () => void }) {
  const { scope, access, path, shopsOpen } = useWaApp();
  const linkTab = access.manage && !access.bulk;
  // Staff with the Inbox right alone: the Inbox is the whole app, without a bar.
  const inboxOnly = access.inbox && !access.logs && !access.bulk && scope.bulk.length === 0;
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
          {(access.inbox || scope.bulk.length > 0) && <Route path="inbox" element={inbox} />}
          {access.inbox && (
            <>
              {!scope.every && <Route path="inbox/new" element={<NewChatScreen />} />}
              <Route path="inbox/:phone" element={<ShopChatScreen />} />
            </>
          )}
          {access.logs && <Route path="messages" element={withBar(<MessagesScreen />, "all")} />}
          {!inboxOnly && <Route path="analysis" element={withBar(<AnalysisScreen />)} />}
          {(access.manage || access.bulk) && <Route path="link" element={linkTab ? withBar(<LinkScreen tab />) : <LinkScreen tab={false} />} />}
          {access.manage && <Route path="waiting" element={<WaitingBillsScreen />} />}
          {scope.bulk.length > 0 && <Route path="bulk/replies/:id" element={<ChatScreen />} />}
          {access.bulk && (
            <>
              <Route path="bulk" element={withBar(<BulkScreen />, "bulk")} />
              <Route path="bulk/new" element={<NewBulkScreen />} />
              <Route path="bulk/new/customers" element={<CustomersScreen />} />
              <Route path="bulk/replies" element={<Navigate to={`${path("inbox")}?show=bulk`} replace />} />
              <Route path="bulk/:id" element={<CampaignScreen />} />
            </>
          )}
          <Route path="settings" element={<SettingsScreen onLogout={onLogout} />} />
          <Route path="*" element={<Navigate to={path("")} replace />} />
        </Routes>
        {shopsOpen && <ShopsSheet />}
      </div>
    </div>
  );
}
