// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { isPosFKeyBlocked } from "./keyboardShortcuts";

const html = (markup: string) => {
  document.body.innerHTML = markup;
};

describe("isPosFKeyBlocked (POS F1–F11)", () => {
  afterEach(() => html(""));

  it("an open dialog, alert or pop-up blocks the F-keys", () => {
    html('<div role="dialog" data-state="open"></div>');
    expect(isPosFKeyBlocked()).toBe(true);
    html('<div role="alertdialog" data-state="open"></div>');
    expect(isPosFKeyBlocked()).toBe(true);
    html('<div data-radix-popper-content-wrapper><div role="dialog" data-state="open">Customers</div></div>');
    expect(isPosFKeyBlocked()).toBe(true);
    // A tooltip or menu showing still counts.
    html('<div data-radix-popper-content-wrapper><div data-state="delayed-open">Hint</div></div>');
    expect(isPosFKeyBlocked()).toBe(true);
  });

  it("a customer list or message that is closing does not (F1 right after picking a customer)", () => {
    html('<div data-radix-popper-content-wrapper><div role="dialog" data-state="closed">Customers (1) RAVI KUMAR</div></div>');
    expect(isPosFKeyBlocked()).toBe(false);
    html('<div role="alertdialog" data-state="closed"></div>');
    expect(isPosFKeyBlocked()).toBe(false);
    html("<div>POS</div>");
    expect(isPosFKeyBlocked()).toBe(false);
  });
});
