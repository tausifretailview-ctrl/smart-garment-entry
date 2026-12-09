import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { FIELD_SALES_SAFE_TOP } from "@/hooks/useFieldSalesShell";
import PublicInvoiceView from "@/pages/PublicInvoiceView";

/**
 * A customer's bill inside the Field Sales app (Dec 2026). "View Invoice" opened the bill's
 * web link in a new window; on the phone the installed owner app (Ezzy ERP) caught that link,
 * so the bill opened in the owner app and Back stayed there. Now the bill opens here, under the
 * app's own back arrow, with the same Print / Download PDF.
 */
export default function SalesmanInvoiceView() {
  const { navigate } = useOrgNavigation();
  const goBack = useNavigate();
  const location = useLocation();
  // The customer's account the bill was opened from (else Back goes to Customers).
  const from = (location.state as { from?: string } | null)?.from;

  // The bill page sets the tab title to the bill; put the app's title back on leaving.
  useEffect(() => {
    const title = document.title;
    return () => {
      document.title = title;
    };
  }, []);

  return (
    <div className="flex min-h-full flex-col bg-slate-50" data-testid="fs-invoice-view">
      <div
        className="sticky top-0 z-20 bg-gradient-to-r from-orange-700 to-orange-600 text-white shadow-sm print:hidden"
        style={{ paddingTop: FIELD_SALES_SAFE_TOP }}
      >
        <div className="flex h-14 items-center gap-1 px-1.5">
          <button
            type="button"
            onClick={() => (from ? goBack(-1) : navigate("/salesman/customers"))}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full active:bg-white/20"
            aria-label="Back"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="min-w-0 flex-1 truncate text-[17px] font-semibold leading-tight">Invoice</h1>
        </div>
      </div>
      <div className="flex-1">
        <PublicInvoiceView />
      </div>
    </div>
  );
}
