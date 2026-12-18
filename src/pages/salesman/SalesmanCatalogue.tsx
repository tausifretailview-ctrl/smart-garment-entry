import { useState } from "react";
import { ArrowLeft, BookImage, SlidersHorizontal } from "lucide-react";
import { useFieldSalesBack } from "@/hooks/useFieldSalesBack";
import { useSettings } from "@/hooks/useSettings";
import { FIELD_SALES_SAFE_BOTTOM, FIELD_SALES_SAFE_TOP } from "@/hooks/useFieldSalesShell";
import { PhoneCatalogueBody } from "@/components/catalogue/PhoneCatalogueBody";
import { isFieldSalesCatalogueOn } from "@/lib/fieldSalesCatalogue";

/**
 * Field Sales → Catalogue: the salesman picks products (search with ticks, brands, categories,
 * size groups, stock, with photo, sorted A→Z / Z→A / by price) and sends the customer the shop's catalogue PDF on WhatsApp, or saves it. Same PDF as
 * Reports → Product Catalogue. The owner can turn it off in Settings → Sale.
 */
export default function SalesmanCatalogue() {
  const goBack = useFieldSalesBack("/salesman");
  const { data: settingsData } = useSettings();
  const enabled = isFieldSalesCatalogueOn(
    (settingsData as { sale_settings?: Record<string, unknown> } | null)?.sale_settings,
  );
  const [optionsOpen, setOptionsOpen] = useState(false);

  const appBar = (
    <div
      className="sticky top-0 z-20 bg-gradient-to-r from-orange-700 to-orange-600 text-white shadow-sm"
      style={{ paddingTop: FIELD_SALES_SAFE_TOP }}
    >
      <div className="flex h-14 items-center gap-1 px-1.5">
        <button
          type="button"
          onClick={goBack}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full active:bg-white/20"
          aria-label="Back"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[17px] font-semibold leading-tight">Product Catalogue</h1>
          <p className="truncate text-xs leading-tight text-white/80">Send customers photos, sizes and prices</p>
        </div>
        {enabled && (
          <button
            type="button"
            onClick={() => setOptionsOpen(true)}
            className="flex h-10 items-center gap-1.5 rounded-full px-3 text-sm font-semibold active:bg-white/20"
            data-testid="fs-catalogue-options"
          >
            <SlidersHorizontal className="h-4 w-4" /> Options
          </button>
        )}
      </div>
    </div>
  );

  if (settingsData && !enabled) {
    return (
      <div className="flex min-h-full flex-col bg-slate-50" data-testid="fs-catalogue">
        {appBar}
        <div className="px-6 py-16 text-center">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-slate-200 text-slate-500">
            <BookImage className="h-8 w-8" />
          </span>
          <p className="mt-3 text-[15px] font-semibold text-slate-800">Catalogue is turned off</p>
          <p className="mt-1 text-sm text-slate-500">Ask the shop to turn on Settings → Sale → Field Sales catalogue.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-col bg-slate-50" data-testid="fs-catalogue">
      {appBar}
      <PhoneCatalogueBody
        optionsOpen={optionsOpen}
        onOptionsOpenChange={setOptionsOpen}
        noSalePrice
        sendBarStyle={{ bottom: 0, paddingBottom: `calc(${FIELD_SALES_SAFE_BOTTOM} + 10px)` }}
      />
    </div>
  );
}
