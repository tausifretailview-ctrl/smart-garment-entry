/** @vitest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PosAmountReceivedDialog } from "./PosAmountReceivedDialog";
import {
  checkPosAmountReceived,
  isPosAskAmountReceived,
  parsePosAmountReceived,
  posQuickCashAmounts,
} from "./posAmountReceived";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("POS amount received: rules", () => {
  it("is off unless the setting is on", () => {
    expect(isPosAskAmountReceived(undefined)).toBe(false);
    expect(isPosAskAmountReceived({})).toBe(false);
    expect(isPosAskAmountReceived({ pos_ask_amount_received: true })).toBe(true);
  });

  it("cash: bill 4300, given 4500 → return 200; blank means exact", () => {
    expect(checkPosAmountReceived("cash", 4300, 4500)).toEqual({ ok: true, returnAmount: 200 });
    expect(parsePosAmountReceived("", 4300)).toBe(4300);
    expect(checkPosAmountReceived("cash", 4300, parsePosAmountReceived("", 4300))).toEqual({ ok: true, returnAmount: 0 });
    expect(checkPosAmountReceived("cash", 4300, 4000)).toEqual({ ok: false, reason: "short", short: 300 });
  });

  it("UPI / Card must match the bill", () => {
    expect(checkPosAmountReceived("upi", 4300, 4300)).toEqual({ ok: true, returnAmount: 0 });
    expect(checkPosAmountReceived("card", 4300, 4500)).toEqual({ ok: false, reason: "over_non_cash", extra: 200 });
    expect(checkPosAmountReceived("upi", 4300, 4000)).toEqual({ ok: false, reason: "short", short: 300 });
  });

  it("quick cash amounts sit above the bill", () => {
    expect(posQuickCashAmounts(4300)).toEqual([4400, 4500, 6000]);
    expect(posQuickCashAmounts(500)).toEqual([600, 1000, 2000]);
  });
});

describe("PosAmountReceivedDialog", () => {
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
    document.body.innerHTML = "";
  });

  const render = (method: "cash" | "upi" | "card", onConfirm = vi.fn()) => {
    act(() => {
      root.render(<PosAmountReceivedDialog method={method} due={4300} onCancel={vi.fn()} onConfirm={onConfirm} />);
    });
    return onConfirm;
  };
  const type = (value: string) => {
    const input = document.body.querySelector("#pos-amount-received") as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const submit = () => {
    const form = document.body.querySelector("form") as HTMLFormElement;
    act(() => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
  };

  it("shows the return amount and saves with it", () => {
    const onConfirm = render("cash");
    type("4500");
    expect(document.body.querySelector('[data-testid="pos-return-amount"]')?.textContent).toContain("200.00");
    submit();
    expect(onConfirm).toHaveBeenCalledWith(4500, 200);
  });

  it("does not save when cash is short", () => {
    const onConfirm = render("cash");
    type("4000");
    submit();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Short by");
  });

  it("UPI starts at the bill amount so Enter saves", () => {
    const onConfirm = render("upi");
    submit();
    expect(onConfirm).toHaveBeenCalledWith(4300, 0);
  });
});

describe("POS opens the window before F1 / F2 / F3 save", () => {
  const pos = readFileSync(join(process.cwd(), "src/pages/POSSales.tsx"), "utf8");
  const form = readFileSync(join(process.cwd(), "src/components/settings/PosSettingsForm.tsx"), "utf8");

  it("is a POS setting, off unless switched on", () => {
    expect(form).toContain('id="pos_ask_amount_received"');
    expect(form).toContain("checked={sale.pos_ask_amount_received === true}");
  });

  it("asks before the save lock, and OK re-runs the same payment", () => {
    const fn = pos.slice(pos.indexOf("const handlePaymentAndPrint = async ("), pos.indexOf("const handleMixPayment = () =>"));
    expect(fn.indexOf("setAmountReceivedPrompt({ method, due: posTenderDue, opts })")).toBeGreaterThan(0);
    expect(fn.indexOf("setAmountReceivedPrompt(")).toBeLessThan(fn.indexOf("paymentLockRef.current = true;"));
    expect(pos).toContain("amountReceivedConfirmed: true");
    expect(pos.match(/\{amountReceivedDialog\}/g)?.length).toBe(3);
  });
});
