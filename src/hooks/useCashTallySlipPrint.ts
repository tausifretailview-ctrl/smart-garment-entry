import { useMemo, useRef } from "react";
import { useSettings } from "@/hooks/useSettings";
import { useReactToPrint } from "@/hooks/useGuardedReactToPrint";
import { getPosDocumentPrintPageStyle, resolvePosThermalPaper } from "@/utils/invoicePrintFormat";
import { getThermalReceiptPageStyleFragment } from "@/utils/thermalReceiptPrintDocument";

/** Thermal print of the cash tally slip on the POS paper width (58 / 80 mm). */
export function useCashTallySlipPrint() {
  const { data: settings } = useSettings();
  const slipRef = useRef<HTMLDivElement>(null);
  const paper = resolvePosThermalPaper(
    (settings as { bill_barcode_settings?: { direct_print_pos_paper?: string } } | null | undefined)
      ?.bill_barcode_settings?.direct_print_pos_paper,
  );
  const pageStyle = useMemo(
    () => getPosDocumentPrintPageStyle("thermal", paper, getThermalReceiptPageStyleFragment(paper)),
    [paper],
  );
  const print = useReactToPrint({ contentRef: slipRef, pageStyle, expectedMaxPages: 1, documentTitle: "Cash tally slip" });
  return { slipRef, paper, print };
}
