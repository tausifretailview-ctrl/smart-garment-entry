import { useState } from "react";
import { readWaAppBootBrand } from "@/lib/waAppBootBrand";

/**
 * Loading screen of the WhatsApp phone app: the shop's logo and name on dark green (never the
 * blue Ezzy ERP screen). Same look as the inline splash in index.html. It is part of the main
 * download (AppBootSplash), so it does not use the app's CSS or parts.
 */
export function WaAppBootSplash({ message }: { message?: string }) {
  const [brand] = useState(() => readWaAppBootBrand());
  const [logoFailed, setLogoFailed] = useState(false);
  return (
    <div
      className="fixed inset-0 z-[99998] flex flex-col items-center justify-center bg-[#075E54] px-8 text-white"
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={message || "Loading"}
      data-testid="waapp-boot-splash"
    >
      <div className="flex flex-col items-center gap-[22px] text-center">
        {brand?.logo && !logoFailed ? (
          <div className="flex h-24 w-24 items-center justify-center rounded-[28px] bg-white p-3">
            <img src={brand.logo} alt="" className="max-h-full max-w-full object-contain" onError={() => setLogoFailed(true)} />
          </div>
        ) : (
          <div className="flex h-[84px] w-[84px] items-center justify-center rounded-[26px] bg-[#25D366]">
            <svg width="50" height="50" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d={BUBBLE_PATH} fill="#fff" />
              <path d={TICKS_PATH} stroke="#075E54" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        )}
        <div>
          <p className="line-clamp-2 max-w-[280px] text-[23px] font-bold leading-tight tracking-tight">{brand?.name || "Ezzy Messages"}</p>
          {brand && <p className="mt-1.5 text-[15px] font-semibold text-[#5FE08D]">Ezzy Messages</p>}
        </div>
        <div className="flex items-center gap-2" aria-hidden>
          <span className="h-2 w-2 animate-pulse rounded-full bg-[#5FE08D] [animation-delay:0ms]" />
          <span className="h-2 w-2 animate-pulse rounded-full bg-[#5FE08D] [animation-delay:200ms]" />
          <span className="h-2 w-2 animate-pulse rounded-full bg-[#5FE08D] [animation-delay:400ms]" />
        </div>
      </div>
    </div>
  );
}

/** The app's own sign (24 x 24): a chat bubble with two ticks. Also drawn in index.html. */
const BUBBLE_PATH =
  "M5.6 3.4h12.8a2.9 2.9 0 0 1 2.9 2.9v8.2a2.9 2.9 0 0 1-2.9 2.9h-8l-4 3.5a.6.6 0 0 1-1-.45V17.4a2.9 2.9 0 0 1-2.7-2.9V6.3a2.9 2.9 0 0 1 2.9-2.9z";
const TICKS_PATH = "M6.6 10.7l2.5 2.5 4.9-5.2M11.7 12.8l.5.4 4.9-5.2";
