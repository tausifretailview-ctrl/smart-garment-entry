import { forwardRef } from "react";
import { format } from "date-fns";
import { numberToWords } from "@/lib/utils";

/**
 * A4 Purchase Order to send to the supplier (Dec 2026, Tausif: "Print format also for sending
 * supplier"). Two layouts: one line per barcode, or Size wise (one line per item + colour with
 * the sizes and their qty), and rates can be left out when only quantities should go.
 */
export type PurchaseOrderPrintLine = {
  productName: string;
  color?: string | null;
  size?: string | null;
  barcode?: string | null;
  hsnCode?: string | null;
  qty: number;
  rate: number;
  discountPercent?: number;
  gstPercent: number;
  amount: number;
};

export type PurchaseOrderPrintStyle = "line" | "size-wise";

export type PurchaseOrderPrintProps = {
  businessName: string;
  address?: string;
  mobile?: string;
  email?: string;
  gstNumber?: string;
  logoUrl?: string;
  orderNumber: string;
  orderDate: Date;
  expectedDelivery?: Date | null;
  taxType: "exclusive" | "inclusive";
  supplierName: string;
  supplierAddress?: string | null;
  supplierPhone?: string | null;
  supplierGst?: string | null;
  supplierEmail?: string | null;
  lines: PurchaseOrderPrintLine[];
  grossAmount: number;
  discountAmount: number;
  taxableAmount: number;
  gstAmount: number;
  otherCharges: number;
  roundOff: number;
  netAmount: number;
  notes?: string | null;
  termsConditions?: string | null;
  showRates: boolean;
  printStyle: PurchaseOrderPrintStyle;
};

