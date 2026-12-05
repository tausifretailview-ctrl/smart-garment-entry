import { useGlobalNavigationShortcuts, useElectronNavigationBridge } from "@/hooks/useGlobalNavigationShortcuts";
import { useEscapeBack } from "@/hooks/useEscapeBack";
import { DcVisibilityController } from "@/components/DcVisibilityController";
import { WindowSwitcher } from "@/components/window-switcher/WindowSwitcher";
import { useEffect } from "react";
import { toast } from "sonner";
import { installTableKeyNav } from "@/lib/tableKeyNav";

/** Org-wide keyboard layer (Esc back, Tally-style module keys, table arrow keys, Electron menu bridge, DC show/hide). */
export function GlobalShortcuts() {
  useEscapeBack();
  useGlobalNavigationShortcuts();
  useElectronNavigationBridge();
  // Arrow keys in every list / report table (Excel-like highlighted cell, Ctrl+C copies it).
  useEffect(
    () =>
      installTableKeyNav({
        onCopied: (text) => toast.success(text ? `Copied: ${text.length > 40 ? `${text.slice(0, 40)}…` : text}` : "Copied", { duration: 1500 }),
      }),
    [],
  );
  return (
    <>
      <DcVisibilityController />
      <WindowSwitcher />
    </>
  );
}
