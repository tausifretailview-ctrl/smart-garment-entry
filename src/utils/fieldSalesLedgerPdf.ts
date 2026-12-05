import { format } from "date-fns";
import {
  LEDGER_PDF,
  drawLedgerPdfCell,
  pdfSetDraw,
  pdfSetFill,
  pdfSetText,
  sanitizeLedgerPdfText,
} from "@/utils/customerLedgerPdfStyles";

/**
 * Field Sales → customer account → "PDF" / "Send PDF" (Dec 2026): the customer's account
 * statement (ledger) as an A4 PDF to download or send on WhatsApp. Built from the rows the
 * account screen already shows: opening balance, bills, payments, returns / credit notes with
 * the running balance, and the outstanding at the end.
 */

export type FieldLedgerRow = {
  /** yyyy-MM-dd, or "Opening Balance". */
  date: string;
  type: "sale" | "payment" | "sale_return" | "credit_note";
  reference: string;
  debit: number;
  credit: number;
  balance: number;
};

export type FieldLedgerPdfInput = {
  shopName: string;
  shopPhone?: string | null;
  customerName: string;
  customerPhone?: string | null;
  customerAddress?: string | null;
  rows: readonly FieldLedgerRow[];
  totalSales: number;
  totalPaid: number;
  openingBalance: number;
  /** Positive = the customer owes (Dr); negative = advance (Cr). */
  outstanding: number;
  asOf?: Date;
};

const TYPE_LABEL: Record<FieldLedgerRow["type"], string> = {
  sale: "Sale",
  payment: "Payment",
  sale_return: "Sale Return",
  credit_note: "Credit Note",
};

export function fieldLedgerRowType(r: Pick<FieldLedgerRow, "type" | "date">): string {
  return r.date === "Opening Balance" ? "Opening" : TYPE_LABEL[r.type] ?? r.type;
}

export const ledgerRupees = (n: number) => `Rs. ${Math.round(Math.abs(n)).toLocaleString("en-IN")}`;

/** "Rs. 1,200 Dr" / "Rs. 300 Cr" / "Rs. 0". */
export function ledgerBalanceText(n: number): string {
  const r = Math.round(n);
  if (r === 0) return "Rs. 0";
  return `${ledgerRupees(r)} ${r > 0 ? "Dr" : "Cr"}`;
}

export function fieldLedgerDate(date: string): string {
  if (!date || date === "Opening Balance") return "";
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? date : format(d, "dd/MM/yyyy");
}

/** File name: Ledger-RAJ_FOOTWEAR-05Dec2026.pdf */
export function fieldLedgerFileName(customerName: string, asOf: Date = new Date()): string {
  const name = sanitizeLedgerPdfText(customerName).replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "") || "Customer";
  return `Ledger-${name}-${format(asOf, "ddMMMyyyy")}.pdf`;
}

/** WhatsApp text that goes with the PDF. */
export function fieldLedgerMessage(input: Pick<FieldLedgerPdfInput, "customerName" | "shopName" | "outstanding" | "asOf">): string {
  const asOf = format(input.asOf ?? new Date(), "dd MMM yyyy");
  const bal = Math.round(input.outstanding);
  const balLine =
    bal > 0
      ? `*Outstanding: ₹${bal.toLocaleString("en-IN")}*`
      : bal < 0
        ? `*Advance with us: ₹${Math.abs(bal).toLocaleString("en-IN")}*`
        : "*No balance due*";
  return (
    `📊 *Account Statement*\n\n` +
    `Dear *${input.customerName}*,\n` +
    `Your account statement with ${input.shopName} as on ${asOf} is attached.\n\n` +
    `${balLine}\n\n` +
    (bal > 0 ? `Please clear your dues at the earliest. ` : "") +
    `Thank you! 🙏`
  );
}

