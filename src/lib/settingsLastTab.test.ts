import { beforeEach, describe, expect, it } from "vitest";
import { initialSettingsTab, readRememberSettingsTab, saveLastSettingsTab, saveRememberSettingsTab } from "./settingsLastTab";

describe("Settings opens on the last tab used", () => {
  beforeEach(() => localStorage.clear());

  it("reopens on the last tab of that shop, Company the first time", () => {
    expect(readRememberSettingsTab()).toBe(true);
    expect(initialSettingsTab("org-1")).toBe("company");
    saveLastSettingsTab("org-1", "whatsapp");
    expect(initialSettingsTab("org-1")).toBe("whatsapp");
    expect(initialSettingsTab("org-2")).toBe("company");
  });

  it("Sale Settings keeps its own last tab, Sale the first time", () => {
    expect(initialSettingsTab("org-1", "sale")).toBe("sale");
    saveLastSettingsTab("org-1", "quotation", "sale");
    saveLastSettingsTab("org-1", "bill");
    expect(initialSettingsTab("org-1", "sale")).toBe("quotation");
    expect(initialSettingsTab("org-1")).toBe("bill");
    // An old "pos" saved on Settings opens Company there now.
    saveLastSettingsTab("org-2", "pos");
    expect(initialSettingsTab("org-2")).toBe("company");
  });

  it("switched off: always Company, and the tab is not kept", () => {
    saveLastSettingsTab("org-1", "product");
    saveRememberSettingsTab(false);
    expect(initialSettingsTab("org-1")).toBe("company");
    saveLastSettingsTab("org-1", "bill");
    saveRememberSettingsTab(true);
    expect(initialSettingsTab("org-1")).toBe("product");
  });

  it("a hidden or unknown tab opens Company", () => {
    saveLastSettingsTab("org-1", "sms");
    expect(initialSettingsTab("org-1")).toBe("company");
    expect(initialSettingsTab(null)).toBe("company");
  });
});
