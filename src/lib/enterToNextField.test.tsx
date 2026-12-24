/** @vitest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, vi, beforeAll } from "vitest";
import { handleEnterToNextField } from "./enterToNextField";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  // jsdom has no layout; treat every element as visible.
  Object.defineProperty(HTMLElement.prototype, "offsetParent", { get() { return document.body; }, configurable: true });
});

function setup() {
  const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
  const host = document.createElement("div");
  document.body.appendChild(host);
  act(() => {
    createRoot(host).render(
      <form onSubmit={onSubmit} onKeyDown={handleEnterToNextField}>
        <input aria-label="phone" />
        <input aria-label="name" />
        <textarea aria-label="address" />
        <input aria-label="off" disabled />
        <button type="button">x</button>
        <input aria-label="gst" />
        <button type="submit">Create</button>
      </form>,
    );
  });
  const get = (label: string) => host.querySelector<HTMLElement>(`[aria-label="${label}"]`)!;
  const enter = (el: HTMLElement, init: KeyboardEventInit = {}) => {
    let notPrevented = true;
    act(() => {
      notPrevented = el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init }));
    });
    return notPrevented;
  };
  return { host, get, enter, onSubmit };
}

describe("handleEnterToNextField", () => {
  it("moves focus field by field and lands on the Save button", () => {
    const { host, get, enter, onSubmit } = setup();
    get("phone").focus();
    expect(enter(get("phone"))).toBe(false);
    expect(document.activeElement).toBe(get("name"));
    enter(get("name"));
    expect(document.activeElement).toBe(get("address"));
    enter(get("address"));
    expect(document.activeElement).toBe(get("gst"));
    enter(get("gst"));
    expect(document.activeElement).toBe(host.querySelector('button[type="submit"]'));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("leaves Shift+Enter in the address box alone", () => {
    const { get, enter } = setup();
    get("address").focus();
    expect(enter(get("address"), { shiftKey: true })).toBe(true);
    expect(document.activeElement).toBe(get("address"));
  });
});