export async function buildFieldLedgerPdf(input: FieldLedgerPdfInput): Promise<Blob> {
  const { default: jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const asOf = input.asOf ?? new Date();
  const margin = 12;
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const tableW = pageW - margin * 2;
  const ratios = [22, 22, 40, 26, 26, 30];
  const sum = ratios.reduce((a, b) => a + b, 0);
  const cols = ratios.map((r) => (r / sum) * tableW);
  const headers = ["Date", "Type", "Reference", "Debit", "Credit", "Balance"];
  const right = [false, false, false, true, true, true];
  const rowH = 7;

  // Header band
  pdfSetFill(doc, LEDGER_PDF.headerBg);
  doc.rect(0, 0, pageW, 24, "F");
  pdfSetText(doc, LEDGER_PDF.headerText);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text(sanitizeLedgerPdfText(input.shopName) || "Account Statement", margin, 11);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(
    ["Account Statement", input.shopPhone ? `Ph: ${sanitizeLedgerPdfText(input.shopPhone)}` : ""].filter(Boolean).join("   "),
    margin,
    18,
  );
  doc.text(`As on ${format(asOf, "dd MMM yyyy")}`, pageW - margin, 18, { align: "right" });

  // Customer + summary
  let y = 32;
  pdfSetText(doc, LEDGER_PDF.text);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(sanitizeLedgerPdfText(input.customerName), margin, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  pdfSetText(doc, LEDGER_PDF.muted);
  const sub = [input.customerPhone, input.customerAddress].map((v) => sanitizeLedgerPdfText(v)).filter(Boolean).join("  |  ");
  if (sub) {
    y += 5;
    doc.text(sub, margin, y, { maxWidth: tableW });
  }

  y += 6;
  const boxes: Array<[string, string, readonly [number, number, number]]> = [
    ["Opening", ledgerBalanceText(input.openingBalance), LEDGER_PDF.text],
    ["Total Sales", ledgerRupees(input.totalSales), LEDGER_PDF.debit],
    ["Total Paid", ledgerRupees(input.totalPaid), LEDGER_PDF.credit],
    ["Outstanding", ledgerBalanceText(input.outstanding), input.outstanding > 0 ? LEDGER_PDF.debit : LEDGER_PDF.credit],
  ];
  const boxW = (tableW - 3 * 3) / 4;
  boxes.forEach(([label, value, color], i) => {
    const x = margin + i * (boxW + 3);
    pdfSetFill(doc, LEDGER_PDF.zebra);
    pdfSetDraw(doc, LEDGER_PDF.reconBorder);
    doc.setLineWidth(0.2);
    doc.rect(x, y, boxW, 13, "FD");
    pdfSetText(doc, LEDGER_PDF.muted);
    doc.setFontSize(7.5);
    doc.setFont("helvetica", "normal");
    doc.text(label, x + 2, y + 4.5);
    pdfSetText(doc, color);
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    drawLedgerPdfCell(doc, value, x, y + 10, boxW, { pad: 2 });
  });
  y += 19;

  const drawHeader = () => {
    pdfSetFill(doc, LEDGER_PDF.headerBg);
    doc.rect(margin, y, tableW, rowH, "F");
    pdfSetText(doc, LEDGER_PDF.headerText);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    let x = margin;
    headers.forEach((h, i) => {
      drawLedgerPdfCell(doc, h, x, y + 4.8, cols[i], { align: right[i] ? "right" : "left" });
      x += cols[i];
    });
    y += rowH;
  };

  drawHeader();
  doc.setFontSize(8);
  input.rows.forEach((r, idx) => {
    if (y + rowH > pageH - 16) {
      doc.addPage();
      y = margin;
      drawHeader();
    }
    const opening = r.date === "Opening Balance";
    if (opening) pdfSetFill(doc, LEDGER_PDF.openingBg);
    else if (idx % 2 === 1) pdfSetFill(doc, LEDGER_PDF.zebra);
    if (opening || idx % 2 === 1) doc.rect(margin, y, tableW, rowH, "F");
    doc.setFont("helvetica", opening ? "bold" : "normal");
    const cells = [
      fieldLedgerDate(r.date),
      fieldLedgerRowType(r),
      r.reference === "Opening" ? "Opening balance" : r.reference,
      r.debit > 0 ? ledgerRupees(r.debit) : "",
      r.credit > 0 ? ledgerRupees(r.credit) : "",
      ledgerBalanceText(r.balance),
    ];
    const colors = [LEDGER_PDF.text, LEDGER_PDF.muted, LEDGER_PDF.text, LEDGER_PDF.debit, LEDGER_PDF.credit, r.balance > 0 ? LEDGER_PDF.balanceDr : LEDGER_PDF.balanceCr];
    let x = margin;
    cells.forEach((c, i) => {
      pdfSetText(doc, opening && i < 3 ? LEDGER_PDF.openingText : colors[i]);
      drawLedgerPdfCell(doc, c, x, y + 4.8, cols[i], { align: right[i] ? "right" : "left" });
      x += cols[i];
    });
    pdfSetDraw(doc, LEDGER_PDF.totalsBg);
    doc.setLineWidth(0.15);
    doc.line(margin, y + rowH, margin + tableW, y + rowH);
    y += rowH;
  });

  // Closing line
  if (y + rowH + 4 > pageH - 16) {
    doc.addPage();
    y = margin;
  }
  y += 1;
  pdfSetFill(doc, LEDGER_PDF.totalsBg);
  doc.rect(margin, y, tableW, rowH + 1, "F");
  pdfSetText(doc, LEDGER_PDF.text);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text(input.outstanding < 0 ? "Advance with us" : "Closing balance (outstanding)", margin + 2, y + 5.3);
  pdfSetText(doc, input.outstanding > 0 ? LEDGER_PDF.debit : LEDGER_PDF.credit);
  doc.text(ledgerBalanceText(input.outstanding), margin + tableW - 2, y + 5.3, { align: "right" });

  // Page numbers
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    pdfSetText(doc, LEDGER_PDF.muted);
    doc.text(`Page ${p} of ${pages}`, pageW - margin, pageH - 8, { align: "right" });
    doc.text(`Generated ${format(new Date(), "dd MMM yyyy, hh:mm a")}`, margin, pageH - 8);
  }

  return doc.output("blob");
}
