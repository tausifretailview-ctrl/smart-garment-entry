import { ArrowLeft, Camera } from "lucide-react";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useSettings } from "@/hooks/useSettings";
import { FIELD_SALES_SAFE_TOP } from "@/hooks/useFieldSalesShell";
import { PhonePhotoUpload } from "@/components/mobile/PhonePhotoUpload";
import { isFieldSalesPhotoUploadOn } from "@/lib/fieldSalesCatalogue";

/**
 * Field Sales → Product photos (Dec 2026): a salesman photographs products at the shop or a
 * customer's and saves them; every app, catalogue and the website show them. The owner turns
 * this on in Settings → Sale (off by default).
 */
export default function SalesmanPhotos() {
  const { navigate } = useOrgNavigation();
  const { currentOrganization } = useOrganization();
  const { data: settingsData } = useSettings();
  const enabled = isFieldSalesPhotoUploadOn((settingsData as { sale_settings?: Record<string, unknown> } | null)?.sale_settings);

  return (
    <div className="flex min-h-full flex-col bg-slate-50" data-testid="fs-photos">
      <div className="sticky top-0 z-20 bg-gradient-to-r from-orange-600 to-orange-500 text-white shadow-sm" style={{ paddingTop: FIELD_SALES_SAFE_TOP }}>
        <div className="flex h-14 items-center gap-1 px-1.5">
          <button
            type="button"
            onClick={() => navigate("/salesman")}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full active:bg-white/20"
            aria-label="Back"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[17px] font-semibold leading-tight">Product photos</h1>
            <p className="truncate text-xs leading-tight text-white/80">Take or pick a photo for each article</p>
          </div>
        </div>
      </div>
      {settingsData && !enabled ? (
        <div className="px-6 py-16 text-center">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-slate-200 text-slate-500">
            <Camera className="h-8 w-8" />
          </span>
          <p className="mt-3 text-[15px] font-semibold text-slate-800">Photo upload is turned off</p>
          <p className="mt-1 text-sm text-slate-500">Ask the shop to turn on Settings → Sale → Field Sales product photos.</p>
        </div>
      ) : currentOrganization?.id ? (
        <PhonePhotoUpload orgId={currentOrganization.id} accent="orange" />
      ) : null}
    </div>
  );
}
