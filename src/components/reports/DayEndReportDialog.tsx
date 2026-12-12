/**
 * Day-End Sales Report pop-up (Patel R Choice, Dec 2026): pick the day (and the shop, for an
 * owner of several shops), Summary (the old software's layout) or Detailed, then Print or
 * Download PDF. Opened from Products Sold and from Account Tally once the day is closed.
 */
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileText, Loader2, Printer, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { getOrgSettingsRow } from "@/hooks/useSettings";
import { getShopUsers } from "@/lib/data/shopUsers";
import { loadDayEndReportInput } from "@/lib/data/dayEndSalesReport";
import { buildDayEndReport, dayEndReportHtml } from "@/utils/dayEndSalesReport";
import { resolveBranchCode } from "@/utils/cashTallySlip";
import { printHtmlInFrame } from "@/utils/printHtmlFrame";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export type DayEndShop = { id: string; name: string };

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** yyyy-MM-dd */
  date: string;
  /** The shop first; more than one shows a shop picker. */
  shops: DayEndShop[];
  initialShopId?: string;
};

/** Turn a full HTML page into an A4 PDF and save it. */
async function downloadHtmlAsPdf(html: string, fileName: string): Promise<void> {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:absolute;left:-10000px;top:0;width:794px;height:40px;border:0;";
  try {
    await new Promise<void>((resolve, reject) => {
      frame.onload = () => resolve();
      frame.onerror = () => reject(new Error("Could not make the PDF"));
      frame.srcdoc = html;
      document.body.appendChild(frame);
    });
    const doc = frame.contentDocument;
    if (!doc) throw new Error("Could not make the PDF");
    const { printDocumentToPdf } = await import("@/lib/nativePrint");
    const blob = await printDocumentToPdf(doc, frame);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } finally {
    frame.remove();
  }
}

export function DayEndReportDialog({ open, onOpenChange, date: initialDate, shops, initialShopId }: Props) {
  const queryClient = useQueryClient();
  const { user, session } = useAuth();
  const { hideDc, onlyDc } = useDcVisibility();
  const [date, setDate] = useState(initialDate);
  const [shopId, setShopId] = useState(initialShopId ?? shops[0]?.id ?? "");
  const [detailed, setDetailed] = useState(false);
  const [busy, setBusy] = useState<"" | "pdf" | "print">("");

  useEffect(() => {
    if (open) {
      setDate(initialDate);
      setShopId(initialShopId ?? shops[0]?.id ?? "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when opened
  }, [open]);

  const shop = shops.find((s) => s.id === shopId) ?? shops[0];

  const query = useQuery({
    queryKey: ["day-end-sales-report", shop?.id, date, hideDc, onlyDc],
    enabled: open && !!shop && /^\d{4}-\d{2}-\d{2}$/.test(date),
    staleTime: 60_000,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const settings = (await getOrgSettingsRow(queryClient, shop!.id).catch(() => null)) as {
        business_name?: string | null;
        gst_number?: string | null;
        sale_settings?: { branch_code?: string } | null;
      } | null;
      const users = session?.access_token
        ? await getShopUsers(queryClient, shop!.id, session.access_token).catch(() => [])
        : [];
      const emailById = new Map(users.map((u) => [u.id, u.email]));
      const ownName =
        (user?.user_metadata as { full_name?: string } | undefined)?.full_name || user?.email?.split("@")[0] || "";
      const userName = (id: string | null | undefined) => {
        if (!id) return "";
        const email = emailById.get(id);
        if (email) return email.split("@")[0] || email;
        return id === user?.id ? ownName : "";
      };
      const shopName = settings?.business_name?.trim() || shop!.name;
      return loadDayEndReportInput({
        organizationId: shop!.id,
        date,
        shopName,
        branchCode: resolveBranchCode(settings?.sale_settings, shop!.name),
        gstin: settings?.gst_number?.trim() || "",
        hideDc,
        onlyDc,
        userName,
      });
    },
  });

  const report = useMemo(() => (query.data ? buildDayEndReport({ ...query.data, printedAt: new Date() }) : null), [query.data]);
  const html = useMemo(() => (report ? dayEndReportHtml(report, { detailed }) : ""), [report, detailed]);
  const fileName = report
    ? `day-end-sales-${report.input.branchCode || "shop"}-${report.input.date}${detailed ? "-detailed" : ""}.pdf`
    : "day-end-sales.pdf";

  const doPrint = async () => {
    if (!report) return;
    setBusy("print");
    try {
      // Fresh "Printed On" time.
      await printHtmlInFrame(dayEndReportHtml(buildDayEndReport({ ...report.input, printedAt: new Date() }), { detailed }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not print");
    } finally {
      setBusy("");
    }
  };

  const doPdf = async () => {
    if (!report) return;
    setBusy("pdf");
    try {
      await downloadHtmlAsPdf(dayEndReportHtml(buildDayEndReport({ ...report.input, printedAt: new Date() }), { detailed }), fileName);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not make the PDF");
    } finally {
      setBusy("");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[92vh] max-w-5xl flex-col gap-3" data-testid="day-end-report-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5" />
            Day-End Sales Report
          </DialogTitle>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="date"
            aria-label="Day"
            className="h-9 w-[9.5rem]"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            data-testid="day-end-report-date"
          />
          {shops.length > 1 ? (
            <Select value={shop?.id} onValueChange={setShopId}>
              <SelectTrigger className="h-9 w-[12rem]" aria-label="Shop" data-testid="day-end-report-shop">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {shops.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <div className="flex rounded-md border border-slate-200 bg-white p-0.5" role="tablist" aria-label="Layout">
            {[
              { id: false, label: "Summary" },
              { id: true, label: "Detailed" },
            ].map((t) => (
              <button
                key={t.label}
                type="button"
                role="tab"
                aria-selected={detailed === t.id}
                onClick={() => setDetailed(t.id)}
                data-testid={`day-end-report-${t.label.toLowerCase()}`}
                className={cn(
                  "rounded px-3 py-1.5 text-sm font-semibold",
                  detailed === t.id ? "bg-slate-700 text-white" : "text-slate-600 hover:bg-slate-100",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="ml-auto flex gap-2">
            <Button variant="outline" size="sm" className="h-9" onClick={() => void query.refetch()} disabled={query.isFetching}>
              <RefreshCw className={cn("mr-1.5 h-4 w-4", query.isFetching && "animate-spin")} />
              Refresh
            </Button>
            <Button variant="outline" size="sm" className="h-9" onClick={() => void doPdf()} disabled={!report || !!busy} data-testid="day-end-report-pdf">
              {busy === "pdf" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
              Download PDF
            </Button>
            <Button size="sm" className="h-9" onClick={() => void doPrint()} disabled={!report || !!busy} data-testid="day-end-report-print">
              <Printer className="mr-1.5 h-4 w-4" />
              Print
            </Button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden rounded-md border bg-slate-100">
          {query.isLoading ? (
            <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading the day's bills…
            </div>
          ) : query.isError ? (
            <div className="flex h-full flex-col items-center justify-center gap-1 text-sm text-red-600">
              <span>Could not load the report. Press Refresh to try again.</span>
              {query.error ? (
                <span className="text-xs text-slate-500" data-testid="day-end-report-error">
                  {query.error instanceof Error ? query.error.message : String((query.error as { message?: string }).message ?? query.error)}
                </span>
              ) : null}
            </div>
          ) : html ? (
            <iframe title="Day-End Sales Report" srcDoc={html} className="h-full w-full bg-white" data-testid="day-end-report-preview" />
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
