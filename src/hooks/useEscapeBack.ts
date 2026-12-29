import { useEffect, useCallback } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { isGlobalShortcutBlocked, isPosSalesRoute } from "@/lib/keyboardShortcuts";
import {
  consumeSteppingBack,
  pagePathAfterSlug,
  readEscHistory,
  recordVisit,
  takeEscBackTarget,
  writeEscHistory,
} from "@/lib/escapeHistory";

// Esc first steps back through the pages this tab visited (src/lib/escapeHistory.ts).
// This map is the fallback when there is no earlier page: each page's usual parent
// (Tally-style: entry pages go to their dashboard, dashboards go to home).
export const BACK_MAP: Record<string, string> = {
  // Sale entry → Sale Invoice Dashboard
  "sales-invoice":            "sales-invoice-dashboard",
  "sale-return-entry":        "sales-invoice-dashboard",
  // POS entry → POS Dashboard
  "pos-sales":                "pos-dashboard",
  "pos-delivery-challan":     "pos-sales",
  // Purchase → Purchase Dashboard
  "purchase-entry":           "purchase-bills",
  "purchase-return-entry":    "purchase-bills",
  "purchase-order-entry":     "purchase-orders",
  // Products
  "product-entry":            "products",
  "bulk-product-update":      "products",
  "price-change":             "products",
  // Quotation
  "quotation-entry":          "quotation-dashboard",
  "sale-order-entry":         "sale-order-dashboard",
  // Delivery Challan
  "delivery-challan-entry":   "delivery-challan-dashboard",
  // Reports → Dashboard
  "stock-report":             "/",
  "stock-summary":            "/reports",
  "product-catalogue":        "/reports",
  "stock-adjustment":         "stock-report",
  "stock-wastage":            "stock-report",
  "reorder":                  "/",
  "expiry-report":            "stock-report",
  "duplicate-purchase-bills": "purchase-bills",
  "stock-transfer":           "/",
  "stock-transfer-entry":     "stock-transfer",
  "godowns":                  "/",
  "godown-transfers":         "godowns",
  "godown-transfer-entry":    "godown-transfers",
  "stock-settlement":         "stock-report",
  "stock-ageing":             "stock-report",
  "item-wise-sales":          "/",
  "item-wise-stock":          "/",
  "daily-tally":              "/",
  "account-tally":            "/",
  "daily-cashier-report":     "/",
  "pos-shift-report":         "/",
  "daily-sale-analysis":      "/",
  "hourly-sales-analysis":    "/",
  "gst-reports":              "/",
  "gst-analysis":             "/",
  "gst-readiness":            "/",
  "gst-filing":               "/",
  "gst-register":             "/",
  "einvoice-report":          "sales-invoice-dashboard",
  "tally-export":             "/",
  "sales-analytics":          "/",
  "accounting-reports":       "/",
  "net-profit-analysis":      "/",
  "customer-ledger-report":   "accounts",
  "customer-points-report":   "reports",
  "stock-analysis":           "/",
  "price-history":            "/",
  "product-tracking":         "/",
  "purchase-report":          "/",
  "sales-report":             "/",
  "salesman-commission":      "/",
  "expense-salary-report":    "/",
  "cn-sr-adjustment-register": "/",
  "customer-reviews": "/",
  notifications: "/",
  "customer-notifications": "/",
  "customer-account-statement":       "/",
  "customer-account-statement-audit": "/",
  "customer-balance-activity":        "/",
  "customer-party-balances":          "accounts",
  "supplier-party-balances":          "accounts",
  "payment-flow":                     "accounts",
  "customer-audit-report":            "/",
  // Masters
  "customers":                "/",
  "suppliers":                "/",
  "transporters":             "/",
  "workshops":                "/",
  "fabric-to-workshop":       "/",
  "product-master":           "/",
  "planner":                  "/",
  "leads":                    "/",
  "employees":                "/",
  // Settings / Tools → Dashboard
  "settings":                 "/",
  "profile":                  "/",
  "organization-management":  "/",
  "health":                   "/",
  "barcode-printing":         "/",
  "user-rights":              "/",
  "audit-log":                "/",
  "recycle-bin":              "/",
  "delivery-dashboard":       "/",
  "payments-dashboard":       "/",
  "customer-reconciliation":  "customers",
  "stock-reconciliation":     "stock-report",
  "whatsapp-inbox":           "/",
  "whatsapp-logs":            "/",
  "bulk-whatsapp":            "/",
  // Dashboards → Home
  "pos-dashboard":            "/",
  "sales-invoice-dashboard":  "/",
  "purchase-bills":           "/",
  "accounts":                 "/",
  "accounts-payments":        "/",
  "pdc-cheques":              "accounts-payments",
  "quotation-dashboard":      "/",
  "sale-order-dashboard":     "/",
  "pending-order-items":      "sale-order-dashboard",
  "dispatch":                 "/",
  "products":                 "/",
  "advance-bookings":         "/",
  "sale-returns":               "/",
  "sale-return-dashboard":    "/",
  "purchase-return-dashboard": "/",
  "purchase-orders":          "/",
  "purchase-returns":         "/",
  "advance-booking-dashboard": "/",
  "discount-scheme-dashboard": "/",
  "spin-and-win":             "/",
  "delivery-challan-dashboard": "/",
  "debit-notes":              "/",
  "eway-bills":               "/",
  // School
  "fee-collection":           "/",
  "students":                 "/",
  "student-entry":            "students",
  "student-ledger":           "fee-collection",
  "student-reports":          "students",
  "student-promotion":        "students",
  "fee-structures":           "/",
  "fee-heads":                "/",
  "classes":                  "/",
  "academic-years":           "/",
  "teachers":                 "/",
  // Accounting sub-pages → Accounts
  "chart-of-accounts":        "accounts",
  "journal-vouchers":         "accounts",
  "manual-journal":           "accounts",
  "ledger-opening-balances":  "accounts",
  // Mobile / Owner screens → Home
  "mobile-dashboard":         "/",
  "mobile-sales":             "/",
  "mobile-pos":               "mobile-sales",
  "mobile-accounts":          "/",
  "mobile-more":              "/",
  "owner-sales":              "/",
  "owner-purchases":          "/",
  "owner-stock":              "/",
  "owner-reports":            "/",
  "owner-all-shops":          "/",
  "owner-photos":             "/mobile-more",
  "owner-catalogue":          "/mobile-more",
};

