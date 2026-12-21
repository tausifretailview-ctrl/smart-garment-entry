import React, { forwardRef } from "react";
import { format } from "date-fns";
import {
  buildPurchaseBillSizeGrid,
  formatPurchaseBillProductSubtitle,
  purchasePrintMargin,
  purchasePrintLineGst,
  purchasePrintNetRate,
  purchasePrintRateWithGst,
  type PurchaseBillPdfItemLayout,
  type PurchaseBillPrintLine,
} from "@/utils/purchaseBillPrintLayouts";

export type PurchaseBillPrintBill = {
  software_bill_no?: string | null;
  supplier_invoice_no?: string | null;
  supplier_name?: string | null;
  bill_date?: string | null;
  gross_amount?: number | null;
  discount_amount?: number | null;
  gst_amount?: number | null;
  net_amount?: number | null;
  total_qty?: number | null;
  is_dc_purchase?: boolean | null;
  paymentLabel?: string;
  notes?: string | null;
};

type BusinessDetails = {
  business_name?: string;
  address?: string;
  mobile_number?: string;
  email_id?: string;
  gst_number?: string;
};

export type PurchaseBillPrintProps = {
  bill: PurchaseBillPrintBill;
  items: PurchaseBillPrintLine[];
  businessDetails?: BusinessDetails;
  logoUrl?: string;
  itemLayout: PurchaseBillPdfItemLayout;
  /** Shop short name (Settings → shop short name), shown beside the business name so branches
   *  that share one name (e.g. PATEL R CHOICE) can be told apart. */
  shopShortName?: string;
  /** SALE PRICE column after Buy Rate. */
  showSalePrice?: boolean;
  /** MARGIN ₹ / MARGIN % after Amount (Settings → Purchase margin columns + user column right). */
  showMargin?: boolean;
  /** GST-inclusive view: no Size/Color columns, GST AMT column, Buy Rate / Amount / Margin with
   *  GST added, and no separate GST row in the totals. */
  gstInclusive?: boolean;
};

