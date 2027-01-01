import { ArrowLeft, Loader2, PackageX } from "lucide-react";
import { useParams } from "react-router-dom";
import { PhonePurchaseEntry } from "@/components/mobile/purchase/PhonePurchaseEntry";
import { PhonePurchaseBillView, PhonePurchaseList } from "@/components/mobile/purchase/PhonePurchaseList";
import { PURCHASE_ACCENTS } from "@/components/mobile/purchase/purchaseAccent";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useFieldSalesBack } from "@/hooks/useFieldSalesBack";
import { FIELD_SALES_SAFE_TOP } from "@/hooks/useFieldSalesShell";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { usePhonePurchaseRight } from "@/hooks/usePhonePurchaseRight";

/**
 * Field Sales → Purchase (Tausif, 1 Jan 2027): a salesman with the right adds purchase bills.
 * The owner turns it on in Settings → Sale and ticks the salesmen; the database checks both.
 * /purchase = his own bills, /purchase/new = the bill screen, /purchase/<id> = one saved bill.
 */
export default function SalesmanPurchase() {
  const { navigate } = useOrgNavigation();
  const { billId } = useParams();
  const goBack = useFieldSalesBack(billId ? "/salesman/purchase" : "/salesman");
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const { right, failed, retry } = usePhonePurchaseRight();

  if (right === "yes" && currentOrganization?.id && user?.id) {
    const common = { organizationId: currentOrganization.id, accent: "orange", safeTop: FIELD_SALES_SAFE_TOP, onBack: goBack } as const;
    if (billId === "new") return <PhonePurchaseEntry key={`${currentOrganization.id}:${user.id}`} {...common} userId={user.id} />;
    if (billId) return <PhonePurchaseBillView {...common} billId={billId} />;
    return (
      <PhonePurchaseList
        {...common}
        userId={user.id}
        onNew={() => navigate("/salesman/purchase/new")}
        onOpen={(id) => navigate(`/salesman/purchase/${id}`)}
      />
    );
  }

  return (
    <div className="flex min-h-full flex-col bg-slate-100" data-testid="pp-no-right">
      <div className={`text-white shadow-sm ${PURCHASE_ACCENTS.orange.header}`} style={{ paddingTop: FIELD_SALES_SAFE_TOP }}>
        <div className="flex h-14 items-center gap-1 px-1.5">
          <button type="button" onClick={goBack} aria-label="Back" className="flex h-11 w-11 items-center justify-center rounded-full active:bg-white/20">
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="text-[18px] font-bold">Purchase</h1>
        </div>
      </div>
      {right || failed ? (
        <div className="px-8 py-16 text-center">
          <PackageX className="mx-auto h-12 w-12 text-slate-400" strokeWidth={1.5} />
          <p className="mt-3 text-[16px] font-bold text-slate-900">
            {failed ? "Could not check your right" : right === "not_ready" ? "Purchase entry is not set up yet" : "You do not have purchase entry"}
          </p>
          <p className="mt-1 text-[14px] leading-snug text-slate-600">
            {failed
              ? "Check the internet and try again."
              : right === "not_ready"
                ? "The shop has to run SQL 246 once."
                : "Ask the owner to turn it on in Settings → Sale Settings → Sale Order → Field Sales purchase entry, and to switch on your name."}
          </p>
          <button type="button" onClick={retry} className={`mt-5 h-11 rounded-xl px-6 text-[15px] font-bold ${PURCHASE_ACCENTS.orange.solid}`}>
            Check again
          </button>
        </div>
      ) : (
        <Loader2 className="mx-auto mt-16 h-8 w-8 animate-spin text-orange-700" />
      )}
    </div>
  );
}
