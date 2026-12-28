import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { QuotationPaper, type QuotationPaperFormat } from "@/components/QuotationPaper";
import { quoteFileName } from "@/lib/leadsApp";
import { isNativeApp, shareFileNative } from "@/lib/nativeFiles";
import { captureElementToPdfBase64 } from "@/utils/captureInvoicePdf";
import { fetchQuotationWithItems } from "@/utils/quotationListQueries";
import { resolveQuotationPrintTemplate } from "@/utils/quotationPrintTemplate";
import { useLeadsApp } from "./LeadsAppContext";

type SaleSettings = { bill_format?: string | null; terms_list?: string[] | null } | null | undefined;

/** The quotation as Sales → Quotation prints it: the shop's own format and template. */
export function useQuotationPaper(quotationId: string | null) {
  const { orgId, settings } = useLeadsApp();
  const sale = (settings as { sale_settings?: SaleSettings } | null | undefined)?.sale_settings;
  const wanted = sale?.bill_format;
  const format: QuotationPaperFormat = wanted === "a5" || wanted === "a5-horizontal" || wanted === "thermal" ? wanted : "a4";
  const template = useMemo(() => resolveQuotationPrintTemplate(sale as never, orgId), [sale, orgId]);
  const quotation = useQuery({
    queryKey: ["leads-app", "quotation-paper", quotationId],
    enabled: !!quotationId,
    staleTime: 10_000,
    queryFn: async () => {
      const q = await fetchQuotationWithItems(quotationId!, orgId);
      if (!q) throw new Error("This quotation was not found.");
      const items = [...((q as { quotation_items?: { created_at?: string | null; deleted_at?: string | null }[] }).quotation_items ?? [])]
        .filter((i) => !i.deleted_at)
        .sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")));
      return { ...q, quotation_items: items };
    },
  });
  return { quotation: quotation.data ?? null, failed: quotation.isError, retry: () => void quotation.refetch(), format, template };
}

export type QuotationPdf = { blob: Blob; base64: string; name: string };

/**
 * Makes the quotation's PDF as soon as `quotationId` is set, so it is ready when the staff press
 * Send (phones allow sharing a file only straight after a tap). Draw `paper` anywhere.
 */
export function useQuotationPdf(quotationId: string | null) {
  const { orgId, settings } = useLeadsApp();
  const { quotation, failed: loadFailed, format, template } = useQuotationPaper(quotationId);
  const ref = useRef<HTMLDivElement>(null);
  const [made, setMade] = useState<{ key: string; pdf: QuotationPdf } | null>(null);
  const [failedKey, setFailedKey] = useState("");
  const [round, setRound] = useState(0);
  const key = quotation && quotationId === (quotation as { id: string }).id ? `${quotationId}:${(quotation as { updated_at?: string }).updated_at ?? ""}` : "";

  useEffect(() => {
    if (!key || !quotation) return;
    let gone = false;
    setFailedKey("");
    void (async () => {
      try {
        // The paper draws after the bank details and the logo are read.
        for (let i = 0; i < 40 && !ref.current; i += 1) await new Promise((r) => setTimeout(r, 50));
        if (gone) return;
        if (!ref.current) throw new Error("no paper");
        const base64 = await captureElementToPdfBase64(ref.current, {
          extraSettleMs: 300,
          pageFormat: format === "thermal" ? "thermal" : format === "a4" ? "a4" : "a5",
          thermalPaper: "80mm",
          wappConnectPdf: true,
          mobileOptimized: true,
        });
        if (gone) return;
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        setMade({
          key,
          pdf: { base64, blob: new Blob([bytes], { type: "application/pdf" }), name: quoteFileName(String((quotation as { quotation_number: string }).quotation_number)) },
        });
      } catch {
        if (!gone) setFailedKey(key);
      }
    })();
    return () => {
      gone = true;
    };
  }, [key, quotation, format, round]);

  const pdf = made && made.key === key ? made.pdf : null;
  const paper =
    quotation && !pdf
      ? createPortal(
          <div aria-hidden="true" style={{ position: "fixed", left: -10000, top: 0, background: "#fff", color: "#000", pointerEvents: "none" }}>
            <QuotationPaper ref={ref} quotation={quotation} settings={settings} organizationId={orgId} format={format} template={template} />
          </div>,
          document.body,
        )
      : null;
  return {
    pdf,
    failed: loadFailed || (!!key && failedKey === key),
    retry: useCallback(() => setRound((n) => n + 1), []),
    paper,
  };
}

/** "shared", or "saved" when the browser cannot share a file (the PDF is saved instead). */
export async function shareQuotationPdf(pdf: QuotationPdf, text: string): Promise<"shared" | "saved" | "cancelled"> {
  try {
    if (isNativeApp()) {
      await shareFileNative(pdf.blob, pdf.name, text);
      return "shared";
    }
    const file = new File([pdf.blob], pdf.name, { type: "application/pdf" });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], text });
      return "shared";
    }
  } catch (e) {
    if ((e as { name?: string })?.name === "AbortError") return "cancelled";
    throw e;
  }
  const url = URL.createObjectURL(pdf.blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = pdf.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return "saved";
}