export const useEscapeBack = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { orgNavigate, orgSlug } = useOrgNavigation();

  // Remember every page visited in this tab (Esc steps back through them).
  useEffect(() => {
    if (!orgSlug) return;
    const path = pagePathAfterSlug(location.pathname, orgSlug);
    const next = recordVisit(readEscHistory(orgSlug), { path, search: location.search }, consumeSteppingBack());
    writeEscHistory(orgSlug, next);
  }, [location.pathname, location.search, orgSlug]);

  const handleEscape = useCallback(() => {
    // Get the last path segment
    const pathParts = location.pathname.split("/").filter(Boolean);
    const currentPage = pathParts[pathParts.length - 1] || "";

    // Check if current page is root / org home → do nothing
    if (!currentPage || currentPage === orgSlug) return;

    // The page visited before this one, newest first (reverse of how the user came here).
    const back = orgSlug ? takeEscBackTarget(orgSlug, location.pathname) : null;
    if (back) {
      orgNavigate(back);
      return;
    }

    // Look up smart back destination
    const destination = BACK_MAP[currentPage];

    if (destination === "/") {
      orgNavigate("/");
    } else if (destination) {
      orgNavigate("/" + destination);
    } else {
      // Fallback: browser back
      navigate(-1);
    }
  }, [navigate, location.pathname, orgNavigate, orgSlug]);

  // Windows app: Alt+Left and the mouse's side Back button (electron/window.cjs) go back the
  // way Esc does; ignored on POS (it owns Esc) and while a pop-up is open.
  useEffect(() => {
    const w = window as Window & { __ezzyGoBack?: () => boolean };
    const goBack = () => {
      if (isPosSalesRoute(window.location.pathname) || isGlobalShortcutBlocked()) return false;
      handleEscape();
      return true;
    };
    w.__ezzyGoBack = goBack;
    return () => {
      if (w.__ezzyGoBack === goBack) delete w.__ezzyGoBack;
    };
  }, [handleEscape]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // POS screen owns Esc (clear cart / POS dashboard) — see POSSales.tsx
      if (isPosSalesRoute(location.pathname)) return;
      if (isGlobalShortcutBlocked()) return;

      const active = document.activeElement as HTMLElement | null;
      const tag = (active?.tagName || "").toUpperCase();
      const isTextField =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        active?.isContentEditable;

      if (isTextField && active) {
        const input = active as HTMLInputElement | HTMLTextAreaElement;
        const hasValue =
          "value" in input && String((input as HTMLInputElement).value || "").length > 0;
        if (hasValue && tag !== "SELECT") {
          e.preventDefault();
          if ("value" in input) {
            (input as HTMLInputElement).value = "";
            input.dispatchEvent(new Event("input", { bubbles: true }));
            input.dispatchEvent(new Event("change", { bubbles: true }));
          }
          return;
        }
        active.blur();
      }

      e.preventDefault();
      e.stopPropagation();
      handleEscape();
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [handleEscape, location.pathname]);

  return { handleEscape };
};
