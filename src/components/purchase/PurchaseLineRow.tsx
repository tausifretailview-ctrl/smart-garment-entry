import { Fragment, cloneElement, memo, useState, type ReactElement, type ReactNode, type Ref, type RefObject } from "react";
import { AlertTriangle, ChevronDown, Pencil, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CalculatorInput } from "@/components/ui/calculator-input";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { QtyInput } from "@/components/ui/qty-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getUOMLabel } from "@/constants/uom";
import { cn } from "@/lib/utils";
import {
  packRateFromPieceRate,
  packsFromPieces,
  pieceRateFromPackRate,
  piecesFromPacks,
  type PackUnit,
} from "@/lib/packUnits";
import { computePurchaseLineSubTotal } from "@/utils/excelImportUtils";
import { formatProductDescription } from "@/utils/purchaseProductDescription";
import { minQtyForUom } from "@/utils/qtyInput";
import {
  hsnHeading,
  nextInlineSearchIndex,
  purchaseInlineSearchRowSpans,
  purchaseLineMargin,
  purchaseMovableColShown,
  PURCHASE_MOVABLE_COLS,
  type PurchaseMovableCol,
} from "@/utils/purchaseLinesTable";
import { BILL_COL_DRAG_CLASS, type BillColumnDragProps } from "@/hooks/useBillColumnOrder";
import { formatMobileErpSizeCell } from "@/utils/retailErpWhatsAppProductLabel";

/** The Purchase Entry line fields the row shows and edits. */
export type PurchaseLineRowItem = {
  temp_id: string;
  product_name: string;
  size: string;
  qty: number;
  pur_price: number;
  sale_price: number;
  mrp?: number;
  gst_per: number;
  hsn_code?: string;
  barcode: string;
  discount_percent: number;
  line_total: number;
  brand?: string;
  category?: string;
  color?: string;
  style?: string;
  uom?: string;
  /** Batch & expiry (Settings → Purchase "Batch & expiry on purchase lines"). */
  batch_no?: string;
  expiry_date?: string;
  /** Packet barcodes (Settings → Purchase): pieces in one packet; "" = a normal line. */
  pack_pcs?: string;
};

export type PurchaseLineTextField = "batch_no" | "expiry_date" | "pack_pcs";

export type PurchaseLineEditableField = "qty" | "pur_price" | "sale_price" | "mrp" | "gst_per" | "discount_percent";

/** Which optional columns the table shows (user column permissions + Settings → Purchase MRP). */
export type PurchaseLineColumns = {
  showSize: boolean;
  /** Off in a no-barcode (wholesale) shop. */
  showBarcode?: boolean;
  showMrp: boolean;
  /** HSN code of the line; double-click opens the Edit panel on it (it is the product's HSN). */
  showHsn?: boolean;
  showGst: boolean;
  showDiscPercent: boolean;
  /** MARGIN ₹ / MARGIN % after TOTAL (Settings → Purchase). Default off. */
  showMargin?: boolean;
  /**
   * Order of the columns after ITEM NAME (Settings → Purchase "Drag to reorder bill columns").
   * Pass the same array while it does not change (rows are memo). Default: the app's order.
   */
  colOrder?: readonly PurchaseMovableCol[];
};

