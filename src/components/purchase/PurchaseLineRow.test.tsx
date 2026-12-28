/** @vitest-environment jsdom */
import React, { act } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Table, TableBody } from "@/components/ui/table";
import {
  PurchaseInlineSearchRow,
  PurchaseLineRow,
  PurchaseLinesTableHeader,
  PurchaseLinesTotalRow,
  type PurchaseLineRowItem,
  type PurchaseLineRowProps,
} from "./PurchaseLineRow";
import { hsnHeading } from "@/utils/purchaseLinesTable";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const item: PurchaseLineRowItem = {
  temp_id: "t1",
  product_name: "SHIRT",
  style: "SLIM",
  color: "BLUE",
  brand: "-",
  size: "M",
  qty: 3,
  pur_price: 250,
  sale_price: 499,
  mrp: 599,
  gst_per: 5,
  barcode: "100001",
  discount_percent: 10,
  line_total: 675,
};

function props(over: Partial<PurchaseLineRowProps<PurchaseLineRowItem>> = {}): PurchaseLineRowProps<PurchaseLineRowItem> {
  return {
    item,
    index: 0,
    selected: false,
    updated: false,
    isMobileERPMode: false,
    imeiEditable: false,
    selectQtyOnFocus: false,
    showSize: true,
    showMrp: true,
    showGst: true,
    showDiscPercent: true,
    onToggleSelect: vi.fn(),
    onUpdate: vi.fn(),
    onRemove: vi.fn(),
    onOpenEdit: vi.fn(),
    onImeiCorrection: vi.fn(),
    ...over,
  };
}

const render = (p: PurchaseLineRowProps<PurchaseLineRowItem>) =>
  act(() =>
    root.render(
      <Table>
        <TableBody>
          <PurchaseLineRow {...p} />
        </TableBody>
      </Table>,
    ),
  );
const cells = () => [...host.querySelectorAll("td")];
const q = <T extends Element>(sel: string) => host.querySelector(sel) as T;

