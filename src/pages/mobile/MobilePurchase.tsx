import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { PhonePurchaseEntry } from "@/components/mobile/purchase/PhonePurchaseEntry";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { FIELD_SALES_SAFE_TOP } from "@/hooks/useFieldSalesShell";
import { usePhonePurchaseRight } from "@/hooks/usePhonePurchaseRight";
import { lazyWithRetry } from "@/lib/chunkLoadRetry";

/** The screen used until SQL 247 is run: existing products only, one variant at a time. */
const OldPurchaseEntry = lazyWithRetry(() => import("@/pages/mobile/MobilePurchaseEntry"));

const Spinner = () => (
  <div className="flex h-[100dvh] items-center justify-center bg-slate-100">
    <Loader2 className="h-8 w-8 animate-spin text-blue-700" />
  </div>
);

/** Owner app → Purchases → New bill: the same purchase page as the Field Sales app, in blue. */
export default function MobilePurchase() {
  const navigate = useNavigate();
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const { right, failed } = usePhonePurchaseRight();

  if (!currentOrganization?.id || !user?.id || (right === undefined && !failed)) return <Spinner />;
  if (right === "not_ready") {
    return (
      <Suspense fallback={<Spinner />}>
        <OldPurchaseEntry />
      </Suspense>
    );
  }
  // The route is for owner / manager, who always have the right; the save checks it again.
  return (
    <PhonePurchaseEntry
      key={`${currentOrganization.id}:${user.id}`}
      organizationId={currentOrganization.id}
      userId={user.id}
      accent="blue"
      safeTop={FIELD_SALES_SAFE_TOP}
      onBack={() => navigate(-1)}
    />
  );
}