export type PurchaseLineRowProps<T extends PurchaseLineRowItem> = PurchaseLineColumns & {
  item: T;
  index: number;
  /** Set on the last line only: Alt+↓ / scan flows focus its QTY box. */
  qtyInputRef?: Ref<HTMLInputElement>;
  selected: boolean;
  /** Duplicate-barcode warning for this line, if any. */
  barcodeWarning?: string;
  /** Green tick after the Edit panel saved this line. */
  updated: boolean;
  isMobileERPMode: boolean;
  /** Mobile ERP "allow IMEI edit after save" and the bill is not locked. */
  imeiEditable: boolean;
  /** Same barcode series on: select the QTY text on focus. */
  selectQtyOnFocus: boolean;
  /** Pack unit of the item (1 CASE = 24 PCS): the line takes cases and the case rate too. */
  packUnit?: PackUnit | null;
  /** Handlers must be stable (useCallback) for memo to skip unchanged lines. */
  onToggleSelect: (tempId: string) => void;
  onUpdate: (tempId: string, field: PurchaseLineEditableField, value: number) => void;
  onRemove: (tempId: string) => void;
  onOpenEdit: (index: number, focusField?: string) => void;
  onImeiCorrection: (item: T, rawBarcode: string) => void;
  /** "Batch / Expiry" tick under the description (boxes when ticked); needs onUpdateText (stable). */
  showBatchExpiry?: boolean;
  onUpdateText?: (tempId: string, field: PurchaseLineTextField, value: string) => void;
  /** Packet barcodes (Settings → Purchase): "PCS/PKT" box under the description; needs onUpdateText. */
  showPackPcs?: boolean;
  /** Wholesale (Settings → Purchase): item name without category / style / brand. */
  hideCategoryStyleBrand?: boolean;
  /**
   * Wholesale "let users type their own barcode": click the barcode to type / scan a new one.
   * Stable (useCallback). Absent = the barcode is shown only.
   */
  onBarcodeEdit?: (item: T, rawBarcode: string) => void;
};

/** Barcode badge that turns into a box on click; Enter / ✓ / leaving the box saves, Esc cancels. */
function EditableBarcode({ barcode, onSave }: { barcode: string; onSave: (code: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(barcode);
  if (!editing) {
    return (
      <button
        type="button"
        data-testid="purchase-line-barcode-edit"
        title="Click to type or scan your own barcode"
        onClick={() => {
          setValue(barcode);
          setEditing(true);
        }}
        className="rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-[14px] text-blue-700 underline decoration-dotted underline-offset-2 hover:border-blue-400 hover:bg-blue-50"
      >
        {barcode || "—"}
      </button>
    );
  }
  const commit = () => {
    setEditing(false);
    const code = value.replace(/\s/g, "");
    if (code && code !== barcode) onSave(code);
  };
  return (
    <div className="flex items-center gap-1">
      <Input
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            commit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            setEditing(false);
          }
        }}
        onBlur={commit}
        aria-label="Own barcode"
        className="h-8 w-[8.5rem] px-2 font-mono text-[13px]"
      />
    </div>
  );
}

/** Batch no + expiry date under the description; saved on blur / pick so typing does not redraw the bill. */
function BatchExpiryInputs({
  tempId,
  productName,
  batchNo,
  expiryDate,
  onUpdateText,
}: {
  tempId: string;
  productName: string;
  batchNo: string;
  expiryDate: string;
  onUpdateText: (tempId: string, field: PurchaseLineTextField, value: string) => void;
}) {
  return (
    <div className="mt-1 flex items-center gap-1" onDoubleClick={(e) => e.stopPropagation()}>
      <input
        key={`batch-${batchNo}`}
        aria-label={`Batch no ${productName}`}
        placeholder="Batch"
        defaultValue={batchNo}
        maxLength={40}
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (v !== batchNo) onUpdateText(tempId, "batch_no", v);
        }}
        className="h-6 w-24 min-w-0 rounded border border-slate-200 bg-white px-1 text-[12px] font-semibold text-slate-700"
      />
      <label className="flex items-center gap-1 text-[10px] font-semibold uppercase text-slate-500">
        Exp
        <input
          type="date"
          aria-label={`Expiry date ${productName}`}
          value={expiryDate}
          onChange={(e) => onUpdateText(tempId, "expiry_date", e.target.value)}
          className="h-6 w-[8.5rem] min-w-0 rounded border border-slate-200 bg-white px-1 text-[12px] font-semibold text-slate-700"
        />
      </label>
    </div>
  );
}

/**
 * Packet barcodes: pieces in one packet of this line (5). Saved on the item when the bill saves;
 * Barcode Printing then prints one label per packet, and one scan on Sale Bill / POS adds 5.
 */
