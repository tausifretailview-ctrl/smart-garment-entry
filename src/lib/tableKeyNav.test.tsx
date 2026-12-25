/** @vitest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  activateKeyNavCell,
  clearKeyNav,
  getActiveKeyNavCell,
  installTableKeyNav,
  keyNavCellText,
  keyNavTable,
} from "./tableKeyNav";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
let uninstall: () => void;
const copied: string[] = [];

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  uninstall = installTableKeyNav({ onCopied: (t) => copied.push(t) });
  copied.length = 0;
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  uninstall();
  clearKeyNav();
});

function press(key: string, init: KeyboardEventInit = {}) {
  const target = (document.activeElement as HTMLElement) ?? document.body;
  const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(ev);
  });
  return ev;
}

const activeText = () => {
  const c = getActiveKeyNavCell();
  return c ? keyNavCellText(c) : null;
};

function Bills({ onOpen, onSelect, keyNav }: { onOpen?: (n: string) => void; onSelect?: (n: string) => void; keyNav?: "cells" | "off" }) {
  const rows = [
    ["INV/1", "RAJ", "100"],
    ["INV/2", "AMIT", "250"],
    ["INV/3", "SHREE", "75"],
  ];
  return (
    <table data-keynav={keyNav ?? "cells"}>
      <thead>
        <tr><th>Bill</th><th>Customer</th><th>Amount</th></tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r[0]} onDoubleClick={onOpen ? () => onOpen(r[0]) : undefined} onClick={onSelect ? () => onSelect(r[0]) : undefined}>
            {r.map((v) => <td key={v}>{v}</td>)}
          </tr>
        ))}
        <tr><td colSpan={3}>Total 425</td></tr>
      </tbody>
    </table>
  );
}

const cell = (text: string) => Array.from(host.querySelectorAll("td")).find((td) => td.textContent === text) as HTMLTableCellElement;

describe("table arrow keys", () => {
  it("moves the highlighted cell with the arrows, Home / End and Ctrl+Home / Ctrl+End", () => {
    act(() => root.render(<Bills />));
    activateKeyNavCell(cell("RAJ"));
    press("ArrowDown");
    expect(activeText()).toBe("AMIT");
    press("ArrowRight");
    expect(activeText()).toBe("250");
    press("ArrowRight"); // last column: stays
    expect(activeText()).toBe("250");
    press("ArrowUp");
    expect(activeText()).toBe("100");
    press("Home");
    expect(activeText()).toBe("INV/1");
    press("End");
    expect(activeText()).toBe("100");
    press("End", { ctrlKey: true });
    expect(activeText()).toBe("Total 425"); // a wide row: its one cell
    press("Home", { ctrlKey: true });
    expect(activeText()).toBe("INV/1");
    expect(getActiveKeyNavCell()?.hasAttribute("data-keynav-active")).toBe(true);
    expect(document.activeElement).toBe(getActiveKeyNavCell());
  });

  it("↓ with nothing highlighted starts at the first row; Esc clears", () => {
    act(() => root.render(<Bills />));
    const ev = press("ArrowDown");
    expect(ev.defaultPrevented).toBe(true);
    expect(activeText()).toBe("INV/1");
    press("Escape");
    expect(getActiveKeyNavCell()).toBeNull();
    expect(host.querySelector("[data-keynav-active]")).toBeNull();
  });

  it("Enter opens the row by its double-click, else by its click", () => {
    const opened: string[] = [];
    act(() => root.render(<Bills onOpen={(n) => opened.push(`open ${n}`)} onSelect={(n) => opened.push(`select ${n}`)} />));
    activateKeyNavCell(cell("AMIT"));
    press("Enter");
    expect(opened).toEqual(["open INV/2"]);

    act(() => root.render(<Bills onSelect={(n) => opened.push(`select ${n}`)} />));
    activateKeyNavCell(cell("SHREE"));
    press("Enter");
    expect(opened).toEqual(["open INV/2", "select INV/3"]);
  });

  it("Ctrl+C copies the highlighted cell", async () => {
    const writeText = vi.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });
    act(() => root.render(<Bills />));
    activateKeyNavCell(cell("250"));
    const ev = press("c", { ctrlKey: true });
    expect(ev.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(copied).toEqual(["250"]));
    expect(writeText).toHaveBeenCalledWith("250");
  });

  it("leaves entry grids, tables turned off and typing alone", () => {
    act(() =>
      root.render(
        <>
          <Bills keyNav="off" />
          <table data-keynav="cells" id="grid">
            <tbody>
              <tr><td>PUL206</td><td><input aria-label="qty" defaultValue="1" /></td></tr>
            </tbody>
          </table>
          <input aria-label="search" />
        </>,
      ),
    );
    expect(keyNavTable(cell("RAJ"))).toBeNull();
    expect(keyNavTable(cell("PUL206"))).toBeNull();
    activateKeyNavCell(cell("RAJ"));
    expect(getActiveKeyNavCell()).toBeNull();

    const search = host.querySelector<HTMLInputElement>('input[aria-label="search"]')!;
    search.focus();
    const ev = press("ArrowDown");
    expect(ev.defaultPrevented).toBe(false);
    expect(getActiveKeyNavCell()).toBeNull();
  });

  it("a menu or list that is open keeps its own arrow keys", () => {
    act(() =>
      root.render(
        <>
          <Bills />
          <div role="listbox" data-state="open" />
        </>,
      ),
    );
    activateKeyNavCell(cell("RAJ"));
    const ev = press("ArrowDown");
    expect(ev.defaultPrevented).toBe(false);
    expect(activeText()).toBe("RAJ");
  });

  it("the shared Table turns the keys on; a page can turn them off", async () => {
    const { Table, TableBody, TableRow, TableCell } = await import("@/components/ui/table");
    act(() =>
      root.render(
        <>
          <Table><TableBody><TableRow><TableCell>ON</TableCell></TableRow></TableBody></Table>
          <Table data-keynav="off"><TableBody><TableRow><TableCell>OFF</TableCell></TableRow></TableBody></Table>
        </>,
      ),
    );
    expect(keyNavTable(cell("ON"))).not.toBeNull();
    expect(keyNavTable(cell("OFF"))).toBeNull();
  });

  it("a click on an icon button in a cell does not draw the highlight box", () => {
    act(() =>
      root.render(
        <table data-keynav="cells">
          <tbody>
            <tr><td>A1</td><td><button type="button">Print</button></td></tr>
          </tbody>
        </table>,
      ),
    );
    const down = (el: Element) =>
      act(() => {
        el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      });
    down(cell("A1"));
    expect(cell("A1").hasAttribute("data-keynav-active")).toBe(true);
    down(host.querySelector("button")!);
    expect(host.querySelector("[data-keynav-active]")).toBeNull();
  });
});
