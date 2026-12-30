import { useEffect, useMemo } from "react";
import { Navigate, useParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useSettings } from "@/hooks/useSettings";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { useWaAppManifest } from "@/hooks/useWaAppManifest";
import { shopDisplayName } from "@/lib/shopShortName";
import { canOpenWaApp, WA_APP_NAME, waAppAccess, waAppLoginPath } from "@/lib/waApp";
import { writeWaAppBootBrand } from "@/lib/waAppBootBrand";
import { rememberWaOwnerView } from "@/lib/waAppMode";
import { isBulkWhatsAppEnabled } from "@/utils/whatsappFeatureSwitches";
import { shopScope } from "@/lib/waAppScope";
import { useWaAppShops } from "@/components/waapp/useWaAppShops";
import { WaAppBootSplash } from "@/components/waapp/WaAppBootSplash";
import { WaAppProvider } from "@/components/waapp/WaAppContext";
import { Notice, Screens } from "@/components/waapp/WaAppScreens";

/**
 * WhatsApp phone app ("Ezzy Messages", Dec 2026): /{shop}/whatsapp-app. The shop's message logs
 * and analysis, the Inbox (customers' replies, answering them, a new message to a customer), linking WhatsApp again with an 8-letter code when it is logged out, bills that
 * waited, and bulk messages where the shop has them. Same server (Railway), tables, limits and
 * User Rights as the computer's WhatsApp Logs, Settings → WhatsApp and Bulk WhatsApp. A login with
 * several shops sees one of them, or all together (src/components/waapp/useWaAppShops.ts); the
 * software owner's view of every shop is WhatsAppOwnerApp. Screens are in src/components/waapp/.
 */

export default function WhatsAppPhoneApp() {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  const { user, loading: authLoading, signOut } = useAuth();
  const { currentOrganization: org, organizationRole, loading: orgLoading } = useOrganization();
  const { data: settings, isPending: settingsLoading, isError: settingsFailed, refetch } = useSettings();
  const { permissions, loading: permissionsLoading } = useUserPermissions();
  const shops = useWaAppShops(user?.id ?? "");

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

  // The app opens here again, not in the view of every shop.
  const inShop = !!org;
  useEffect(() => {
    if (inShop) rememberWaOwnerView(false);
  }, [inShop]);

  const role = organizationRole;
  const bulkEnabled = isBulkWhatsAppEnabled(shop?.sale_settings);
  const own = useMemo(
    () => waAppAccess({ role, organizationType: org?.organization_type, permissions, bulkEnabled }),
    [role, org?.organization_type, permissions, bulkEnabled],
  );
  // Several shops may print the same name on their bills: then each goes by its name in Ezzy ERP.
  const openName = (shops.shops.length > 1 && shops.shops.find((s) => s.id === org?.id)?.name) || shopName;
  const scope = useMemo(() => shopScope(shops, { id: org?.id ?? "", slug: slug ?? "", name: openName }, own), [shops, org?.id, slug, openName, own]);
  // All shops together: what belongs to one shop (linking, waiting bills, sending bulk) is done in that shop.
  const access = useMemo(() => (scope.all ? { manage: false, bulk: false, logs: scope.logs.length > 0, inbox: scope.inbox.length > 0 } : own), [scope, own]);

  if (authLoading) return <WaAppBootSplash />;
  if (!user) return <Navigate to={waAppLoginPath(orgSlug ?? "")} replace />;
  if (orgLoading || !org || permissionsLoading || (settingsLoading && !settingsFailed)) return <WaAppBootSplash />;

  // Opened with all shops: their rights first, so the screens do not change once more.
  if (shops.all && shops.rightsPending) return <WaAppBootSplash />;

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
            <button key={s.id} type="button" className="la-cta-2" onClick={() => shops.choose(s.id)}>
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
      scope={scope}
      shopName={shopName}
      shopLogo={shopLogo}
      userId={user.id}
      access={access}
      role={organizationRole}
      whatsappOnlyShop={org.organization_type === "whatsapp"}
    >
      <Screens onLogout={logout} />
    </WaAppProvider>
  );
}
