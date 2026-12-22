import { forwardRef, type CSSProperties, type ReactNode } from "react";
import type { PosThermalPaper } from "@/utils/invoicePrintFormat";
import {
  slipAmountWords,
  slipDate,
  slipDateTime,
  slipDenominationRows,
  slipMoney,
  slipSaleSummary,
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
      // Dec 2026 (PRC): Courier at 11-12px printed faint and small on the thermal roll. Bold Arial
      // with even-width digits prints much darker; the .cash-tally-slip rule in index.css keeps the
      // general thermal 11px !important rule from shrinking it again.
      fontFamily: "Arial, Helvetica, sans-serif",
      fontVariantNumeric: "tabular-nums",
      fontSize: narrow ? "12.5px" : "14px",
      ["--cash-slip-font-size" as string]: narrow ? "12.5px" : "14px",
      lineHeight: 1.35,
      fontWeight: 700,
      boxSizing: "border-box",
      WebkitPrintColorAdjust: "exact",
      printColorAdjust: "exact",
    };
    const rule: CSSProperties = { borderTop: "1.5px dashed #000", margin: "4px 0" };
    const row: CSSProperties = { display: "flex", justifyContent: "space-between", gap: "4px" };
    const total = slipTotal(data);
    const summary = slipSaleSummary(data);
    const heading: CSSProperties = { fontWeight: 900, marginTop: "2px", fontSize: narrow ? "13px" : "15px", textDecoration: "underline" };
    const big: CSSProperties = { fontSize: narrow ? "14.5px" : "17px", fontWeight: 900 };
    const minus = (n: number) => (n ? `-${slipMoney(n)}` : slipMoney(0));
    // Dec 2026 (PRC): a line whose value is 0 is left off the slip (Discount 0, S/R adjust 0, Card 0,
    // 100 x 0 …). Sale, NET SALE, TOTAL, Cash expected and CASH COUNTED always print.
    const nonZero = (n: unknown) => Math.abs(Number(n) || 0) >= 0.01;
    // Cash expected = opening + cash received for the net sale + other cash in / out (old balance,
    // advance, expenses, supplier payments…), shown when the expected cash is known.
    const drawer =
      data.difference != null && summary
        ? (() => {
            const expected = Math.round((Number(data.cash) - data.difference) * 100) / 100;
            const opening = Math.round((Number(data.openingCash) || 0) * 100) / 100;
            const cashReceived = summary.received.find((l) => l.key === "cash")?.amount ?? 0;
            return { opening, cashReceived, expected, other: Math.round((expected - opening - cashReceived) * 100) / 100 };
          })()
        : null;

    const showPointsIssued = !!data.dayPoints && Math.round(Number(data.dayPoints.issued) || 0) !== 0;
    const showPointsUsed = !!data.dayPoints && Math.round(Number(data.dayPoints.redeemed) || 0) !== 0;
    const showPointsCheck = data.pointsCheck != null && nonZero(data.pointsCheck);
    const showSrCheck = data.srAdjustCheck != null && nonZero(data.srAdjustCheck);

    const Line = ({ label, value, testId, indent }: { label: ReactNode; value: string; testId?: string; indent?: boolean }) => (
      <div style={indent ? { ...row, paddingLeft: "2ch" } : row} data-slip-line={testId}>
        <span>{label}</span>
        <span style={{ whiteSpace: "nowrap" }}>{value}</span>
      </div>
    );

    return (
      <div ref={ref} className="thermal-print-80mm cash-tally-slip" style={base} data-testid="cash-tally-slip">
        <div style={{ fontSize: narrow ? "17px" : "20px", fontWeight: 900, textAlign: "center", lineHeight: 1.2 }}>{data.businessName}</div>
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
        {/* Dec 2026 (PRC): cash count comes first, right after the shop details. */}
        <div style={{ ...rule, borderTopStyle: "double", borderTopWidth: "3px" }} />
        <div style={heading}>CASH COUNT</div>
        <div>Denomination (Notes)</div>
        {slipDenominationRows(data.notes, data.coins).filter((r) => nonZero(r.amount)).map((r) => (
          <div key={r.label} style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: "4px" }}>
            <span style={{ textAlign: "right" }}>{r.count == null ? r.label : `${r.label} x`}</span>
            <span style={{ minWidth: "3ch", textAlign: "right" }}>{r.count == null ? "" : r.count}</span>
            <span style={{ textAlign: "right" }}>{slipMoney(r.amount)}</span>
          </div>
        ))}
        <div style={rule} />
        {drawer ? (
          <>
            {nonZero(drawer.opening) ? <Line label="Opening cash" value={slipMoney(drawer.opening)} testId="opening" /> : null}
            {nonZero(drawer.cashReceived) ? (
              <Line label="+ Cash received" value={slipMoney(drawer.cashReceived)} testId="cash-received" />
            ) : null}
            {Math.abs(drawer.other) >= 0.01 ? (
              <Line
                label={drawer.other < 0 ? "- Cash paid out" : "+ Other cash in"}
                value={slipMoney(Math.abs(drawer.other))}
                testId="other-cash"
              />
            ) : null}
            <Line label="Cash expected" value={slipMoney(drawer.expected)} testId="expected" />
          </>
        ) : null}
        <div style={big}>
          <Line label="CASH COUNTED" value={slipMoney(data.cash)} testId="counted" />
        </div>
        {data.difference != null && Math.abs(data.difference) >= 0.01 ? (
          <Line
            label={data.difference < 0 ? "Cash short" : "Cash excess"}
            value={slipMoney(Math.abs(data.difference))}
            testId="difference"
          />
        ) : null}

        <div style={{ ...rule, borderTopStyle: "double", borderTopWidth: "3px" }} />
        {summary ? (
          <>
            <div style={heading}>SALE SUMMARY</div>
            <Line
              label={`Sale${data.bills ? ` (${data.bills} bill${data.bills === 1 ? "" : "s"})` : ""}`}
              value={slipMoney(summary.gross)}
              testId="sale"
            />
            {nonZero(summary.discount) ? <Line label="Less: Discount" value={minus(summary.discount)} testId="discount" /> : null}
            {summary.points ? (
              <Line
                label={`Less: Points${summary.pointBills ? ` (${summary.pointBills} bill${summary.pointBills === 1 ? "" : "s"})` : ""}`}
                value={minus(summary.points)}
                testId="points"
              />
            ) : null}
            {nonZero(summary.returnAmount) ? (
              <Line
                label={`Less: S/R adjust${summary.returnCount ? ` (${summary.returnCount} bill${summary.returnCount === 1 ? "" : "s"})` : ""}`}
                value={minus(summary.returnAmount)}
                testId="sale-return"
              />
            ) : null}
            {summary.refund ? <Line label="Less: S/R refund" value={minus(summary.refund)} testId="sr-refund" /> : null}
            <div style={rule} />
            <div style={big}>
              <Line label="NET SALE" value={slipMoney(summary.net)} testId="net-sale" />
            </div>
            <div style={rule} />
            <div style={heading}>RECEIVED BY</div>
            {summary.received.filter((l) => nonZero(l.amount)).map((l) => (
              <Line key={l.key} label={l.label} value={slipMoney(l.amount)} testId={l.key} indent />
            ))}
            <div style={rule} />
            <div style={big}>
              <Line label="TOTAL :" value={slipMoney(summary.receivedTotal)} testId="total" />
            </div>
            <div style={{ fontWeight: 700 }}>{slipAmountWords(summary.receivedTotal)}</div>
          </>
        ) : (
          <>
            {nonZero(data.cash) ? <Line label="CASH" value={slipMoney(data.cash)} testId="cash" /> : null}
            {nonZero(data.card) ? <Line label="CREDIT/DEBIT CARD" value={slipMoney(data.card)} testId="card" /> : null}
            {nonZero(data.upi) ? <Line label="UPI" value={slipMoney(data.upi)} testId="upi" /> : null}
            <div style={rule} />
            <Line label="TOTAL AMOUNT :" value={slipMoney(total)} testId="total" />
            <div style={{ fontWeight: 700 }}>{slipAmountWords(total)}</div>
          </>
        )}

        {showPointsIssued || showPointsUsed || showPointsCheck || showSrCheck ? <div style={rule} /> : null}
        {showPointsIssued && data.dayPoints ? (
          <Line
            label={`POINTS ISSUED (${data.dayPoints.issuedBills})`}
            value={`${Math.round(data.dayPoints.issued)} pts`}
            testId="points-issued"
          />
        ) : null}
        {showPointsUsed && data.dayPoints ? (
          <Line
            label={`POINTS USED (${data.dayPoints.redeemedBills})`}
            value={`${Math.round(data.dayPoints.redeemed)} pts`}
            testId="points-used"
          />
        ) : null}
        {showPointsCheck ? (
          <Line label="POINTS REDEEMED RS" value={slipMoney(data.pointsCheck ?? 0)} testId="points-check" />
        ) : null}
        {showSrCheck ? (
          <Line label="S/R ADJUST" value={slipMoney(data.srAdjustCheck)} testId="sr-adjust-check" />
        ) : null}
        <div style={{ ...row, marginTop: "14mm", fontWeight: 700, alignItems: "flex-start" }}>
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
