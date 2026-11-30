import { forwardRef, type CSSProperties, type ReactNode } from "react";
import type { PosThermalPaper } from "@/utils/invoicePrintFormat";
import {
  slipAmountWords,
  slipDate,
  slipDateTime,
  slipDenominationRows,
  slipMoney,
  slipTotal,
  type CashTallySlipData,
} from "@/utils/cashTallySlip";

/** Thermal "Acknowledgement Receipt" for the cash handed over at day close / shift close. */
export const CashTallyThermalSlip = forwardRef<HTMLDivElement, { data: CashTallySlipData; paper?: PosThermalPaper }>(
  ({ data, paper = "80mm" }, ref) => {
    const narrow = paper === "58mm";
    const width = narrow ? "52mm" : "72mm";
    const base: CSSProperties = {
      width,
      maxWidth: width,
      padding: narrow ? "2mm 1mm 2mm 2mm" : "2mm 2mm 2mm 4mm",
      background: "#fff",
      color: "#000",
      fontFamily: "'Courier New', Courier, monospace",
      fontSize: narrow ? "11px" : "12.5px",
      lineHeight: 1.4,
      fontWeight: 700,
      boxSizing: "border-box",
      WebkitPrintColorAdjust: "exact",
      printColorAdjust: "exact",
    };
    const rule: CSSProperties = { borderTop: "1px dashed #000", margin: "3px 0" };
    const row: CSSProperties = { display: "flex", justifyContent: "space-between", gap: "4px" };
    const total = slipTotal(data);

    const Line = ({ label, value, testId }: { label: ReactNode; value: string; testId?: string }) => (
      <div style={row} data-slip-line={testId}>
        <span>{label}</span>
        <span style={{ whiteSpace: "nowrap" }}>{value}</span>
      </div>
    );

    return (
      <div ref={ref} className="thermal-print-80mm cash-tally-slip" style={base} data-testid="cash-tally-slip">
        <div style={{ fontSize: narrow ? "14px" : "16px", fontWeight: 900 }}>{data.businessName}</div>
        <div style={row}>
          <span>Acknowledgement Receipt</span>
          <span>{data.receiptNo != null ? `No. ${data.receiptNo}` : ""}</span>
        </div>
        <div style={rule} />
        <Line label={`Branch : ${data.branch || "-"}`} value={`Date : ${slipDate(data.date)}`} />
        <Line label={`User   : ${data.user || "-"}`} value={data.machine ? `Machine : ${data.machine}` : ""} />
        <div>Cashier: {data.cashier || "-"}</div>
        <div>Narration: {data.narration || ""}</div>
        <div>Deposited on: {slipDateTime(data.depositedAt)}</div>
        <div style={rule} />
        <div>Denomination (Notes)</div>
        {slipDenominationRows(data.notes, data.coins).map((r) => (
          <div key={r.label} style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: "4px" }}>
            <span style={{ textAlign: "right" }}>{r.count == null ? r.label : `${r.label} x`}</span>
            <span style={{ minWidth: "3ch", textAlign: "right" }}>{r.count == null ? "" : r.count}</span>
            <span style={{ textAlign: "right" }}>{slipMoney(r.amount)}</span>
          </div>
        ))}
        <div style={rule} />
        <Line label="CASH" value={slipMoney(data.cash)} testId="cash" />
        <div style={rule} />
        <Line label="CREDIT/DEBIT CARD" value={slipMoney(data.card)} testId="card" />
        <div style={rule} />
        <Line label="UPI" value={slipMoney(data.upi)} testId="upi" />
        <div style={rule} />
        <Line label="TOTAL AMOUNT :" value={slipMoney(total)} testId="total" />
        <div style={{ fontWeight: 400 }}>{slipAmountWords(total)}</div>

        {data.sale != null || data.saleReturn || data.discount != null || data.pointsRedeemed ? (
          <>
            <div style={rule} />
            {data.sale != null ? <Line label="Total sale" value={slipMoney(data.sale)} testId="sale" /> : null}
            {data.saleReturn ? (
              <Line
                label={`Sale return${data.saleReturn.count ? ` (${data.saleReturn.count})` : ""}`}
                value={slipMoney(data.saleReturn.amount)}
                testId="sale-return"
              />
            ) : null}
            {data.discount != null ? <Line label="Discount" value={slipMoney(data.discount)} testId="discount" /> : null}
            {data.pointsRedeemed ? (
              <Line
                label={`Points redeemed${data.pointsRedeemed.bills ? ` (${data.pointsRedeemed.bills} bill${data.pointsRedeemed.bills === 1 ? "" : "s"})` : ""}`}
                value={slipMoney(data.pointsRedeemed.amount)}
                testId="points"
              />
            ) : null}
            {data.difference != null && Math.abs(data.difference) >= 0.01 ? (
              <Line
                label={data.difference < 0 ? "Cash short" : "Cash excess"}
                value={slipMoney(Math.abs(data.difference))}
                testId="difference"
              />
            ) : null}
          </>
        ) : null}

        <div style={{ ...row, marginTop: "14mm", fontWeight: 400, alignItems: "flex-start" }}>
          <span>Cashier</span>
          <span>Sr. Cashier</span>
          <span style={{ textAlign: "right" }}>
            Br. Manager
            <br />/Supervisor
          </span>
        </div>
      </div>
    );
  },
);
CashTallyThermalSlip.displayName = "CashTallyThermalSlip";