function PackPcsBox({
  tempId,
  productName,
  qty,
  packPcs,
  onUpdateText,
}: {
  tempId: string;
  productName: string;
  qty: number;
  packPcs: string;
  onUpdateText: (tempId: string, field: PurchaseLineTextField, value: string) => void;
}) {
  const pack = Number(packPcs) || 0;
  const labels = pack > 1 && qty > 0 ? Math.ceil(qty / pack) : 0;
  return (
    <div className="mt-1 flex items-center gap-1 text-[10px] font-semibold uppercase text-slate-500" onDoubleClick={(e) => e.stopPropagation()}>
      <label className="flex items-center gap-1">
        Pcs/Pkt
        <input
          key={`pack-${packPcs}`}
          aria-label={`Pieces per packet ${productName}`}
          inputMode="numeric"
          defaultValue={packPcs}
          placeholder="—"
          maxLength={5}
          onBlur={(e) => {
            const v = e.target.value.replace(/[^0-9]/g, "").replace(/^0+/, "");
            if (v !== packPcs) onUpdateText(tempId, "pack_pcs", v);
          }}
          className="h-6 w-14 min-w-0 rounded border border-slate-200 bg-white px-1 text-[12px] font-semibold text-slate-700"
        />
      </label>
      {labels > 0 ? (
        <span className="normal-case text-emerald-700" data-testid="pack-labels-hint">
          = {labels} {labels === 1 ? "packet" : "packets"}{qty % pack !== 0 ? ` (last one ${qty % pack} pcs)` : ""}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Small "Batch / Expiry" tick under the description: the boxes show only on the lines that need
 * them (milk, biscuits), not on every line (jeans). A line that already has a batch or expiry
 * (an opened bill) shows them ticked. Untick clears them, after asking when something is typed.
 */
function BatchExpiryToggle({
  tempId,
  productName,
  batchNo,
  expiryDate,
  onUpdateText,
}: {
  tempId: string;
  productName: string;
  batchNo: string;
  expiryDate: string;
  onUpdateText: (tempId: string, field: PurchaseLineTextField, value: string) => void;
}) {
  const hasValues = !!(batchNo || expiryDate);
  const [opened, setOpened] = useState(false);
  const open = opened || hasValues;
  return (
    <div onDoubleClick={(e) => e.stopPropagation()}>
      <label className="mt-1 inline-flex cursor-pointer select-none items-center gap-1 text-[10px] font-semibold uppercase text-slate-500">
        <input
          type="checkbox"
          aria-label={`Batch and expiry ${productName}`}
          checked={open}
          onChange={(e) => {
            if (e.target.checked) {
              setOpened(true);
              return;
            }
            if (hasValues && !window.confirm(`Remove the batch and expiry of ${productName}?`)) return;
            if (batchNo) onUpdateText(tempId, "batch_no", "");
            if (expiryDate) onUpdateText(tempId, "expiry_date", "");
            setOpened(false);
          }}
          className="h-3 w-3 accent-primary"
        />
        Batch / Expiry
      </label>
      {open ? (
        <BatchExpiryInputs
          tempId={tempId}
          productName={productName}
          batchNo={batchNo}
          expiryDate={expiryDate}
          onUpdateText={onUpdateText}
        />
      ) : null}
    </div>
  );
}

/**
 * Small "cases" / "case rate" box under a line's qty or rate. Keeps the typed text while it
 * has focus (so "5." is not snapped back), and shows the figure worked back from the line.
 */
function PackFigureInput({
  label,
  title,
  value,
  onCommit,
}: {
  label: string;
  title: string;
  value: number;
  onCommit: (n: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value > 0 ? String(value) : "");
  return (
    <label className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-slate-500" title={title}>
      <input
        aria-label={title}
        inputMode="decimal"
        value={shown}
        onFocus={(e) => {
          setDraft(e.target.value);
          e.target.select();
        }}
        onBlur={() => setDraft(null)}
        onChange={(e) => {
          const text = e.target.value.replace(/[^0-9.]/g, "");
          setDraft(text);
          const n = Number(text);
          if (text !== "" && Number.isFinite(n)) onCommit(n);
        }}
        className="h-6 w-full min-w-0 rounded border border-slate-200 bg-white px-1 text-right text-[12px] font-semibold text-slate-700"
      />
      <span className="shrink-0 uppercase">{label}</span>
    </label>
  );
}

/**
 * HSN column: narrow (a wholesale shop's item name must keep its width on a 1366px screen), so
 * the cell padding is small and the default label "HSN Code" is headed "HSN". A shop's own
 * label (e.g. "HSN/SAC") is shown as it is.
 */
const HSN_CELL_PADDING = { paddingLeft: 4, paddingRight: 4 } as const;

/** Per-piece margin: sale rate − (pur rate − line DISC %); % is on the sale rate. Red when below zero. */
function PurchaseMarginCells({ item }: { item: { pur_price: number; sale_price: number; discount_percent?: number } }) {
  const { amount, percent } = purchaseLineMargin(item);
  const tone = amount < 0 ? "text-red-600" : "text-blue-700";
  return (
    <>
      <TableCell className={`pur-col-num w-[5.5rem] text-right text-[14px] font-semibold tabular-nums ${tone}`}>
        ₹{amount.toFixed(2)}
      </TableCell>
      <TableCell className={`pur-col-num w-[5rem] text-right text-[14px] font-semibold tabular-nums ${tone}`}>
        {percent.toFixed(2)}%
      </TableCell>
    </>
  );
}

function PurchaseLineRowInner<T extends PurchaseLineRowItem>({
  item,
  index,
  qtyInputRef,
  selected,
  barcodeWarning,
  updated,
  isMobileERPMode,
  imeiEditable,
  selectQtyOnFocus,
  showSize,
  showBarcode = true,
  showMrp,
  showHsn,
  showGst,
  showDiscPercent,
  showMargin,
  packUnit,
  onToggleSelect,
  onUpdate,
  onRemove,
  onOpenEdit,
  onImeiCorrection,
  showBatchExpiry,
  onUpdateText,
  showPackPcs = false,
  colOrder = PURCHASE_MOVABLE_COLS,
  hideCategoryStyleBrand = false,
  onBarcodeEdit,
}: PurchaseLineRowProps<T>) {
  const subTotal = computePurchaseLineSubTotal(item);
  const description = formatProductDescription(
    hideCategoryStyleBrand ? { ...item, category: null, brand: null, style: null } : item,
  );
  const warningInBill = !!barcodeWarning && barcodeWarning.includes("Duplicate barcode in this bill");

  const cells: Record<PurchaseMovableCol, ReactNode> = {
    size: showSize ? (
        <TableCell className="pur-col-size w-[4.5rem] text-center text-[15px] font-bold">
          {(isMobileERPMode ? formatMobileErpSizeCell(item.size) : item.size) || "—"}
        </TableCell>
    ) : null,
    barcode: showBarcode ? (
      <TableCell className="pur-col-barcode w-[9rem]">
        {isMobileERPMode && imeiEditable ? (
          <Input
            key={`imei-${item.temp_id}-${item.barcode}`}
            defaultValue={item.barcode || ""}
            onBlur={(e) => onImeiCorrection(item, e.target.value)}
            className="font-mono text-[13px] h-9 tracking-wider"
            placeholder="IMEI..."
            title="Edit IMEI — tab out to save"
          />
        ) : onBarcodeEdit && !isMobileERPMode ? (
          <EditableBarcode barcode={item.barcode || ""} onSave={(code) => onBarcodeEdit(item, code)} />
        ) : (
          <Badge variant="outline" className={cn("text-[14px] font-mono px-2 py-1", isMobileERPMode && "tracking-wider")}>
            {item.barcode || "—"}
          </Badge>
        )}
        {barcodeWarning && (
          <div
            className={cn(
              "flex items-start gap-1.5 mt-1 text-xs rounded px-2 py-1.5",
              warningInBill
                ? "text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800"
                : "text-destructive bg-destructive/10 border border-destructive/30",
            )}
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span>{barcodeWarning}</span>
          </div>
        )}
      </TableCell>
    ) : null,
    qty: (
      <TableCell className="pur-col-num w-[5.5rem]">
        <div className="flex items-center gap-0.5">
          <QtyInput
            ref={qtyInputRef}
            uom={item.uom}
            value={item.qty || minQtyForUom(item.uom)}
            onFocus={(e) => {
              if (selectQtyOnFocus) e.target.select();
            }}
            onChange={(val) => onUpdate(item.temp_id, "qty", val)}
            className="w-full text-right px-2 bg-amber-50 border-amber-200 text-center text-[16px] font-bold h-10"
          />
          {item.uom && item.uom !== "NOS" && item.uom !== "PCS" && (
            <span className="text-[10px] text-muted-foreground whitespace-nowrap">{getUOMLabel(item.uom)}</span>
          )}
        </div>
        {packUnit ? (
          <PackFigureInput
            label={packUnit.uom}
            title={`${packUnit.uom}s (1 ${packUnit.uom} = ${packUnit.factor} ${getUOMLabel(item.uom)})`}
            value={packsFromPieces(item.qty, packUnit)}
            onCommit={(packs) => onUpdate(item.temp_id, "qty", piecesFromPacks(packs, packUnit))}
          />
        ) : null}
      </TableCell>
    ),
    pur_rate: (
      <TableCell className="pur-col-num pur-col-rate w-[6.5rem]">
        <CalculatorInput
          value={item.pur_price}
          onChange={(val) => onUpdate(item.temp_id, "pur_price", val)}
          className="w-full text-right text-[16px] bg-green-50 border-green-200 text-green-800 font-bold h-10"
        />
        {packUnit ? (
          <PackFigureInput
            label={`₹/${packUnit.uom}`}
            title={`Rate per ${packUnit.uom}`}
            value={packRateFromPieceRate(item.pur_price, packUnit)}
            onCommit={(rate) => onUpdate(item.temp_id, "pur_price", pieceRateFromPackRate(rate, packUnit))}
          />
        ) : null}
      </TableCell>
    ),
    sale_rate: (
      <TableCell className="pur-col-num pur-col-rate w-[6.5rem]">
        <CalculatorInput
          value={item.sale_price}
          onChange={(val) => onUpdate(item.temp_id, "sale_price", val)}
          className="w-full text-right text-[16px] bg-blue-50 border-blue-200 text-blue-800 font-bold h-10"
        />
      </TableCell>
    ),
    mrp: showMrp ? (
        <TableCell className="pur-col-num pur-col-rate w-[6.5rem]">
          <CalculatorInput
            value={item.mrp || 0}
            onChange={(val) => onUpdate(item.temp_id, "mrp", val)}
            className="w-full text-right text-[15px] font-semibold"
          />
        </TableCell>
    ) : null,
    hsn: showHsn ? (
        <TableCell
          className="pur-col-hsn w-[4.75rem] cursor-pointer text-center font-mono text-[13px] font-semibold tabular-nums"
          style={HSN_CELL_PADDING}
          title={item.hsn_code ? `HSN ${item.hsn_code} (double-click to change)` : "No HSN (double-click to add)"}
          onDoubleClick={() => onOpenEdit(index, "hsn_code")}
        >
          {item.hsn_code?.trim() || <span className="text-muted-foreground">—</span>}
        </TableCell>
    ) : null,
    gst: showGst ? (
        <TableCell className="pur-col-num w-[5.5rem]">
          <Select value={String(item.gst_per)} onValueChange={(value) => onUpdate(item.temp_id, "gst_per", Number(value))}>
            <SelectTrigger className="w-full h-10 text-[15px] font-semibold">
              <SelectValue placeholder="GST" />
            </SelectTrigger>
            <SelectContent className="bg-background z-50">
              <SelectItem value="0">0%</SelectItem>
              <SelectItem value="3">3%</SelectItem>
              <SelectItem value="5">5%</SelectItem>
              <SelectItem value="12">12%</SelectItem>
              <SelectItem value="18">18%</SelectItem>
              <SelectItem value="28">28%</SelectItem>
              <SelectItem value="40">40%</SelectItem>
            </SelectContent>
          </Select>
        </TableCell>
    ) : null,
    sub_total: (
      <TableCell className="pur-col-num pur-col-amt w-[6rem] text-right text-[15px] font-semibold tabular-nums">
        ₹{subTotal.toFixed(2)}
      </TableCell>
    ),
    disc_percent: showDiscPercent ? (
        <TableCell className="pur-col-num w-[5.5rem]">
          <Input
            type="number"
            min="0"
            max="100"
            step="0.01"
            value={item.discount_percent}
            onChange={(e) => onUpdate(item.temp_id, "discount_percent", parseFloat(e.target.value) || 0)}
            onWheel={(e) => (e.target as HTMLInputElement).blur()}
            className="w-full text-right text-[14px] font-semibold"
          />
        </TableCell>
    ) : null,
    total: (
      <TableCell className="pur-col-num pur-col-amt w-[6rem] text-right text-[15px] font-bold tabular-nums text-green-700 bg-green-50/40 font-mono">
        ₹{item.line_total.toFixed(2)}
      </TableCell>
    ),
    margin: showMargin ? <PurchaseMarginCells item={item} /> : null,
  };

  return (
    <TableRow
      className={`purchase-bill-line-row hover:bg-green-50/40 transition-colors ${index % 2 === 0 ? "bg-white" : "bg-slate-50/60"}`}
    >
      <TableCell className="w-[40px]">
        <Checkbox
          checked={selected}
          onCheckedChange={() => onToggleSelect(item.temp_id)}
          aria-label={`Select ${item.product_name} for printing`}
        />
      </TableCell>
      <TableCell className="w-[60px] text-center font-medium">{index + 1}</TableCell>
      <TableCell
        className="col-product w-[20rem] max-w-[20rem] font-medium cursor-pointer"
        title={description}
        onDoubleClick={() => onOpenEdit(index, "product_name")}
      >
        <div className="entry-line-product-desc text-[15px] leading-snug font-semibold">{description}</div>
        {showBatchExpiry && onUpdateText ? (
          <BatchExpiryToggle
            tempId={item.temp_id}
            productName={item.product_name}
            batchNo={item.batch_no ?? ""}
            expiryDate={item.expiry_date ?? ""}
            onUpdateText={onUpdateText}
          />
        ) : null}
        {showPackPcs && onUpdateText ? (
          <PackPcsBox tempId={item.temp_id} productName={item.product_name} qty={Number(item.qty) || 0} packPcs={item.pack_pcs ?? ""} onUpdateText={onUpdateText} />
        ) : null}
      </TableCell>
      {colOrder.map((k) => (cells[k] ? <Fragment key={k}>{cells[k]}</Fragment> : null))}
      <TableCell className="w-[40px]">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => onRemove(item.temp_id)} title="Remove line">
          <X className="h-4 w-4 text-destructive" />
        </Button>
      </TableCell>
      <TableCell className="w-[40px]">
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 hover:bg-primary/10 group"
            onClick={() => onOpenEdit(index)}
            title="Edit Product Details"
          >
            <Pencil className="h-4 w-4 text-muted-foreground group-hover:text-primary transition-colors" />
          </Button>
          {updated && (
            <Badge variant="outline" className="text-[10px] px-1 py-0 text-green-600 border-green-300 bg-green-50 animate-in fade-in">
              ✓
            </Badge>
          )}
        </div>
      </TableCell>
    </TableRow>
  );
}

/**
 * One Purchase Entry desktop line: print tick, SR no, item, size, barcode/IMEI, QTY, rates, MRP,
 * HSN, GST, sub total, disc %, total, remove and edit. Moved out of PurchaseEntry.tsx (Plan Phase 4,
 * S4). Memoised: typing in one line no longer redraws every other line of a large bill.
 */
export const PurchaseLineRow = memo(PurchaseLineRowInner) as typeof PurchaseLineRowInner;

/** Header row of the Purchase Entry lines table; the tick selects every line for printing. */
export const PurchaseLinesTableHeader = memo(function PurchaseLinesTableHeader({
  allSelected,
  onToggleAll,
  isMobileERPMode,
  showSize,
  showBarcode = true,
  showMrp,
  showHsn,
  showGst,
  showDiscPercent,
  showMargin,
  hsnLabel = "HSN",
  colOrder = PURCHASE_MOVABLE_COLS,
  dragProps,
}: PurchaseLineColumns & {
  /** Settings → Purchase "Drag to reorder bill columns": drag handlers per heading; unset = no dragging. */
  dragProps?: (key: PurchaseMovableCol) => BillColumnDragProps;
  allSelected: boolean;
  onToggleAll: () => void;
  isMobileERPMode: boolean;
  /** Settings → product fields label of HSN (e.g. "HSN/SAC"). */
  hsnLabel?: string;
}) {
  return (
    <TableHeader className="sticky top-0 z-10 erp-invoice-table-header">
      <TableRow>
        <TableHead className="w-[40px]">
          <input
            type="checkbox"
            checked={allSelected}
            onChange={onToggleAll}
            className="rounded cursor-pointer"
            aria-label="Select all lines for printing"
            title="Select all lines for printing"
          />
        </TableHead>
        <TableHead className="w-[60px]">SR.NO</TableHead>
        <TableHead className="col-product w-[20rem] max-w-[20rem]">ITEM NAME</TableHead>
        {(() => {
          const heads: Record<PurchaseMovableCol, ReactNode> = {
            size: showSize ? <TableHead className="pur-col-size w-[4.5rem] text-center">SIZE</TableHead> : null,
            barcode: showBarcode ? <TableHead className="pur-col-barcode w-[9rem]">{isMobileERPMode ? "IMEI / BARCODE" : "BARCODE"}</TableHead> : null,
            qty: <TableHead className="pur-col-num w-[5.5rem] text-right pur-qty-col">QTY</TableHead>,
            pur_rate: <TableHead className="pur-col-num pur-col-rate w-[6.5rem] text-right pur-rate-col">PUR.RATE</TableHead>,
            sale_rate: <TableHead className="pur-col-num pur-col-rate w-[6.5rem] text-right sale-rate-col">SALE.RATE</TableHead>,
            mrp: showMrp ? <TableHead className="pur-col-num pur-col-rate w-[6.5rem] text-right">MRP</TableHead> : null,
            hsn: showHsn ? (
              <TableHead className="pur-col-hsn w-[4.75rem] text-center" style={HSN_CELL_PADDING} title={hsnLabel}>
                {hsnHeading(hsnLabel)}
              </TableHead>
            ) : null,
            gst: showGst ? <TableHead className="pur-col-num w-[5.5rem] text-right">GST %</TableHead> : null,
            sub_total: <TableHead className="pur-col-num pur-col-amt w-[6rem] text-right">SUB TOTAL</TableHead>,
            disc_percent: showDiscPercent ? <TableHead className="pur-col-num w-[5.5rem] text-right">DISC %</TableHead> : null,
            total: <TableHead className="pur-col-num pur-col-amt w-[6rem] text-right total-col">TOTAL</TableHead>,
            margin: null,
          };
          return colOrder.map((k) => {
            const drag = dragProps ? dragProps(k) : {};
            if (k === "margin") {
              if (!showMargin) return null;
              // MARGIN ₹ and MARGIN % move together; either heading drags the pair.
              return (
                <Fragment key={k}>
                  <TableHead {...drag} className={cn("pur-col-num w-[5.5rem] text-right", dragProps && BILL_COL_DRAG_CLASS)} title="Sale rate − (pur rate − disc %), per piece">MARGIN ₹</TableHead>
                  <TableHead {...drag} className={cn("pur-col-num w-[5rem] text-right", dragProps && BILL_COL_DRAG_CLASS)} title="Margin ₹ as % of sale rate">MARGIN %</TableHead>
                </Fragment>
              );
            }
            const el = heads[k] as ReactElement<{ className?: string; title?: string }> | null;
            if (!el) return null;
            return cloneElement(el, {
              key: k,
              ...drag,
              title: el.props.title ?? drag.title,
              className: cn(el.props.className, dragProps && BILL_COL_DRAG_CLASS),
            });
          });
        })()}
        <TableHead className="w-[40px]"></TableHead>
        <TableHead className="w-[40px]">Action</TableHead>
      </TableRow>
    </TableHeader>
  );
});

/**
 * Last row of the lines table: the next SR NO, the inline product search box (its dropdown is
 * passed in as `menu`, a portal) and "+ Add New Product". Arrow keys move through the results,
 * Enter picks the highlighted one.
 */
export function PurchaseInlineSearchRow({
  nextSrNo,
  inputRef,
  query,
  onQueryChange,
  resultCount,
  selectedIndex,
  onSelectedIndexChange,
  onPickSelected,
  onShowMenu,
  onAddNew,
  menu,
  ...cols
}: PurchaseLineColumns & {
  nextSrNo: number;
  inputRef: RefObject<HTMLInputElement>;
  query: string;
  onQueryChange: (value: string) => void;
  resultCount: number;
  selectedIndex: number;
  onSelectedIndexChange: (index: number) => void;
  /** Enter with results: add the highlighted product. */
  onPickSelected: () => void;
  /** Show or hide the dropdown. */
  onShowMenu: (show: boolean) => void;
  onAddNew: () => void;
  menu: ReactNode;
}) {
  const spans = purchaseInlineSearchRowSpans(cols);
  return (
    <TableRow className="bg-accent/30 relative" style={{ zIndex: 50 }}>
      <TableCell className="w-[40px]"></TableCell>
      <TableCell className="w-[60px] text-center font-medium text-muted-foreground">{nextSrNo}</TableCell>
      <TableCell colSpan={spans.search} className="relative overflow-visible" style={{ overflow: "visible" }}>
        <div className="relative" style={{ overflow: "visible" }}>
          <Input
            ref={inputRef}
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onFocus={() => {
              if (query.length >= 1) onShowMenu(true);
            }}
            onBlur={() => {
              // Delay hiding so a click/touch on a dropdown item still lands.
              setTimeout(() => onShowMenu(false), 400);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (resultCount > 0) onSelectedIndexChange(nextInlineSearchIndex(e.key, selectedIndex, resultCount));
              } else if (e.key === "Enter") {
                e.preventDefault();
                if (resultCount > 0) onPickSelected();
              }
            }}
            placeholder="Search product name, brand, style..."
            className="w-full pr-8"
          />
          <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
          {menu}
        </div>
      </TableCell>
      <TableCell colSpan={spans.rest} className="text-muted-foreground text-sm">
        <span className="hidden md:inline">Type to search or </span>
        <button type="button" onClick={onAddNew} className="text-primary hover:underline font-medium">
          + Add New Product
        </button>
      </TableCell>
    </TableRow>
  );
}

/** Total row under the lines: the bill's total QTY under the QTY column (wherever it was dragged). */
export function PurchaseLinesTotalRow({ totalQty, colOrder = PURCHASE_MOVABLE_COLS, ...cols }: PurchaseLineColumns & { totalQty: number }) {
  const shown = purchaseMovableColShown(cols);
  return (
    <TableRow className="bg-muted/50 font-semibold">
      {/* Over tick, SR NO and ITEM NAME. */}
      <TableCell colSpan={3} className="text-right font-semibold">
        Total:
      </TableCell>
      {colOrder
        .filter((k) => shown[k])
        .map((k) =>
          k === "qty" ? (
            <TableCell key={k} className="text-right font-semibold tabular-nums">
              {totalQty}
            </TableCell>
          ) : (
            <TableCell key={k} colSpan={k === "margin" ? 2 : undefined}></TableCell>
          ),
        )}
      <TableCell colSpan={2}></TableCell>
    </TableRow>
  );
}
