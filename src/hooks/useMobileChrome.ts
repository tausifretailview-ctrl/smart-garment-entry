import { useLocation } from "react-router-dom";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useIsMobile } from "@/hooks/use-mobile";

/** Routes that use their own full-screen chrome (no app tab bar / install banner offset). */
export function useHideMobileBottomNav(): boolean {
  const location = useLocation();
  const { getOrgPath } = useOrgNavigation();
  const posSalesPath = getOrgPath("/pos-sales");
  const onPos =
    location.pathname === posSalesPath || location.pathname.startsWith(`${posSalesPath}/`);
  const onSalesInvoice = /\/sales-invoice(\/|$)/.test(location.pathname);
  return onPos || onSalesInvoice;
}

const OWN_HEADER_PATHS = [
  /\/sales-invoice(\/|$)/,
  /\/pos-dashboard$/,
  /\/daily-cashier-report$/,
  /\/sales-invoice-dashboard$/,
  /\/purchase-bills$/,
  /\/payments-dashboard$/,
  /\/mobile-sales$/,
  /\/mobile-pos$/,
  /\/mobile-purchase-entry$/,
  /\/mobile-dashboard$/,
  /\/mobile-more$/,
  /\/mobile-accounts$/,
  /\/owner-reports$/,
  /\/owner-all-shops$/,
  /\/owner-photos$/,
  /\/owner-catalogue$/,
  /\/mobile-reports$/,
];

/**
 * Pages whose PHONE view (under 768px) draws its own header with a Back arrow. The shop bar
 * above it made two headers and pushed the page 48px down (Dec 2026). A tablet gets these
 * pages' desktop view, which has no header of its own, so the shop bar stays there.
 */
const OWN_HEADER_PHONE_PATHS = [
  /\/stock-report$/,
  /\/customers$/,
  /\/customer-party-balances$/,
  /\/accounts$/,
  /\/sale-returns$/,
  /\/daily-sale-analysis$/,
  /\/purchase-entry$/,
];

export function useHideMobileAppHeader(): boolean {
  const location = useLocation();
  const isPhone = useIsMobile();
  if (OWN_HEADER_PATHS.some((re) => re.test(location.pathname))) return true;
  return isPhone && OWN_HEADER_PHONE_PATHS.some((re) => re.test(location.pathname));
}
