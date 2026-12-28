import { useState } from "react";
import { Target } from "lucide-react";
import { readLeadsBootBrand } from "@/lib/leadsBootBrand";

/**
 * Loading screen of the Leads app: the shop's logo and name on the dark violet Leads background
 * (never the blue Ezzy ERP screen). Same look as the inline splash in index.html. It is part of
 * the main download (AppBootSplash), so it does not use leadsApp.css.
 */
export function LeadsBootSplash({ message }: { message?: string }) {
  const [brand] = useState(() => readLeadsBootBrand());
  const [logoFailed, setLogoFailed] = useState(false);
  return (
    <div
      className="fixed inset-0 z-[99998] flex flex-col items-center justify-center bg-[#24103A] px-8 text-white"
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={message || "Loading"}
      data-testid="leads-boot-splash"
    >
      <div className="flex flex-col items-center gap-[22px] text-center">
        {brand?.logo && !logoFailed ? (
          <div className="flex h-24 w-24 items-center justify-center rounded-[28px] bg-white p-3">
            <img src={brand.logo} alt="" className="max-h-full max-w-full object-contain" onError={() => setLogoFailed(true)} />
          </div>
        ) : (
          <div className="flex h-[84px] w-[84px] items-center justify-center rounded-[26px] bg-[#6B2FD6] text-[#FFB95E]">
            <Target className="h-[42px] w-[42px]" />
          </div>
        )}
        <div>
          <p className="line-clamp-2 max-w-[280px] text-[23px] font-bold leading-tight tracking-tight">{brand?.name || "Leads"}</p>
          {brand && <p className="mt-1.5 text-[15px] font-semibold text-[#FFB95E]">Leads</p>}
        </div>
        <div className="flex items-center gap-2" aria-hidden>
          <span className="h-2 w-2 animate-pulse rounded-full bg-[#FFB95E] [animation-delay:0ms]" />
          <span className="h-2 w-2 animate-pulse rounded-full bg-[#FFB95E] [animation-delay:200ms]" />
          <span className="h-2 w-2 animate-pulse rounded-full bg-[#FFB95E] [animation-delay:400ms]" />
        </div>
      </div>
    </div>
  );
}
