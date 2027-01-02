import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  HIDDEN_SETTINGS_TABS,
  POS_TAB_SETTING_FIELD_IDS,
  SETTINGS_TAB_IDS,
  SETTINGS_TAB_ITEMS,
  SETTINGS_TAB_SUBTITLE,
  SALE_SETTINGS_TAB_IDS,
  SALE_SETTINGS_TAB_SUBTITLE,
  coerceSettingsTab,
  isVisibleSettingsTab,
  settingsPageForTab,
} from "@/components/settings/settingsChrome";

const here = dirname(fileURLToPath(import.meta.url));
const settingsPage = readFileSync(resolve(here, "../../pages/Settings.tsx"), "utf8");
const posForm = readFileSync(resolve(here, "./PosSettingsForm.tsx"), "utf8");

describe("settingsChrome", () => {
  it("Sale Settings page tabs; Settings hides SMS", () => {
    expect(SALE_SETTINGS_TAB_IDS).toEqual([
      "sale",
      "sale_return",
      "pos",
      "sale_order",
      "quotation",
      "eway_einvoice",
      "crm",
      "discount_scheme",
    ]);
    expect(SETTINGS_TAB_IDS).not.toContain("pos");
    expect(SETTINGS_TAB_IDS).not.toContain("sale");
    expect(SETTINGS_TAB_IDS).toContain("company");
    expect(SETTINGS_TAB_IDS).not.toContain("sms");
    expect(HIDDEN_SETTINGS_TABS).toEqual(["sms", "backup"]);
    expect(SETTINGS_TAB_ITEMS.some((tab) => tab.label === "SMS")).toBe(false);
    expect(SETTINGS_TAB_ITEMS.some((tab) => tab.id === "backup")).toBe(false);
    expect(settingsPageForTab("pos")).toBe("sale");
    expect(settingsPageForTab("quotation")).toBe("sale");
    expect(settingsPageForTab("whatsapp")).toBe("general");
  });

  it("builds a subtitle without SMS", () => {
    expect(SALE_SETTINGS_TAB_SUBTITLE).toBe(
      "Sale · Sale Return · POS · Sale Order · Quotation · E-way & E-invoice · CRM · Discount Scheme",
    );
    expect(SETTINGS_TAB_SUBTITLE).toContain("Company");
    expect(SETTINGS_TAB_SUBTITLE).not.toMatch(/SMS/i);
    expect(SETTINGS_TAB_SUBTITLE).not.toMatch(/Backup/i);
  });

  it("coerces hidden or unknown tabs to company", () => {
    expect(isVisibleSettingsTab("sms")).toBe(false);
    expect(isVisibleSettingsTab("backup")).toBe(false);
    expect(isVisibleSettingsTab("pos")).toBe(true);
    expect(coerceSettingsTab("sms")).toBe("company");
    expect(coerceSettingsTab("backup")).toBe("company");
    expect(coerceSettingsTab("unknown")).toBe("company");
    expect(coerceSettingsTab("pos")).toBe("company");
    expect(coerceSettingsTab("pos", "sale")).toBe("pos");
    expect(coerceSettingsTab("company", "sale")).toBe("sale");
    expect(coerceSettingsTab(undefined)).toBe("company");
    expect(coerceSettingsTab(undefined, "sale")).toBe("sale");
  });

  it("lists every POS-tab control that left Sale", () => {
    expect(POS_TAB_SETTING_FIELD_IDS).toEqual(
      expect.arrayContaining([
        "default_pos_tax_type",
        "pos_numbering_format",
        "pos_series_start",
        "default_discount_in_rupees",
        "default_discount",
        "pos_allow_date_change",
        "allow_pos_edit_unit_price",
        "pos_unit_price_override_confirm_pct",
        "pos_quick_price_code",
        "pos_retain_salesman",
        "pos_per_line_salesman",
        "pos_barcode_price_mode",
        "pos_goods_ask_qty_dialog",
        "pos_dashboard_show_purchase_code",
        "pos_category_tier_pricing",
        "pos_scheme_auto_calculate_discount",
        "pos_bill_format",
        "pos_invoice_template",
      ]),
    );
    expect(new Set(POS_TAB_SETTING_FIELD_IDS).size).toBe(POS_TAB_SETTING_FIELD_IDS.length);
  });

  it("keeps POS field controls on the POS form, not the Sale page markup", () => {
    expect(settingsPage).not.toMatch(/value=["']sms["']/);
    expect(settingsPage).not.toMatch(/value=["']backup["']/);
    expect(settingsPage).not.toContain("LazyBackupSettings");
    expect(settingsPage).not.toMatch(/<<<<<<<|=======|>>>>>>>/);
    expect(settingsPage).not.toContain("fix/purchase-sold-qty-import");
    expect(settingsPage).toContain("PosSettingsForm");

    for (const id of POS_TAB_SETTING_FIELD_IDS) {
      expect(settingsPage).not.toContain(`id="${id}"`);
      if (id === "pos_category_tier_pricing" || id === "pos_scheme_auto_calculate_discount") {
        // Sale Settings → Discount Scheme tab (1 Jan 2027).
        expect(settingsPage).toContain("<CategoryTierPricingSettings");
        continue;
      }
      const inPosForm = posForm.includes(`id="${id}"`) || posForm.includes(`htmlFor="${id}"`);
      expect(inPosForm, `${id} should be wired in PosSettingsForm`).toBe(true);
    }
  });

  it("puts Sale Order and Quotation controls on their own Sale Settings tabs", () => {
    const tab = (id: string) => {
      const start = settingsPage.indexOf(`<TabsContent value="${id}"`);
      expect(start, `${id} tab`).toBeGreaterThan(-1);
      return settingsPage.slice(start, settingsPage.indexOf("</TabsContent>", start));
    };
    const saleOrder = tab("sale_order");
    const quotation = tab("quotation");
    const sale = tab("sale");
    for (const id of ["sale_order_ask_qty_dialog", "sale_order_mrp_rows", "dispatch_sale_bills"]) {
      expect(saleOrder).toContain(`id="${id}"`);
      expect(sale).not.toContain(`id="${id}"`);
    }
    expect(saleOrder).toContain("<SaleOrderNumberSettings");
    expect(saleOrder).toContain("Default Entry Mode");
    expect(sale).not.toContain("<SaleOrderNumberSettings");
    for (const id of ["quotation_print_template", "merge_sale_terms_on_quotation"]) {
      expect(quotation).toContain(`id="${id}"`);
      expect(sale).not.toContain(`id="${id}"`);
    }
  });
});
