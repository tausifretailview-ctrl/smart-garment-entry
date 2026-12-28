import { useEffect, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import { CalendarDays, ChartNoAxesColumn, Plus, Sun, Users } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useSettings } from "@/hooks/useSettings";
import { useLeadsAppAccess } from "@/hooks/useLeadsAppAccess";
import { useLeadsAppShops } from "@/hooks/useLeadsAppShops";
import { useLeadsManifest } from "@/hooks/useLeadsManifest";
import { shopDisplayName } from "@/lib/shopShortName";
import { writeLeadsBootBrand } from "@/lib/leadsBootBrand";
import { clearLeadAlarms } from "@/lib/leadReminders";
import { SQL233_HINT } from "@/lib/leadsApp";
import type { Lead } from "@/lib/data/leads";
import { LeadsAppProvider, useLeadsApp } from "@/components/leadsapp/LeadsAppContext";
import { useLeadAlerts, type LeadAlerts } from "@/components/leadsapp/useLeadAlerts";
import { LeadsBootSplash } from "@/components/leadsapp/LeadsBootSplash";
import { LeadsMark, Rings } from "@/components/leadsapp/bits";
import { TodayScreen } from "@/components/leadsapp/TodayScreen";
import { LeadsScreen } from "@/components/leadsapp/LeadsScreen";
import { LeadScreen } from "@/components/leadsapp/LeadScreen";
import { LeadFormSheet } from "@/components/leadsapp/LeadFormSheet";
import { DateSheet, FollowUpSheet } from "@/components/leadsapp/FollowUpSheets";
import { CloseLeadSheet, CustomerSheet } from "@/components/leadsapp/CloseLeadSheet";
import { WhatsAppSheet } from "@/components/leadsapp/WhatsAppSheet";
import { QuotationPreview, QuotationScreen, QuotationsScreen } from "@/components/leadsapp/QuotationScreens";
import {
  AlertsScreen,
  CalendarScreen,
  CatalogueScreen,
  MessagesScreen,
  ReportsScreen,
  RingCard,
  SettingsScreen,
  ShopsSheet,
} from "@/components/leadsapp/MoreScreens";
import "@/components/leadsapp/leadsApp.css";

/**
 * Leads app (Dec 2026, SQL 233): the phone app for Sales → Leads. /{shop}/leads-app, for a login
 * with "Leads App Access" in Employee Master (own leads only, unless "Can see all leads"); the
 * owner and managers can always open it. Whom to call today, add a lead, write the follow-up,
 * WhatsApp, quotation and catalogue, phone reminders, calendar and reports.
 * Same leads as the computer's Leads page.
 */

