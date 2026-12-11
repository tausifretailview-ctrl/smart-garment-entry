import { isStandardA4SheetType } from "@/utils/standardA4SheetType";

export type BarcodePrintTab = "standard" | "precision";

/** Values stored in bill_barcode_settings.barcode_default_print_tab */
export type BarcodeDefaultPrintTabSetting =
  | "standard"
  | "precision"
  | "auto"
  | "precision_1up"
  | "precision_2up"
  | "precision_3up"
  | "precision_footwear";

export type ResolveBarcodePrintTabInput = {
  /** Explicit tab from route state — only set when caller intentionally overrides */
  routeRequestedTab?: BarcodePrintTab | null;
  /** Settings → Barcode → Default Barcode Printing Tab */
  settingsDefaultBarTab?: BarcodeDefaultPrintTabSetting;
  /**
   * bill_barcode_settings.barcode_default_print_tab_explicit — true once a person
   * picked the tab / Precision default design themselves (Settings or "Set as default").
   * An explicit Precision choice then beats a leftover A4 Standard default.
   * Seeded values (migration) leave it unset, so the A4 rule still applies to them.
   */
  settingsDefaultBarTabExplicit?: boolean;
  /** bill_barcode_settings.precision_pro_enabled */
  precisionProEnabled?: boolean;
  /** Saved standard default format from barcode_label_settings */
  defaultFormat?: {
    sheetType?: string;
    customDimensions?: { width?: number; height?: number; cols?: number; rows?: number; gap?: number };
    defaultTemplate?: string | null;
  } | null;
  /** printer_presets rows for org */
  presets?: Array<{ isDefault?: boolean }> | null;
};

/**
 * A custom single-row layout that is narrower than an A4 page (e.g. 2 × 34 mm)
 * is a thermal multi-up roll, not an A4 sheet — it must not force Standard.
 */
function isNarrowSingleRowCustom(defaultFormat: ResolveBarcodePrintTabInput["defaultFormat"]): boolean {
  if (defaultFormat?.sheetType !== "custom") return false;
  const d = defaultFormat.customDimensions;
  const rows = Number(d?.rows ?? 0);
  const cols = Number(d?.cols ?? 0);
  const width = Number(d?.width ?? 0);
  if (rows > 1 || cols < 1 || width <= 0) return false;
  const gap = Number(d?.gap ?? 0);
  const totalWidth = width * cols + gap * Math.max(0, cols - 1);
  return totalWidth < 150;
}

function hasA4SheetDefault(defaultFormat: ResolveBarcodePrintTabInput["defaultFormat"]): boolean {
  if (!defaultFormat?.sheetType) return false;
  if (isNarrowSingleRowCustom(defaultFormat)) return false;
  return isStandardA4SheetType(defaultFormat.sheetType, defaultFormat.customDimensions);
}

export function isPrecisionDefaultPrintTab(
  tab: string | null | undefined,
): boolean {
  return (
    tab === "precision" ||
    tab === "precision_1up" ||
    tab === "precision_2up" ||
    tab === "precision_3up" ||
    tab === "precision_footwear"
  );
}

/** Map settings tab value → Precision Pro landing mode (null if not precision). */
export function thermalLandingFromDefaultPrintTab(
  tab: string | null | undefined,
): "thermal" | "thermal2up" | "thermal3up" | "footwear" | null {
  if (tab === "precision_1up") return "thermal";
  if (tab === "precision_2up") return "thermal2up";
  if (tab === "precision_3up") return "thermal3up";
  if (tab === "precision_footwear") return "footwear";
  if (tab === "precision") return "thermal";
  return null;
}

/**
 * Match Settings → Barcode tab "Auto" rules:
 * - A4 sheet default → Standard Printing (laser) — always, even if thermal preset exists
 * - Precision Pro enabled or default thermal preset → Precision Pro (1-up / 2-up / 3-up)
 * - Manual override in settings when valid (except A4 default always wins)
 */
export function resolveBarcodePrintTab(input: ResolveBarcodePrintTabInput): BarcodePrintTab {
  const {
    routeRequestedTab = null,
    settingsDefaultBarTab = "auto",
    settingsDefaultBarTabExplicit = false,
    precisionProEnabled = false,
    defaultFormat = null,
    presets = null,
  } = input;

  if (routeRequestedTab === "standard" || routeRequestedTab === "precision") {
    return routeRequestedTab;
  }

  const hasA4Default = hasA4SheetDefault(defaultFormat);
  const hasDefaultPreset = Array.isArray(presets) && presets.some((p) => p?.isDefault);
  const wantsPrecision = isPrecisionDefaultPrintTab(settingsDefaultBarTab);
  const manualOverride: BarcodePrintTab | null =
    settingsDefaultBarTab === "standard"
      ? "standard"
      : wantsPrecision
        ? "precision"
        : null;

  // A person explicitly chose a Precision Pro tab / design in Settings: honour it
  // even when an older A4 sheet is still saved as the Standard-tab default.
  if (wantsPrecision && settingsDefaultBarTabExplicit) {
    return "precision";
  }

  // A4 sheet labels otherwise use Standard Printing (purchase bill, dashboard, etc.)
  if (hasA4Default) {
    return "standard";
  }

  if (manualOverride === "precision" && (precisionProEnabled || hasDefaultPreset || wantsPrecision)) {
    return "precision";
  }
  if (manualOverride === "standard") {
    return "standard";
  }
  if (hasDefaultPreset || precisionProEnabled) {
    return "precision";
  }
  return "standard";
}
