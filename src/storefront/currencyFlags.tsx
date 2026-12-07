/**
 * Small drawn flags for the store's currency picker. Flag emoji are not used: Windows shows them
 * as two letters ("IN"), so a shopper on a computer saw "IN INR" instead of a flag.
 */
import type { ReactNode } from "react";
import type { CurrencyCode } from "@/lib/storefrontStrips";

function stars(cx: number, cy: number, r: number, count: number, size: number, fill: string): ReactNode[] {
  return Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2 - Math.PI / 2;
    return <circle key={i} cx={cx + Math.cos(a) * r} cy={cy + Math.sin(a) * r} r={size} fill={fill} />;
  });
}

/** Union Jack, drawn in a 30 × 20 box (also used in the corner of the Australian flag). */
function UnionJack() {
  return (
    <>
      <rect width="30" height="20" fill="#012169" />
      <path d="M0 0 30 20M30 0 0 20" stroke="#ffffff" strokeWidth="4" />
      <path d="M0 0 30 20M30 0 0 20" stroke="#c8102e" strokeWidth="1.6" />
      <path d="M15 0v20M0 10h30" stroke="#ffffff" strokeWidth="6" />
      <path d="M15 0v20M0 10h30" stroke="#c8102e" strokeWidth="3.4" />
    </>
  );
}

const FLAGS: Record<CurrencyCode, ReactNode> = {
  INR: (
    <>
      <rect width="30" height="20" fill="#ffffff" />
      <rect width="30" height="6.67" fill="#ff9933" />
      <rect y="13.33" width="30" height="6.67" fill="#138808" />
      <circle cx="15" cy="10" r="2.7" fill="none" stroke="#000080" strokeWidth="0.6" />
      <circle cx="15" cy="10" r="0.7" fill="#000080" />
      <path
        d="M15 7.3v5.4M12.3 10h5.4M13.1 8.1l3.8 3.8M16.9 8.1l-3.8 3.8"
        stroke="#000080"
        strokeWidth="0.3"
      />
    </>
  ),
  USD: (
    <>
      <rect width="30" height="20" fill="#ffffff" />
      {[0, 2, 4, 6, 8, 10, 12].map((n) => (
        <rect key={n} y={(n * 20) / 13} width="30" height={20 / 13} fill="#b22234" />
      ))}
      <rect width="13" height={(20 / 13) * 7} fill="#3c3b6e" />
      {[2, 5, 8, 11].flatMap((x) => [2, 5, 8].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="0.6" fill="#ffffff" />))}
    </>
  ),
  EUR: (
    <>
      <rect width="30" height="20" fill="#003399" />
      {stars(15, 10, 6, 12, 0.75, "#ffcc00")}
    </>
  ),
  GBP: <UnionJack />,
  CAD: (
    <>
      <rect width="30" height="20" fill="#ffffff" />
      <rect width="7.5" height="20" fill="#d52b1e" />
      <rect x="22.5" width="7.5" height="20" fill="#d52b1e" />
      <path
        d="M15 4.2 16 6.3l1.4-.6-.5 3 1.8-1.6.4 1.1 1.7-.3-.7 2 .7.4-3.2 2.4.3 1.1-2.6-.4V16h-.6v-2.6l-2.6.4.3-1.1-3.2-2.4.7-.4-.7-2 1.7.3.4-1.1 1.8 1.6-.5-3 1.4.6Z"
        fill="#d52b1e"
      />
    </>
  ),
  AUD: (
    <>
      <rect width="30" height="20" fill="#012169" />
      <svg width="15" height="10" viewBox="0 0 30 20">
        <UnionJack />
      </svg>
      <circle cx="7.5" cy="15" r="1.6" fill="#ffffff" />
      <circle cx="22.5" cy="4" r="0.9" fill="#ffffff" />
      <circle cx="19" cy="9" r="0.9" fill="#ffffff" />
      <circle cx="26" cy="8" r="0.9" fill="#ffffff" />
      <circle cx="22.5" cy="16" r="0.9" fill="#ffffff" />
    </>
  ),
  AED: (
    <>
      <rect width="30" height="20" fill="#ffffff" />
      <rect width="30" height="6.67" fill="#00732f" />
      <rect y="13.33" width="30" height="6.67" fill="#000000" />
      <rect width="8" height="20" fill="#ff0000" />
    </>
  ),
};

export function CurrencyFlag({ code, className = "st-currency-flag" }: { code: CurrencyCode; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 30 20" width="24" height="16" aria-hidden="true" focusable="false">
      {FLAGS[code] ?? FLAGS.INR}
    </svg>
  );
}
