import { useState } from "react";
import { Truck } from "lucide-react";
import { readDispatchBootBrand } from "@/lib/dispatchBootBrand";

/**
 * Loading screen of the Dispatch app: the shop's logo and name on the green Dispatch background
 * (never the blue Ezzy ERP screen). Same look as the inline splash in index.html.
 * `logo` / `name` given = that shop; left out = the shop this phone opened last.
 */
export function DispatchBootSplash({ name, logo, message }: { name?: string | null; logo?: string | null; message?: string }) {
  const saved = name === undefined ? readDispatchBootBrand() : null;
  const shopName = name ?? saved?.name ?? null;
  const shopLogo = (logo ?? saved?.logo) || null;
  const [logoFailed, setLogoFailed] = useState(false);
  return (
    <div
      className="fixed inset-0 z-[99998] flex flex-col items-center justify-center bg-gradient-to-br from-emerald-900 via-emerald-800 to-emerald-600 px-8 text-white"
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={message || "Loading"}
      data-testid="dispatch-boot-splash"
    >
      <div className="flex flex-col items-center gap-5 text-center">
        {shopLogo && !logoFailed ? (
          <div className="flex h-24 w-24 items-center justify-center rounded-[28px] bg-white p-3 shadow-xl shadow-emerald-950/30">
            <img src={shopLogo} alt="" className="max-h-full max-w-full object-contain" onError={() => setLogoFailed(true)} />
          </div>
        ) : (
          <div className="flex h-20 w-20 items-center justify-center rounded-[26px] bg-white/15 ring-1 ring-white/25">
            <Truck className="h-9 w-9" />
          </div>
        )}
        <div>
          <p className="line-clamp-2 max-w-[280px] text-[22px] font-bold leading-tight tracking-tight">{shopName || "Dispatch"}</p>
          {shopName && (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold tracking-wide text-emerald-50">
              <Truck className="h-3.5 w-3.5" /> Dispatch
            </p>
          )}
        </div>
        <div className="mt-2 flex items-center gap-2" aria-hidden>
          <span className="h-2 w-2 animate-pulse rounded-full bg-white/90 [animation-delay:0ms]" />
          <span className="h-2 w-2 animate-pulse rounded-full bg-white/90 [animation-delay:200ms]" />
          <span className="h-2 w-2 animate-pulse rounded-full bg-white/90 [animation-delay:400ms]" />
        </div>
      </div>
    </div>
  );
}
