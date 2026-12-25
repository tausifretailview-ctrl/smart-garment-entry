import { forwardRef } from "react";
import { format } from "date-fns";
import { money2, type OrderDetails } from "@/utils/orderDetailsPrint";

/**
 * Sale order "Order Details" print: heading block, then the order by article and colour with sizes
 * as 6/1, 7/1, 8/2 and a grand total (see src/utils/orderDetailsPrint.ts). Inline styles so the
 * colours print the same on paper, in a PDF and on a phone.
 */
export type OrderDetailsPrintProps = {
  companyName: string;
  orderNumber: string;
  orderDate?: Date | null;
  /** Shown as "Customer ID": the customer's mobile number (the app keeps no separate customer code). */
  customerId?: string | null;
  customerName: string;
  deliveryDate?: Date | null;
  narration?: string | null;
  salesman?: string | null;
  details: OrderDetails;
  /** Smaller type for a phone screen. */
  compact?: boolean;
  /** Heading, e.g. "Order Details - Pending Items". */
  title?: string;
};

const GREEN = "#1b8a3a";
const BORDER = "#9ca3af";
const ARTICLE_BG = "#d6e9f8";
const TOTAL_BG = "#2bb3a8";

const dateText = (d?: Date | null) => (d && !Number.isNaN(d.getTime()) ? format(d, "dd/MM/yyyy") : "");

export const OrderDetailsPrint = forwardRef<HTMLDivElement, OrderDetailsPrintProps>(function OrderDetailsPrint(
  { companyName, orderNumber, orderDate, customerId, customerName, deliveryDate, narration, salesman, details, compact = false, title = "Order Details" },
  ref,
) {
  const fontSize = compact ? 12 : 13;
  // The app's own table styles (capital grey headings, striped rows) are switched off here.
  const cell: React.CSSProperties = {
    border: `1px solid ${BORDER}`,
    padding: compact ? "3px 4px" : "4px 6px",
    verticalAlign: "top",
    color: "inherit",
    background: "transparent",
    textTransform: "none",
    letterSpacing: "normal",
    fontSize: "inherit",
  };
  const num: React.CSSProperties = { ...cell, textAlign: "right", whiteSpace: "nowrap" };
  const info: Array<[string, string]> = [
    ["Company Name", companyName],
    ["Order No", orderNumber],
    ...(orderDate ? ([["Order Date", dateText(orderDate)]] as Array<[string, string]>) : []),
    ["Customer ID", customerId?.trim() || ""],
    ["Customer Name", customerName],
    ["Delivery Date", dateText(deliveryDate)],
    ...(salesman?.trim() ? ([["Salesman", salesman.trim()]] as Array<[string, string]>) : []),
    ["Narration", narration?.trim() || ""],
  ];

  return (
    <div
      ref={ref}
      className="sale-order-print-container order-details-print"
      data-testid="order-details-print"
      style={{ background: "#fff", color: "#111", fontFamily: "Arial, Helvetica, sans-serif", fontSize, padding: compact ? 8 : 16, WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }}
    >
      <div style={{ color: GREEN, fontWeight: 700, fontSize: compact ? 18 : 22, marginBottom: 8 }}>{title}</div>
      <table style={{ borderCollapse: "collapse", marginBottom: 12 }}>
        <tbody>
          {info.map(([label, value]) => (
            <tr key={label} style={{ background: "transparent" }}>
              <td style={{ padding: "2px 16px 2px 0", fontWeight: 700, whiteSpace: "nowrap", verticalAlign: "top", fontSize: "inherit", border: "none" }}>{label}:</td>
              <td style={{ padding: "2px 0", verticalAlign: "top", fontSize: "inherit", border: "none" }}>{value}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div style={{ fontWeight: 700, fontSize: fontSize + 2, marginBottom: 4 }}>Line Items</div>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ background: "#f3f4f6", fontWeight: 700 }}>
            <th style={{ ...cell, width: compact ? 10 : 24 }} />
            <th style={{ ...cell, textAlign: "left" }}>Colour</th>
            <th style={{ ...cell, textAlign: "left" }}>Size/Qty</th>
            <th style={{ ...num, width: 40 }}>Qty</th>
            <th style={{ ...num, width: compact ? 70 : 90 }}>Price</th>
          </tr>
        </thead>
        <tbody>
          {details.articles.map((a) => (
            <ArticleRows key={a.heading} article={a} cell={cell} num={num} />
          ))}
          <tr style={{ background: TOTAL_BG, color: "#fff", fontWeight: 700 }} data-testid="order-details-total">
            <td style={cell} colSpan={3}>Grand Total</td>
            <td style={num}>{details.totalQty}</td>
            <td style={num}>{money2(details.totalAmount)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
});

function ArticleRows({
  article,
  cell,
  num,
}: {
  article: OrderDetails["articles"][number];
  cell: React.CSSProperties;
  num: React.CSSProperties;
}) {
  return (
    <>
      <tr style={{ background: ARTICLE_BG, fontWeight: 700 }} data-testid="order-details-article">
        <td style={cell} colSpan={5}>{article.heading}</td>
      </tr>
      {article.colours.map((c) => (
        <tr key={c.colour} data-testid="order-details-colour" style={{ background: "#fff" }}>
          <td style={cell} />
          <td style={cell}>{c.colour}</td>
          <td style={cell}>{c.sizeText}</td>
          <td style={num}>{c.qty}</td>
          <td style={num}>{money2(c.amount)}</td>
        </tr>
      ))}
    </>
  );
}
