/** Colours of the phone purchase entry: orange in the Field Sales app, blue in the owner app. */
export type PurchaseAccentName = "orange" | "blue";

export type PurchaseAccent = {
  header: string;
  solid: string;
  text: string;
  soft: string;
  chipOn: string;
  tileOn: string;
  input: string;
  check: string;
};

const INPUT =
  "w-full rounded-xl border border-slate-200 bg-white px-3 text-[16px] font-semibold text-slate-900 outline-none placeholder:font-normal placeholder:normal-case placeholder:text-slate-400 disabled:bg-slate-100";

export const PURCHASE_ACCENTS: Record<PurchaseAccentName, PurchaseAccent> = {
  orange: {
    header: "bg-gradient-to-br from-orange-700 via-orange-600 to-amber-600",
    solid: "bg-orange-700 text-white active:bg-orange-800",
    text: "text-orange-700",
    soft: "bg-orange-50 text-orange-800",
    chipOn: "border-orange-700 bg-orange-700 text-white",
    tileOn: "border-orange-500 bg-orange-50 ring-1 ring-orange-500",
    input: `${INPUT} focus:border-orange-600 focus:ring-2 focus:ring-orange-100`,
    check: "accent-orange-700",
  },
  blue: {
    header: "bg-gradient-to-br from-blue-800 via-blue-700 to-indigo-600",
    solid: "bg-blue-700 text-white active:bg-blue-800",
    text: "text-blue-700",
    soft: "bg-blue-50 text-blue-800",
    chipOn: "border-blue-700 bg-blue-700 text-white",
    tileOn: "border-blue-500 bg-blue-50 ring-1 ring-blue-500",
    input: `${INPUT} focus:border-blue-600 focus:ring-2 focus:ring-blue-100`,
    check: "accent-blue-700",
  },
};

export const inr = (n: number, digits = 2): string =>
  `₹${(Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: 2 })}`;

/** Digits and one dot, for rate boxes typed with the phone's number pad. */
export const cleanMoney = (v: string): string => {
  const t = v.replace(/[^\d.]/g, "");
  const dot = t.indexOf(".");
  return dot < 0 ? t : t.slice(0, dot + 1) + t.slice(dot + 1).replace(/\./g, "");
};
