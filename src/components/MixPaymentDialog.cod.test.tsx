/** @vitest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MixPaymentDialog } from "./MixPaymentDialog";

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
  document.body.innerHTML = "";
});

function render(codEnabled: boolean, onSave = vi.fn()) {
  act(() => {
    root.render(<MixPaymentDialog open onOpenChange={() => {}} billAmount={200} codEnabled={codEnabled} onSave={onSave} />);
  });
  return onSave;
}

function typeUpi(value: string) {
  const input = document.getElementById("mix-upi") as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const buttonByText = (text: string) =>
  Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;

describe("Mix Payment: balance as Cash on Delivery", () => {
  it("has no COD button when the shop's COD option is off", () => {
    render(false);
    typeUpi("100");
    expect(buttonByText("COD")).toBeUndefined();
  });

  it("saves the paid part and marks the balance as COD", () => {
    const onSave = render(true);
    typeUpi("100");
    act(() => buttonByText("COD")!.click());
    expect(document.body.textContent).toContain("Balance as COD");
    act(() => buttonByText("Save & Print")!.click());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toMatchObject({ upiAmount: 100, totalPaid: 100, creditAmount: 100, codBalance: true });
  });

  it("allows the whole bill as COD with nothing paid now", () => {
    const onSave = render(true);
    act(() => buttonByText("COD")!.click());
    act(() => buttonByText("Save & Print")!.click());
    expect(onSave.mock.calls[0][0]).toMatchObject({ totalPaid: 0, creditAmount: 200, codBalance: true });
  });

  it("without COD the balance stays plain credit", () => {
    const onSave = render(true);
    typeUpi("100");
    act(() => buttonByText("Save & Print")!.click());
    expect(onSave.mock.calls[0][0].codBalance).toBeUndefined();
  });
});