function Notice({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="leads-app la-back">
      <div className="la-phone" style={{ background: "#24103A", alignItems: "center", justifyContent: "center", padding: 20 }}>
        <Rings size={640} style={{ left: "50%", top: -160, marginLeft: -320 }} />
        <div style={{ position: "relative", width: "100%", padding: 24, borderRadius: 26, background: "#fff", textAlign: "center" }}>
          <div style={{ display: "flex", justifyContent: "center" }}>
            <LeadsMark size={64} />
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

const TABS = [
  { sub: "", label: "Today", icon: Sun },
  { sub: "leads", label: "Leads", icon: Users },
  { sub: "calendar", label: "Calendar", icon: CalendarDays },
  { sub: "reports", label: "Reports", icon: ChartNoAxesColumn },
] as const;

function BottomBar() {
  const { path, go, openSheet } = useLeadsApp();
  const { pathname } = useLocation();
  const here = pathname.replace(/\/+$/, "");
  const tab = (t: (typeof TABS)[number]) => {
    const on = here === path(t.sub);
    return (
      <button key={t.label} type="button" className="la-nav-btn" aria-current={on ? "page" : undefined} onClick={() => !on && go(t.sub, { replace: here !== path("") })}>
        <span>
          <t.icon size={23} />
        </span>
        {t.label}
      </button>
    );
  };
  return (
    <nav className="la-nav" aria-label="Main">
      {tab(TABS[0])}
      {tab(TABS[1])}
      <button type="button" className="la-plus" aria-label="Add lead" onClick={() => openSheet({ kind: "form" })}>
        <Plus size={28} />
      </button>
      {tab(TABS[2])}
      {tab(TABS[3])}
    </nav>
  );
}

/** A screen of one lead; the lead comes from the list this login may see. */
function OfLead({ children, onOpen }: { children: (lead: Lead, qid: string) => ReactNode; onOpen?: (id: string) => void }) {
  const { id = "", qid = "" } = useParams<{ id: string; qid: string }>();
  const { leads } = useLeadsApp();
  const lead = leads.find((l) => l.id === id);
  useEffect(() => {
    if (lead) onOpen?.(lead.id);
  }, [lead, onOpen]);
  // `key`: "Save, next lead" opens another lead on the same screen, from the top.
  return lead ? <Fresh key={`${id}:${qid}`}>{children(lead, qid)}</Fresh> : <LeadScreen lead={undefined} />;
}
const Fresh = ({ children }: { children: ReactNode }) => <>{children}</>;

function Sheets({ shops }: { shops: ReturnType<typeof useLeadsAppShops> }) {
  const { sheet, leads } = useLeadsApp();
  if (!sheet) return null;
  if (sheet.kind === "shops") return <ShopsSheet shops={shops} />;
  if (sheet.kind === "form" && !sheet.leadId) return <LeadFormSheet key="new" />;
  const lead = leads.find((l) => l.id === sheet.leadId);
  if (!lead) return null;
  switch (sheet.kind) {
    case "form":
      return <LeadFormSheet key={lead.id} lead={lead} />;
    case "follow":
      return <FollowUpSheet key={lead.id} lead={lead} />;
    case "date":
      return <DateSheet key={lead.id} lead={lead} />;
    case "close":
      return <CloseLeadSheet key={lead.id} lead={lead} start={sheet.result} />;
    case "customer":
      return <CustomerSheet key={lead.id} lead={lead} orderFrom={sheet.orderFrom} />;
    case "wa":
      return <WhatsAppSheet key={lead.id} lead={lead} message={sheet.message} quotationId={sheet.quotationId} />;
  }
}

const withBar = (screen: ReactNode) => (
  <>
    {screen}
    <BottomBar />
  </>
);

function Screens({ alerts, onLogout }: { alerts: LeadAlerts; onLogout: () => void }) {
  const { path } = useLeadsApp();
  return (
    <Routes>
      <Route index element={withBar(<TodayScreen alerts={alerts.fresh.length} />)} />
      <Route path="leads" element={withBar(<LeadsScreen />)} />
      <Route path="calendar" element={withBar(<CalendarScreen />)} />
      <Route path="reports" element={withBar(<ReportsScreen />)} />
      <Route path="lead/:id" element={<OfLead onOpen={alerts.opened}>{(lead) => <LeadScreen lead={lead} />}</OfLead>} />
      <Route path="lead/:id/quotation" element={<OfLead>{(lead) => <QuotationScreen lead={lead} />}</OfLead>} />
      <Route path="lead/:id/quotation/:qid" element={<OfLead>{(lead, qid) => <QuotationPreview lead={lead} quotationId={qid} />}</OfLead>} />
      <Route path="lead/:id/catalogue" element={<OfLead>{(lead) => <CatalogueScreen lead={lead} />}</OfLead>} />
      <Route path="settings" element={<SettingsScreen alerts={alerts} onLogout={onLogout} />} />
      <Route path="messages" element={<MessagesScreen />} />
      <Route path="quotations" element={<QuotationsScreen />} />
      <Route path="alerts" element={<AlertsScreen alerts={alerts} />} />
      <Route path="*" element={<Navigate to={path("")} replace />} />
    </Routes>
  );
}

function Inside({ onLogout, shops }: { onLogout: () => void; shops: ReturnType<typeof useLeadsAppShops> }) {
  const { missingSql, failed, loading, leads, reload } = useLeadsApp();
  const alerts = useLeadAlerts();
  if (loading && leads.length === 0) return <LeadsBootSplash />;
  if (missingSql) {
    return (
      <Notice title="One step is left" text={SQL233_HINT}>
        <button type="button" className="la-cta" onClick={reload}>
          Check again
        </button>
        <button type="button" className="la-cta-2" onClick={onLogout}>
          Log out
        </button>
      </Notice>
    );
  }
  if (failed) {
    return (
      <Notice title="No connection" text="Could not load the leads. Check the internet and try again.">
        <button type="button" className="la-cta" onClick={reload}>
          Try again
        </button>
        <button type="button" className="la-cta-2" onClick={onLogout}>
          Log out
        </button>
      </Notice>
    );
  }
  return (
    <div className="leads-app la-back" data-testid="leads-app">
      <div className="la-phone">
        <Screens alerts={alerts} onLogout={onLogout} />
        <RingCard alerts={alerts} />
        <Sheets shops={shops} />
      </div>
    </div>
  );
}

export default function LeadsApp() {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  const { user, loading: authLoading, signOut } = useAuth();
  const { currentOrganization, organizationRole, loading: orgLoading } = useOrganization();
  const { data: settings } = useSettings();
  const orgId = currentOrganization?.id;
  const isOwner = organizationRole === "admin" || organizationRole === "manager";
  // Also read for the owner: an owner who is in Employee Master can be given leads.
  const { staff: row, isLoading: accessLoading, loadFailed, retry } = useLeadsAppAccess(orgId, !!user);
  const staff = row && (row.hasAccess || isOwner) ? row : null;
  const shops = useLeadsAppShops();

  useLeadsManifest(orgSlug, currentOrganization?.name);

  // Shop logo + name: the header, and the loading screen of the next opening.
  const shop = settings as { bill_barcode_settings?: { logo_url?: string; login_display_name?: string } | null; business_name?: string | null } | undefined;
  const shopLogo = shop?.bill_barcode_settings?.logo_url || null;
  const shopName =
    shop?.bill_barcode_settings?.login_display_name || shop?.business_name || (currentOrganization ? shopDisplayName(currentOrganization, currentOrganization.name) : "");
  useEffect(() => {
    if (!settings || !currentOrganization?.slug || !shopName) return;
    writeLeadsBootBrand({ slug: currentOrganization.slug, name: shopName, logo: shopLogo });
  }, [settings, currentOrganization?.slug, shopName, shopLogo]);
  useEffect(() => {
    document.title = currentOrganization?.name ? `Leads · ${currentOrganization.name}` : "Leads";
  }, [currentOrganization?.name]);

  const logout = () => {
    void clearLeadAlarms().finally(() => void signOut());
  };

  if (authLoading) return <LeadsBootSplash />;
  if (!user) return <Navigate to={`/${orgSlug}/leads-app-login`} replace />;
  if (orgLoading || !currentOrganization || (!isOwner && accessLoading)) return <LeadsBootSplash />;
  if (!isOwner && !staff) {
    return loadFailed ? (
      <Notice title="No connection" text="Could not check your access. Check the internet and try again.">
        <button type="button" className="la-cta" onClick={retry}>
          Try again
        </button>
      </Notice>
    ) : (
      <Notice
        title="Leads app is not turned on"
        text={`Ask the owner of ${shopName || "the shop"} to turn on Leads App Access for you in Employee Master.`}
      >
        <button type="button" className="la-cta" onClick={retry}>
          Check again
        </button>
        {shops.shops
          .filter((s) => s.id !== orgId)
          .map((s) => (
            <button key={s.id} type="button" className="la-cta-2" onClick={() => shops.openShop(s.id)}>
              Open {shopDisplayName(s, s.slug)}
            </button>
          ))}
        <button type="button" className="la-cta-2" onClick={logout}>
          Log out
        </button>
      </Notice>
    );
  }

  return (
    // `key`: another shop starts fresh, nothing open from the last shop.
    <LeadsAppProvider
      key={currentOrganization.id}
      org={{ id: currentOrganization.id, slug: currentOrganization.slug }}
      shopName={shopName}
      shopLogo={shopLogo}
      settings={settings}
      userId={user.id}
      staff={staff}
      isOwner={isOwner}
    >
      <Inside onLogout={logout} shops={shops} />
    </LeadsAppProvider>
  );
}