describe("PurchaseLineRow", () => {
  it("shows SR no, description, size, barcode, sub total and total", () => {
    render(props({ index: 4 }));
    const text = cells().map((c) => c.textContent?.trim());
    expect(text[1]).toBe("5");
    expect(text[2]).toBe("SHIRT-SLIM-BLUE");
    expect(text[3]).toBe("M");
    expect(text[4]).toBe("100001");
    expect(text).toContain("₹750.00"); // 3 × 250
    expect(text).toContain("₹675.00");
    expect(cells().length).toBe(15);
  });

  it("HSN column: shows the line's HSN before GST %, double-click opens the Edit panel on HSN", () => {
    const p = props({ index: 1, showHsn: true, item: { ...item, hsn_code: "6205" } });
    render(p);
    expect(cells().length).toBe(16);
    const hsn = q<HTMLTableCellElement>("td.pur-col-hsn");
    expect(hsn.textContent).toBe("6205");
    // Right after MRP, before the GST % box.
    expect(cells().indexOf(hsn)).toBe(9);
    act(() => hsn.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(p.onOpenEdit).toHaveBeenCalledWith(1, "hsn_code");
    render(props({ showHsn: true, item: { ...item, hsn_code: "" } }));
    expect(q<HTMLTableCellElement>("td.pur-col-hsn").textContent).toBe("—");
  });

  it("hidden columns drop their cells", () => {
    render(props({ showSize: false, showMrp: false, showGst: false, showDiscPercent: false }));
    expect(cells().length).toBe(11);
  });

  it("print tick, remove, edit and double-click on the item", () => {
    const p = props({ index: 2 });
    render(p);
    act(() => q<HTMLButtonElement>('button[role="checkbox"]').click());
    expect(p.onToggleSelect).toHaveBeenCalledWith("t1");
    act(() => q<HTMLButtonElement>('button[title="Remove line"]').click());
    expect(p.onRemove).toHaveBeenCalledWith("t1");
    act(() => q<HTMLButtonElement>('button[title="Edit Product Details"]').click());
    expect(p.onOpenEdit).toHaveBeenCalledWith(2);
    act(() => cells()[2].dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(p.onOpenEdit).toHaveBeenCalledWith(2, "product_name");
  });

  it("typing disc % reports a number", () => {
    const p = props();
    render(p);
    const input = q<HTMLInputElement>('input[type="number"][max="100"]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input, "12.5");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(p.onUpdate).toHaveBeenCalledWith("t1", "discount_percent", 12.5);
  });

  it("barcode warning: amber inside the bill, red for another bill", () => {
    render(props({ barcodeWarning: "Duplicate barcode in this bill (line 3)" }));
    expect(host.textContent).toContain("Duplicate barcode in this bill (line 3)");
    expect(host.querySelector(".text-amber-700")).not.toBeNull();
    render(props({ barcodeWarning: "Barcode already used by JEANS" }));
    expect(host.querySelector(".text-destructive.bg-destructive\\/10")).not.toBeNull();
  });

  it("Mobile ERP with IMEI edit: an input that reports the IMEI on blur", () => {
    const p = props({ isMobileERPMode: true, imeiEditable: true });
    render(p);
    const input = q<HTMLInputElement>('input[placeholder="IMEI..."]');
    expect(input.value).toBe("100001");
    act(() => input.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    expect(p.onImeiCorrection).toHaveBeenCalledWith(item, "100001");
  });

  it("green tick after the edit panel saved the line", () => {
    render(props({ updated: true }));
    expect(host.textContent).toContain("✓");
  });
});

describe("PurchaseLineRow batch & expiry", () => {
  const box = (label: string) => host.querySelector(`[aria-label="${label}"]`) as HTMLInputElement | null;

  it("a small tick only; the batch and expiry boxes show once it is ticked", () => {
    const onUpdateText = vi.fn();
    render(props({ showBatchExpiry: true, onUpdateText }));
    const tick = box("Batch and expiry SHIRT")!;
    expect(tick.checked).toBe(false);
    expect(box("Batch no SHIRT")).toBeNull();
    act(() => tick.click());
    expect(box("Batch and expiry SHIRT")!.checked).toBe(true);
    expect(box("Batch no SHIRT")).not.toBeNull();
    expect(box("Expiry date SHIRT")).not.toBeNull();
    expect(onUpdateText).not.toHaveBeenCalled();
  });

  it("a line with a batch or expiry opens ticked; untick asks and clears them", () => {
    const onUpdateText = vi.fn();
    render(props({ showBatchExpiry: true, onUpdateText, item: { ...item, batch_no: "B9", expiry_date: "2026-12-03" } }));
    expect(box("Batch and expiry SHIRT")!.checked).toBe(true);
    expect(box("Batch no SHIRT")!.value).toBe("B9");

    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    act(() => box("Batch and expiry SHIRT")!.click());
    expect(onUpdateText).not.toHaveBeenCalled();
    act(() => box("Batch and expiry SHIRT")!.click());
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(onUpdateText.mock.calls).toEqual([
      ["t1", "batch_no", ""],
      ["t1", "expiry_date", ""],
    ]);
    confirm.mockRestore();
  });

  it("nothing at all when the setting is off", () => {
    render(props({ showBatchExpiry: false, onUpdateText: vi.fn() }));
    expect(box("Batch and expiry SHIRT")).toBeNull();
  });
});

describe("PurchaseLineRow Pcs/Pkt (packet barcodes)", () => {
  const box = () => host.querySelector('[aria-label="Pieces per packet SHIRT"]') as HTMLInputElement | null;

  it("shows the box and how many packets the qty makes", () => {
    render(props({ showPackPcs: true, onUpdateText: vi.fn(), item: { ...item, qty: 5, pack_pcs: "5" } }));
    expect(box()!.value).toBe("5");
    expect(host.querySelector('[data-testid="pack-labels-hint"]')!.textContent).toContain("1 packet");
  });

  it("saves the typed number on leaving the box", () => {
    const onUpdateText = vi.fn();
    render(props({ showPackPcs: true, onUpdateText }));
    const input = box()!;
    act(() => {
      input.value = "05";
      input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    expect(onUpdateText).toHaveBeenCalledWith("t1", "pack_pcs", "5");
  });

  it("no box when the setting is off", () => {
    render(props({ onUpdateText: vi.fn() }));
    expect(box()).toBeNull();
  });
});

describe("PurchaseLinesTableHeader", () => {
  it("select-all tick reflects the selection and toggles", () => {
    const onToggleAll = vi.fn();
    const cols = { showSize: true, showMrp: false, showGst: true, showDiscPercent: false };
    act(() =>
      root.render(
        <Table>
          <PurchaseLinesTableHeader allSelected={false} onToggleAll={onToggleAll} isMobileERPMode={false} {...cols} />
        </Table>,
      ),
    );
    const box = q<HTMLInputElement>('input[type="checkbox"]');
    expect(box.checked).toBe(false);
    act(() => box.click());
    expect(onToggleAll).toHaveBeenCalledTimes(1);
    expect([...host.querySelectorAll("th")].map((t) => t.textContent)).toEqual([
      "", "SR.NO", "ITEM NAME", "SIZE", "BARCODE", "QTY", "PUR.RATE", "SALE.RATE", "GST %", "SUB TOTAL", "TOTAL", "", "Action",
    ]);
    act(() =>
      root.render(
        <Table>
          <PurchaseLinesTableHeader allSelected onToggleAll={onToggleAll} isMobileERPMode {...cols} />
        </Table>,
      ),
    );
    expect(q<HTMLInputElement>('input[type="checkbox"]').checked).toBe(true);
    expect(host.textContent).toContain("IMEI / BARCODE");
  });

  it("HSN heading (with the shop's own label) sits before GST %", () => {
    const cols = { showSize: true, showMrp: true, showHsn: true, showGst: true, showDiscPercent: false };
    act(() =>
      root.render(
        <Table>
          <PurchaseLinesTableHeader allSelected={false} onToggleAll={vi.fn()} isMobileERPMode={false} hsnLabel="Hsn/Sac" {...cols} />
        </Table>,
      ),
    );
    expect([...host.querySelectorAll("th")].map((t) => t.textContent)).toEqual([
      "", "SR.NO", "ITEM NAME", "SIZE", "BARCODE", "QTY", "PUR.RATE", "SALE.RATE", "MRP", "HSN/SAC", "GST %", "SUB TOTAL", "TOTAL", "", "Action",
    ]);
  });

  it("the default label \"HSN Code\" is headed HSN (narrow column)", () => {
    expect(hsnHeading("HSN Code")).toBe("HSN");
    expect(hsnHeading(" hsn code ")).toBe("HSN");
    expect(hsnHeading("")).toBe("HSN");
    expect(hsnHeading("Hsn/Sac")).toBe("HSN/SAC");
  });
});

describe("PurchaseInlineSearchRow / PurchaseLinesTotalRow", () => {
  const cols = { showSize: false, showMrp: true, showGst: true, showDiscPercent: false };
  function searchRow(over: Record<string, unknown> = {}) {
    const p = {
      nextSrNo: 3,
      inputRef: React.createRef<HTMLInputElement>(),
      query: "",
      onQueryChange: vi.fn(),
      resultCount: 3,
      selectedIndex: 2,
      onSelectedIndexChange: vi.fn(),
      onPickSelected: vi.fn(),
      onShowMenu: vi.fn(),
      onAddNew: vi.fn(),
      menu: <div data-testid="menu" />,
      ...cols,
      ...over,
    };
    act(() =>
      root.render(
        <Table>
          <TableBody>
            <PurchaseInlineSearchRow {...p} />
            <PurchaseLinesTotalRow totalQty={7} {...cols} />
          </TableBody>
        </Table>,
      ),
    );
    return p;
  }
  const key = (el: Element, k: string) => act(() => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })));

  it("both rows span every column; QTY total sits in the QTY column (5th without SIZE)", () => {
    searchRow();
    const [search, total] = [...host.querySelectorAll("tr")];
    const width = (tr: Element) => [...tr.querySelectorAll("td")].reduce((n, td) => n + ((td as HTMLTableCellElement).colSpan || 1), 0);
    expect(width(search)).toBe(13);
    expect(width(total)).toBe(13);
    const tds = [...total.querySelectorAll("td")] as HTMLTableCellElement[];
    expect(tds[0].colSpan + 1 + 1).toBe(5);
    expect(tds[2].textContent).toBe("7");
    expect(search.textContent).toContain("3");
    expect(host.querySelector('[data-testid="menu"]')).not.toBeNull();
  });

  it("dragged column order: the QTY total follows QTY; width stays the same", () => {
    act(() =>
      root.render(
        <Table>
          <TableBody>
            <PurchaseLinesTotalRow
              totalQty={9}
              {...cols}
              showMargin
              colOrder={["size", "barcode", "pur_rate", "sale_rate", "mrp", "qty", "hsn", "gst", "sub_total", "disc_percent", "total", "margin"]}
            />
          </TableBody>
        </Table>,
      ),
    );
    const tds = [...host.querySelectorAll("td")] as HTMLTableCellElement[];
    expect(tds.reduce((n, td) => n + (td.colSpan || 1), 0)).toBe(15);
    // Total: (3) · barcode · pur · sale · mrp · QTY
    expect(tds[5].textContent).toBe("9");
  });

  it("arrows wrap through results, Enter picks, Add New Product works", () => {
    const p = searchRow();
    const input = host.querySelector("input")!;
    key(input, "ArrowDown");
    expect(p.onSelectedIndexChange).toHaveBeenLastCalledWith(0);
    key(input, "ArrowUp");
    expect(p.onSelectedIndexChange).toHaveBeenLastCalledWith(1);
    key(input, "Enter");
    expect(p.onPickSelected).toHaveBeenCalledTimes(1);
    act(() => (host.querySelector("button") as HTMLButtonElement).click());
    expect(p.onAddNew).toHaveBeenCalledTimes(1);
  });

  it("no results: arrows and Enter do nothing; typing reports the text", () => {
    const p = searchRow({ resultCount: 0 });
    const input = host.querySelector("input")!;
    key(input, "ArrowDown");
    key(input, "Enter");
    expect(p.onSelectedIndexChange).not.toHaveBeenCalled();
    expect(p.onPickSelected).not.toHaveBeenCalled();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input, "shi");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(p.onQueryChange).toHaveBeenCalled();
  });
});

describe("PurchaseEntry lines table", () => {
  const src = readFileSync(resolve(__dirname, "../../pages/PurchaseEntry.tsx"), "utf8");
  it("rows get stable handlers so memo skips unchanged lines", () => {
    expect(src).toContain("onToggleSelect={toggleItemSelection}");
    expect(src).toContain("onUpdate={updateLineItemStable}");
    expect(src).toContain("onRemove={removeLineItemStable}");
    expect(src).toContain("onOpenEdit={openEditPanel}");
    expect(src).toContain("onImeiCorrection={handleImeiCorrectionStable}");
    expect(src).toMatch(/const toggleItemSelection = useCallback\(/);
  });
  it("select-all tick reads the real selection (old code read a DOM id that never existed)", () => {
    expect(src).not.toContain("document.getElementById(`check-${i}`)");
    expect(src).toContain("onToggleAll={toggleSelectAllStable}");
  });
  it("bottom rows come from the shared components (no fixed colSpan={4} total row)", () => {
    expect(src).toContain("<PurchaseInlineSearchRow");
    expect(src).toContain("<PurchaseLinesTotalRow");
    expect(src).not.toContain('<TableCell colSpan={4} className="text-right font-semibold">Total:</TableCell>');
  });
});