const inr = (n: number) =>
  (Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type SizeWiseRow = {
  productName: string;
  color: string;
  hsnCode: string;
  sizes: { size: string; qty: number }[];
  qty: number;
  rates: Set<number>;
  amount: number;
};

/** Same item + colour in one row, sizes in the order they were added. */
function purchaseOrderSizeWiseRows(lines: PurchaseOrderPrintLine[]): SizeWiseRow[] {
  const map = new Map<string, SizeWiseRow>();
  for (const l of lines) {
    const key = `${l.productName}\u0000${l.color || ""}`;
    let row = map.get(key);
    if (!row) {
      row = { productName: l.productName, color: l.color || "", hsnCode: l.hsnCode || "", sizes: [], qty: 0, rates: new Set(), amount: 0 };
      map.set(key, row);
    }
    const size = l.size || "-";
    const existing = row.sizes.find((s) => s.size === size);
    if (existing) existing.qty += l.qty;
    else row.sizes.push({ size, qty: l.qty });
    row.qty += l.qty;
    row.rates.add(l.rate);
    row.amount += l.amount;
  }
  return [...map.values()];
}

export const PurchaseOrderPrint = forwardRef<HTMLDivElement, PurchaseOrderPrintProps>(function PurchaseOrderPrint(p, ref) {
  const totalQty = p.lines.reduce((s, l) => s + (Number(l.qty) || 0), 0);
  const showColour = p.lines.some((l) => l.color);
  const showHsn = p.lines.some((l) => l.hsnCode);
  const showBarcode = p.lines.some((l) => l.barcode);
  const showDisc = p.showRates && p.lines.some((l) => (l.discountPercent || 0) > 0);
  const sizeRows = p.printStyle === "size-wise" ? purchaseOrderSizeWiseRows(p.lines) : [];
  const th = "po-print-th";
  const td = "po-print-td";

  return (
    <div ref={ref} className="purchase-order-print" data-testid="purchase-order-print">
      <style>{`
        .purchase-order-print { width: 190mm; margin: 0 auto; padding: 4mm 2mm; background: #fff; color: #0f172a;
          font-family: Inter, "Segoe UI", Arial, sans-serif; font-size: 11.5px; line-height: 1.35;
          -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .purchase-order-print table { width: 100%; border-collapse: collapse; }
        .purchase-order-print .po-print-th { background: #134e4a; color: #fff; font-weight: 700; font-size: 10.5px;
          text-transform: uppercase; letter-spacing: .03em; padding: 5px 6px; border: 1px solid #134e4a; text-align: left; }
        .purchase-order-print .po-print-td { padding: 4px 6px; border: 1px solid #cbd5e1; vertical-align: top; }
        .purchase-order-print table.po-items tbody tr:nth-child(even) td { background: #f0fdfa; }
        .purchase-order-print td, .purchase-order-print th { border-bottom: 0; font-size: inherit; letter-spacing: normal; text-transform: none; color: inherit; background: transparent; }
        .purchase-order-print .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .purchase-order-print .ctr { text-align: center; }
        .purchase-order-print .box { border: 1px solid #99a8b8; border-radius: 4px; padding: 6px 8px; }
        .purchase-order-print .lbl { font-size: 9.5px; font-weight: 700; color: #0f766e; text-transform: uppercase; letter-spacing: .06em; }
        .purchase-order-print .chip { display: inline-block; border: 1px solid #99f6e4; background: #f0fdfa; border-radius: 3px;
          padding: 0 4px; margin: 1px 3px 1px 0; font-weight: 700; white-space: nowrap; }
        .purchase-order-print tr { page-break-inside: avoid; }
      `}</style>

      {/* Shop */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, borderBottom: "3px solid #134e4a", paddingBottom: 6 }}>
        {p.logoUrl && <img src={p.logoUrl} alt="" style={{ height: 56, maxWidth: 120, objectFit: "contain" }} />}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: ".01em", textTransform: "uppercase" }}>{p.businessName}</div>
          {p.address && <div style={{ whiteSpace: "pre-line" }}>{p.address}</div>}
          <div>
            {[p.mobile && `Mobile: ${p.mobile}`, p.email && `Email: ${p.email}`].filter(Boolean).join("   ·   ")}
          </div>
          {p.gstNumber && <div style={{ fontWeight: 700 }}>GSTIN: {p.gstNumber}</div>}
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ background: "#134e4a", color: "#fff", fontWeight: 800, fontSize: 16, letterSpacing: ".12em", padding: "6px 14px", borderRadius: 4 }}>
            PURCHASE ORDER
          </div>
        </div>
      </div>

      {/* Supplier + order */}
      <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 8, margin: "8px 0" }}>
        <div className="box">
          <div className="lbl">Order to (Supplier)</div>
          <div style={{ fontSize: 14, fontWeight: 800 }}>{p.supplierName || "-"}</div>
          {p.supplierAddress && <div style={{ whiteSpace: "pre-line" }}>{p.supplierAddress}</div>}
          {p.supplierPhone && <div>Mobile: {p.supplierPhone}</div>}
          {p.supplierEmail && <div>Email: {p.supplierEmail}</div>}
          {p.supplierGst && <div style={{ fontWeight: 700 }}>GSTIN: {p.supplierGst}</div>}
        </div>
        <div className="box">
          <table>
            <tbody>
              {[
                ["PO No.", p.orderNumber],
                ["PO Date", format(p.orderDate, "dd-MM-yyyy")],
                ["Delivery by", p.expectedDelivery ? format(p.expectedDelivery, "dd-MM-yyyy") : "-"],
                ...(p.showRates ? [["Rates", p.taxType === "inclusive" ? "GST included" : "GST extra"]] : []),
              ].map(([k, v]) => (
                <tr key={k}>
                  <td style={{ padding: "1px 0", color: "#0f766e", fontWeight: 700, width: "42%" }}>{k}</td>
                  <td style={{ padding: "1px 0", fontWeight: 800 }}>{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div style={{ marginBottom: 6 }}>Dear Sir, please supply the following goods as per the terms below.</div>

      {/* Items */}
      {p.printStyle === "size-wise" ? (
        <table className="po-items">
          <thead>
            <tr>
              <th className={th} style={{ width: 28 }}>#</th>
              <th className={th}>Item</th>
              {showColour && <th className={th}>Colour</th>}
              <th className={th}>Sizes / Qty</th>
              <th className={`${th} num`}>Qty</th>
              {p.showRates && <th className={`${th} num`}>Rate</th>}
              {p.showRates && <th className={`${th} num`}>Amount</th>}
            </tr>
          </thead>
          <tbody>
            {sizeRows.map((r, i) => (
              <tr key={`${r.productName}-${r.color}`}>
                <td className={`${td} ctr`}>{i + 1}</td>
                <td className={td} style={{ fontWeight: 700 }}>
                  {r.productName}
                  {showHsn && r.hsnCode && <div style={{ fontSize: 9.5, color: "#475569", fontWeight: 400 }}>HSN {r.hsnCode}</div>}
                </td>
                {showColour && <td className={td}>{r.color || "-"}</td>}
                <td className={td}>
                  {r.sizes.map((s) => (
                    <span key={s.size} className="chip">{s.size}: {s.qty}</span>
                  ))}
                </td>
                <td className={`${td} num`} style={{ fontWeight: 800 }}>{r.qty}</td>
                {p.showRates && <td className={`${td} num`}>{r.rates.size === 1 ? inr([...r.rates][0]) : "Size wise"}</td>}
                {p.showRates && <td className={`${td} num`} style={{ fontWeight: 700 }}>{inr(r.amount)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <table className="po-items">
          <thead>
            <tr>
              <th className={th} style={{ width: 28 }}>#</th>
              <th className={th}>Item</th>
              {showColour && <th className={th}>Colour</th>}
              <th className={`${th} ctr`}>Size</th>
              {showBarcode && <th className={th}>Barcode</th>}
              {showHsn && <th className={th}>HSN</th>}
              <th className={`${th} num`}>Qty</th>
              {p.showRates && <th className={`${th} num`}>Rate</th>}
              {showDisc && <th className={`${th} num`}>Disc %</th>}
              {p.showRates && <th className={`${th} num`}>GST %</th>}
              {p.showRates && <th className={`${th} num`}>Amount</th>}
            </tr>
          </thead>
          <tbody>
            {p.lines.map((l, i) => (
              <tr key={i}>
                <td className={`${td} ctr`}>{i + 1}</td>
                <td className={td} style={{ fontWeight: 700 }}>{l.productName}</td>
                {showColour && <td className={td}>{l.color || "-"}</td>}
                <td className={`${td} ctr`} style={{ fontWeight: 700 }}>{l.size || "-"}</td>
                {showBarcode && <td className={td} style={{ fontFamily: "monospace" }}>{l.barcode || ""}</td>}
                {showHsn && <td className={td}>{l.hsnCode || ""}</td>}
                <td className={`${td} num`} style={{ fontWeight: 800 }}>{l.qty}</td>
                {p.showRates && <td className={`${td} num`}>{inr(l.rate)}</td>}
                {showDisc && <td className={`${td} num`}>{l.discountPercent ? `${l.discountPercent}%` : ""}</td>}
                {p.showRates && <td className={`${td} num`}>{l.gstPercent}%</td>}
                {p.showRates && <td className={`${td} num`} style={{ fontWeight: 700 }}>{inr(l.amount)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* Totals */}
      <div style={{ display: "grid", gridTemplateColumns: p.showRates ? "1.3fr 1fr" : "1fr", gap: 8, marginTop: 8 }}>
        <div className="box" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div>
            <span className="lbl">Total Qty </span>
            <span style={{ fontSize: 15, fontWeight: 800 }}>{totalQty}</span>
            <span style={{ color: "#475569" }}>   ({p.lines.length} {p.lines.length === 1 ? "line" : "lines"})</span>
          </div>
          {p.showRates && (
            <div>
              <span className="lbl">Amount in words </span>
              <span style={{ fontWeight: 700 }}>{numberToWords(Math.round(p.netAmount))}</span>
            </div>
          )}
        </div>
        {p.showRates && (
          <div className="box">
            <table>
              <tbody>
                {[
                  ["Gross Amount", p.grossAmount, true],
                  ["Discount", -p.discountAmount, p.discountAmount > 0],
                  ["Taxable Value", p.taxableAmount, true],
                  [p.taxType === "inclusive" ? "GST (included)" : "GST", p.gstAmount, true],
                  ["Other Charges", p.otherCharges, p.otherCharges !== 0],
                  ["Round Off", p.roundOff, Math.abs(p.roundOff) >= 0.005],
                ]
                  .filter((r) => r[2])
                  .map(([k, v]) => (
                    <tr key={k as string}>
                      <td style={{ padding: "1px 0" }}>{k as string}</td>
                      <td className="num" style={{ padding: "1px 0", fontWeight: 600 }}>{inr(v as number)}</td>
                    </tr>
                  ))}
                <tr>
                  <td style={{ paddingTop: 4, borderTop: "2px solid #134e4a", fontWeight: 800, fontSize: 14 }}>Net Amount</td>
                  <td className="num" style={{ paddingTop: 4, borderTop: "2px solid #134e4a", fontWeight: 800, fontSize: 14 }}>
                    ₹{inr(p.netAmount)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {(p.notes || p.termsConditions) && (
        <div style={{ display: "grid", gridTemplateColumns: p.notes && p.termsConditions ? "1fr 1fr" : "1fr", gap: 8, marginTop: 8 }}>
          {p.notes && (
            <div className="box">
              <div className="lbl">Notes</div>
              <div style={{ whiteSpace: "pre-line" }}>{p.notes}</div>
            </div>
          )}
          {p.termsConditions && (
            <div className="box">
              <div className="lbl">Terms &amp; Conditions</div>
              <div style={{ whiteSpace: "pre-line" }}>{p.termsConditions}</div>
            </div>
          )}
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginTop: 34 }}>
        <div style={{ textAlign: "center", minWidth: 160 }}>
          <div style={{ borderTop: "1px solid #64748b", paddingTop: 3 }}>Supplier's acceptance</div>
        </div>
        <div style={{ textAlign: "center", minWidth: 200 }}>
          <div style={{ fontWeight: 700, marginBottom: 26 }}>For {p.businessName}</div>
          <div style={{ borderTop: "1px solid #64748b", paddingTop: 3 }}>Authorised Signatory</div>
        </div>
      </div>
    </div>
  );
});
