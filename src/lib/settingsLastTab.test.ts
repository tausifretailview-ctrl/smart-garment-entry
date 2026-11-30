import { beforeEach, describe, expect, it } from "vitest";
import { initialSettingsTab, readRememberSettingsTab, saveLastSettingsTab, saveRememberSettingsTab } from "./settingsLastTab";

describe("Settings opens on the last tab used", () => {
  beforeEach(() => localStorage.clear());

  it("reopens on the last tab of that shop, Company the first time", () => {
    expect(readRememberSettingsTab()).toBe(true);
    expect(initialSettingsTab("org-1")).toBe("company");
    saveLastSettingsTab("org-1", "pos");
    expect(initialSettingsTab("org-1")).toBe("pos");
    expect(initialSettingsTab("org-2")).toBe("company");
  });

  it("switched off: always Company, and the tab is not kept", () => {
    saveLastSettingsTab("org-1", "sale");
    saveRememberSettingsTab(false);
    expect(initialSettingsTab("org-1")).toBe("company");
    saveLastSettingsTab("org-1", "pos");
    saveRememberSettingsTab(true);
    expect(initialSettingsTab("org-1")).toBe("sale");
  });

  it("a hidden or unknown tab opens Company", () => {
    saveLastSettingsTab("org-1", "sms");
    expect(initialSettingsTab("org-1")).toBe("company");
    expect(initialSettingsTab(null)).toBe("company");
  });
});