const fmt = (n: number) =>
  `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const th: React.CSSProperties = {
  border: "1px solid #ccc",
  padding: "4px 5px",
  background: "#f4f4f4",
  fontWeight: 700,
  fontSize: "9pt",
  textTransform: "uppercase",
};

const td: React.CSSProperties = {
  border: "1px solid #ddd",
  padding: "4px 5px",
  fontSize: "9pt",
  verticalAlign: "middle",
};

export const PurchaseBillPrint = forwardRef<HTMLDivElement, PurchaseBillPrintProps>(
  ({ bill, items, businessDetails, logoUrl, itemLayout, shopShortName, showSalePrice = false, showMargin = false, gstInclusive = false }, ref) => {
    const isDc = !!bill.is_dc_purchase;
    // DC bills carry no GST, so only the column hiding applies there.
    const inclGst = gstInclusive && !isDc;
    const showSizeColor = !gstInclusive;
    const billNo = bill.software_bill_no || "—";
    const billDate = bill.bill_date
      ? format(new Date(bill.bill_date + "T12:00:00"), "dd MMM yyyy")
      : "—";
    const totalQty = bill.total_qty ?? items.reduce((s, i) => s + i.qty, 0);

    const sizeGrid =
      itemLayout === "size-grid" ? buildPurchaseBillSizeGrid(items) : null;

    const marginHeads = (
      <>
        <th style={{ ...th, width: "9%", textAlign: "right" }}>Margin ₹</th>
        <th style={{ ...th, width: "7%", textAlign: "right" }}>Margin %</th>
      </>
    );
    // Per piece: sale rate − net purchase rate; % on the sale rate. Red when below zero.
    const marginCells = (saleRate: number, netRate: number) => {
      const { amount, percent } = purchasePrintMargin(saleRate, netRate);
      const color = amount < 0 ? "#dc2626" : undefined;
      return (
        <>
          <td style={{ ...td, textAlign: "right", color }}>{fmt(amount)}</td>
          <td style={{ ...td, textAlign: "right", color }}>{percent.toFixed(2)}%</td>
        </>
      );
    };

    const renderStandardOrBarcodeTable = () => {
      const showBarcode = itemLayout === "barcode";
      return (
        <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 8 }}>
          <thead>
            <tr>
              <th style={{ ...th, width: "4%" }}>#</th>
              <th style={{ ...th, textAlign: "left" }}>Product</th>
              {showBarcode && <th style={{ ...th, width: "14%" }}>Barcode</th>}
              {!showBarcode && !isDc && <th style={{ ...th, width: "8%" }}>HSN</th>}
              {showSizeColor && (
                <>
                  <th style={{ ...th, width: showBarcode ? "6%" : "7%" }}>Size</th>
                  <th style={{ ...th, width: "8%" }}>Color</th>
                </>
              )}
              <th style={{ ...th, width: "6%" }}>Qty</th>
              <th style={{ ...th, width: "10%", textAlign: "right" }}>
                {inclGst ? "Buy Rate (incl. GST)" : "Buy Rate"}
              </th>
              {showSalePrice && <th style={{ ...th, width: "10%", textAlign: "right" }}>Sale Price</th>}
              {!isDc && <th style={{ ...th, width: "6%" }}>GST%</th>}
              {inclGst && <th style={{ ...th, width: "9%", textAlign: "right" }}>GST Amt</th>}
              <th style={{ ...th, width: "11%", textAlign: "right" }}>
                {inclGst ? "Amount (incl. GST)" : "Amount"}
              </th>
              {showMargin && marginHeads}
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={(showBarcode ? 9 : isDc ? 8 : 9) - (showSizeColor ? 0 : 2) + (inclGst ? 1 : 0) + (showSalePrice ? 1 : 0) + (showMargin ? 2 : 0)} style={{ ...td, textAlign: "center" }}>
                  No line items
                </td>
              </tr>
            ) : (
              items.map((item, idx) => {
                const subtitle = showSizeColor
                  ? formatPurchaseBillProductSubtitle(item)
                  : item.brand || "";
                const netRate = purchasePrintNetRate(item);
                const lineGst = inclGst ? purchasePrintLineGst(item.lineTotal, item.gstPercent) : 0;
                const rate = inclGst ? purchasePrintRateWithGst(netRate, item.gstPercent) : item.purPrice;
                return (
                  <tr key={item.id} style={{ breakInside: "avoid" }}>
                    <td style={{ ...td, textAlign: "center" }}>{idx + 1}</td>
                    <td style={td}>
                      <div style={{ fontWeight: 600 }}>{item.productName}</div>
                      {!showBarcode && subtitle && (
                        <div style={{ fontSize: "8pt", color: "#444" }}>{subtitle}</div>
                      )}
                    </td>
                    {showBarcode && (
                      <td
                        style={{
                          ...td,
                          fontFamily: "monospace",
                          fontSize: "8pt",
                          textAlign: "center",
                        }}
                      >
                        {item.barcode || "—"}
                      </td>
                    )}
                    {!showBarcode && !isDc && (
                      <td style={{ ...td, textAlign: "center" }}>{item.hsn || "—"}</td>
                    )}
                    {showSizeColor && (
                      <>
                        <td style={{ ...td, textAlign: "center" }}>{item.size || "—"}</td>
                        <td style={{ ...td, textAlign: "center" }}>{item.color || "—"}</td>
                      </>
                    )}
                    <td style={{ ...td, textAlign: "center", fontWeight: 600 }}>{item.qty}</td>
                    <td style={{ ...td, textAlign: "right" }}>{fmt(rate)}</td>
                    {showSalePrice && (
                      <td style={{ ...td, textAlign: "right" }}>{fmt(item.salePrice || 0)}</td>
                    )}
                    {!isDc && (
                      <td style={{ ...td, textAlign: "center" }}>{item.gstPercent}%</td>
                    )}
                    {inclGst && <td style={{ ...td, textAlign: "right" }}>{fmt(lineGst)}</td>}
                    <td style={{ ...td, textAlign: "right", fontWeight: 600 }}>
                      {fmt(item.lineTotal + lineGst)}
                    </td>
                    {showMargin &&
                      marginCells(
                        item.salePrice || 0,
                        inclGst ? purchasePrintRateWithGst(netRate, item.gstPercent) : netRate,
                      )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      );
    };

    const renderSizeGridTable = () => {
      if (!sizeGrid) return null;
      const { columns, rows } = sizeGrid;
      return (
        <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 8 }}>
          <thead>
            <tr>
              <th style={{ ...th, width: "4%" }}>#</th>
              <th style={{ ...th, textAlign: "left" }}>Product</th>
              {showSizeColor && <th style={{ ...th, width: "8%" }}>Color</th>}
              {!isDc && <th style={{ ...th, width: "7%" }}>HSN</th>}
              {columns.map((sz) => (
                <th key={sz} style={{ ...th, width: "5%", textAlign: "center" }}>
                  {sz}
                </th>
              ))}
              <th style={{ ...th, width: "6%" }}>Total</th>
              <th style={{ ...th, width: "9%", textAlign: "right" }}>
                {inclGst ? "Buy Rate (incl. GST)" : "Buy Rate"}
              </th>
              {showSalePrice && <th style={{ ...th, width: "9%", textAlign: "right" }}>Sale Price</th>}
              {!isDc && <th style={{ ...th, width: "5%" }}>GST%</th>}
              {inclGst && <th style={{ ...th, width: "8%", textAlign: "right" }}>GST Amt</th>}
              <th style={{ ...th, width: "10%", textAlign: "right" }}>
                {inclGst ? "Amount (incl. GST)" : "Amount"}
              </th>
              {showMargin && marginHeads}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, idx) => {
              const rowGst = inclGst ? purchasePrintLineGst(row.amount, row.gstPercent) : 0;
              const rate = inclGst ? purchasePrintRateWithGst(row.netRate, row.gstPercent) : row.netRate;
              return (
              <tr key={row.key} style={{ breakInside: "avoid" }}>
                <td style={{ ...td, textAlign: "center" }}>{idx + 1}</td>
                <td style={{ ...td, fontWeight: 600 }}>{row.productName}</td>
                {showSizeColor && <td style={{ ...td, textAlign: "center" }}>{row.color || "—"}</td>}
                {!isDc && <td style={{ ...td, textAlign: "center" }}>{row.hsn || "—"}</td>}
                {columns.map((sz) => (
                  <td key={sz} style={{ ...td, textAlign: "center", fontWeight: 600 }}>
                    {row.qtyBySize[sz] ? row.qtyBySize[sz] : "—"}
                  </td>
                ))}
                <td style={{ ...td, textAlign: "center", fontWeight: 700 }}>{row.totalPairs}</td>
                <td style={{ ...td, textAlign: "right" }}>{fmt(rate)}</td>
                {showSalePrice && <td style={{ ...td, textAlign: "right" }}>{fmt(row.saleRate || 0)}</td>}
                {!isDc && (
                  <td style={{ ...td, textAlign: "center" }}>{row.gstPercent}%</td>
                )}
                {inclGst && <td style={{ ...td, textAlign: "right" }}>{fmt(rowGst)}</td>}
                <td style={{ ...td, textAlign: "right", fontWeight: 600 }}>{fmt(row.amount + rowGst)}</td>
                {showMargin && marginCells(row.saleRate, rate)}
              </tr>
              );
            })}
          </tbody>
        </table>
      );
    };

    return (
      <div
        ref={ref}
        className="purchase-bill-print print-document bg-white text-black"
        style={{ width: "210mm", minHeight: "297mm", padding: "8mm", fontFamily: "Arial, sans-serif" }}
      >
        <style>{`
          @media print {
            @page { size: A4 portrait; margin: 8mm; }
            .purchase-bill-print { margin: 0; padding: 0; }
          }
        `}</style>

        <div style={{ display: "flex", gap: 12, borderBottom: "2px solid #0f766e", paddingBottom: 8 }}>
          {logoUrl && (
            <img
              src={logoUrl}
              alt=""
              style={{ width: 48, height: 48, objectFit: "contain" }}
            />
          )}
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: "14pt", fontWeight: 800, color: "#0f766e" }}>
              {businessDetails?.business_name || "Business"}
              {shopShortName ? (
                <span
                  style={{
                    marginLeft: 8,
                    padding: "1px 6px",
                    border: "1px solid #0f766e",
                    borderRadius: 4,
                    fontSize: "10pt",
                    fontWeight: 700,
                    verticalAlign: "middle",
                  }}
                >
                  {shopShortName}
                </span>
              ) : null}
            </div>
            <div style={{ fontSize: "8pt", color: "#555", marginTop: 2 }}>{businessDetails?.address}</div>
            <div style={{ fontSize: "8pt", color: "#666", marginTop: 2 }}>
              {[businessDetails?.mobile_number, businessDetails?.email_id].filter(Boolean).join(" | ")}
              {businessDetails?.gst_number ? ` | GSTIN: ${businessDetails.gst_number}` : ""}
            </div>
          </div>
        </div>

        <div
          style={{
            marginTop: 8,
            fontSize: "11pt",
            fontWeight: 800,
            letterSpacing: "0.06em",
            color: "#134e4a",
          }}
        >
          PURCHASE BILL{isDc ? " (DC — No GST)" : ""}
        </div>

        <table
          style={{
            width: "100%",
            borderCollapse: "collapse",
            marginTop: 8,
            fontSize: "9pt",
          }}
        >
          <tbody>
            <tr>
              <td style={{ ...td, width: "50%" }}>
                <strong>Bill No:</strong> {billNo}
              </td>
              <td style={td}>
                <strong>Supplier Inv No:</strong> {bill.supplier_invoice_no || "—"}
              </td>
            </tr>
            <tr>
              <td style={td}>
                <strong>Supplier:</strong> {bill.supplier_name || "—"}
              </td>
              <td style={td}>
                <strong>Bill Date:</strong> {billDate}
              </td>
            </tr>
            <tr>
              <td style={td} colSpan={2}>
                <strong>Payment:</strong> {bill.paymentLabel || "—"}
                <span style={{ marginLeft: 16 }}>
                  <strong>Total Qty:</strong> {totalQty}
                </span>
              </td>
            </tr>
          </tbody>
        </table>

        {itemLayout === "size-grid" ? renderSizeGridTable() : renderStandardOrBarcodeTable()}

        <div
          style={{
            marginTop: 12,
            marginLeft: "auto",
            width: "55%",
            fontSize: "9pt",
            border: "1px solid #ddd",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              padding: "4px 8px",
              borderBottom: "1px solid #eee",
            }}
          >
            <span>{inclGst ? "Gross (incl. GST)" : "Gross"}</span>
            <span>
              {fmt(
                (Number(bill.gross_amount) || 0) + (inclGst ? Number(bill.gst_amount) || 0 : 0),
              )}
            </span>
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              padding: "4px 8px",
              borderBottom: "1px solid #eee",
            }}
          >
            <span>Discount</span>
            <span>{fmt(Number(bill.discount_amount) || 0)}</span>
          </div>
          {!isDc && !inclGst && (
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                padding: "4px 8px",
                borderBottom: "1px solid #eee",
              }}
            >
              <span>GST</span>
              <span>{fmt(Number(bill.gst_amount) || 0)}</span>
            </div>
          )}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              padding: "6px 8px",
              fontWeight: 800,
              fontSize: "10pt",
              background: "#f0fdfa",
            }}
          >
            <span>Net Payable</span>
            <span>{fmt(Number(bill.net_amount) || 0)}</span>
          </div>
        </div>

        {bill.notes ? (
          <div style={{ fontSize: "9pt", marginTop: 8 }}>Note: {bill.notes}</div>
        ) : null}
        <div style={{ fontSize: "8pt", color: "#666", marginTop: 12, textAlign: "right" }}>
          Generated{" "}
          {new Date().toLocaleString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })}
        </div>
      </div>
    );
  },
);

PurchaseBillPrint.displayName = "PurchaseBillPrint";
