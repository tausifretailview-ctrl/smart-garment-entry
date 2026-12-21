/**
 * JSON exports for the GST report screens (beside their Excel exports).
 *
 * - GSTR-3B: the GSTN GSTR-3B return format (gstin, ret_period, sup_details, itc_elg …), the shape
 *   GST software / GSPs read. The portal itself has no GSTR-3B upload; it is filled online.
 * - HSN summary: rows in the GSTR-1 Table 12 field names (hsn_sc, uqc, qty, rt, txval …).
 * - B2B sales and the Sale / Purchase register: the same rows as the Excel file, as JSON.
 *
 * The portal-ready GSTR-1 file is built separately (gstr1Json.ts).
 */
import { round2 } from "@/utils/gstAnalysis";
import { filingPeriod } from "@/utils/gstr1Json";
import type { GstHsnReportRow } from "@/utils/gstHsnReport";

/** Return period MMYYYY: the filing month / quarter when the range is one, else the last month of the range. */
export function returnPeriod(fromYmd: string, toYmd: string): string {
  const fp = filingPeriod(fromYmd, toYmd);
  if (fp) return fp;
  const m = toYmd.match(/^(\d{4})-(\d{2})/);
  return m ? `${m[2]}${m[1]}` : "";
}

type Heads = { igst: number; cgst: number; sgst: number };

export type Gstr3bJsonInput = {
  gstin: string;
  fromYmd: string;
  toYmd: string;
  outward: Heads & { taxable: number };
  /** Export / SEZ part, already included in `outward`. */
  zeroRated?: { taxable: number; igst: number } | null;
  itc: Heads;
};

type TaxHeads = { iamt: number; camt: number; samt: number; csamt: number };
const zeroHeads = (): TaxHeads => ({ iamt: 0, camt: 0, samt: 0, csamt: 0 });

export type Gstr3bJson = {
  gstin: string;
  ret_period: string;
  sup_details: {
    osup_det: TaxHeads & { txval: number };
    osup_zero: { txval: number; iamt: number; csamt: number };
    osup_nil_exmp: { txval: number };
    isup_rev: TaxHeads & { txval: number };
    osup_nongst: { txval: number };
  };
  inter_sup: { unreg_details: unknown[]; comp_details: unknown[]; uin_details: unknown[] };
  itc_elg: {
    itc_avl: Array<TaxHeads & { ty: "IMPG" | "IMPS" | "ISRC" | "ISD" | "OTH" }>;
    itc_rev: Array<TaxHeads & { ty: "RUL" | "OTH" }>;
    itc_net: TaxHeads;
    itc_inelg: Array<TaxHeads & { ty: "RUL" | "OTH" }>;
  };
  inward_sup: { isup_details: Array<{ ty: "GST" | "NONGST"; inter: number; intra: number }> };
  intr_ltfee: { intr_details: TaxHeads };
};

/** GSTR-3B in the GSTN return format from the figures on the GSTR-3B screen. */
export function buildGstr3bJson(input: Gstr3bJsonInput): Gstr3bJson {
  const zero = input.zeroRated ?? { taxable: 0, igst: 0 };
  const itc: TaxHeads = { iamt: round2(input.itc.igst), camt: round2(input.itc.cgst), samt: round2(input.itc.sgst), csamt: 0 };
  return {
    gstin: input.gstin.trim().toUpperCase(),
    ret_period: returnPeriod(input.fromYmd, input.toYmd),
    sup_details: {
      // 3.1(a) other outward supplies: everything except the zero-rated part shown in 3.1(b).
      osup_det: {
        txval: round2(input.outward.taxable - zero.taxable),
        iamt: round2(input.outward.igst - zero.igst),
        camt: round2(input.outward.cgst),
        samt: round2(input.outward.sgst),
        csamt: 0,
      },
      osup_zero: { txval: round2(zero.taxable), iamt: round2(zero.igst), csamt: 0 },
      osup_nil_exmp: { txval: 0 },
      isup_rev: { txval: 0, ...zeroHeads() },
      osup_nongst: { txval: 0 },
    },
    inter_sup: { unreg_details: [], comp_details: [], uin_details: [] },
    itc_elg: {
      itc_avl: [
        { ty: "IMPG", ...zeroHeads() },
        { ty: "IMPS", ...zeroHeads() },
        { ty: "ISRC", ...zeroHeads() },
        { ty: "ISD", ...zeroHeads() },
        { ty: "OTH", ...itc },
      ],
      itc_rev: [
        { ty: "RUL", ...zeroHeads() },
        { ty: "OTH", ...zeroHeads() },
      ],
      itc_net: { ...itc },
      itc_inelg: [
        { ty: "RUL", ...zeroHeads() },
        { ty: "OTH", ...zeroHeads() },
      ],
    },
    inward_sup: {
      isup_details: [
        { ty: "GST", inter: 0, intra: 0 },
        { ty: "NONGST", inter: 0, intra: 0 },
      ],
    },
    intr_ltfee: { intr_details: zeroHeads() },
  };
}

/** HSN summary screen rows in GSTR-1 Table 12 field names. */
export function buildHsnSummaryJson(gstin: string, fromYmd: string, toYmd: string, rows: readonly GstHsnReportRow[]) {
  return {
    gstin: gstin.trim().toUpperCase(),
    fp: returnPeriod(fromYmd, toYmd),
    from: fromYmd,
    to: toYmd,
    hsn: {
      data: rows.map((r, i) => ({
        num: i + 1,
        hsn_sc: String(r.hsnCode || "").trim(),
        desc: String(r.description || "").trim().slice(0, 30),
        uqc: r.uqc || "OTH",
        qty: round2(r.totalQty),
        rt: Number(r.rate) || 0,
        txval: round2(r.taxableValue),
        iamt: round2(r.igst),
        camt: round2(r.cgst),
        samt: round2(r.sgst),
        csamt: 0,
      })),
    },
  };
}

/** Save `data` as a .json file in the browser. */
export function downloadJson(data: unknown, fileName: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName.endsWith(".json") ? fileName : `${fileName}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
