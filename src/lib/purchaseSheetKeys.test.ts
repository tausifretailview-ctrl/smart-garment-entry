// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { caretAtEdge } from "./purchaseSheetKeys";

function input(value: string, start: number, end = start, type = "text") {
  const el = document.createElement("input");
  el.type = type;
  el.value = value;
  document.body.appendChild(el);
  if (type === "text") el.setSelectionRange(start, end);
  return el;
}

describe("purchase sheet Left / Right arrows", () => {
  it("move from a cell whose text is all selected (just entered)", () => {
    const el = input("SHIRT", 0, 5);
    expect(caretAtEdge(el, "start")).toBe(true);
    expect(caretAtEdge(el, "end")).toBe(true);
  });
  it("edit the text while the caret is inside it", () => {
    const el = input("SHIRT", 2);
    expect(caretAtEdge(el, "start")).toBe(false);
    expect(caretAtEdge(el, "end")).toBe(false);
  });
  it("move once the caret reaches that edge", () => {
    expect(caretAtEdge(input("SHIRT", 0), "start")).toBe(true);
    expect(caretAtEdge(input("SHIRT", 5), "end")).toBe(true);
    expect(caretAtEdge(input("SHIRT", 5), "start")).toBe(false);
  });
  it("always move from a number cell (no caret position)", () => {
    const el = input("12", 0, 0, "number");
    expect(caretAtEdge(el, "start")).toBe(true);
    expect(caretAtEdge(el, "end")).toBe(true);
  });
});
