import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, MessageCircle, Send, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useWhatsAppAPI } from "@/hooks/useWhatsAppAPI";
import { useWhatsAppSend } from "@/hooks/useWhatsAppSend";
import { isWappConnectSendProvider } from "@/constants/whatsappSendProvider";
import { invokeSendWhatsAppMessage } from "@/utils/invokeSendWhatsAppMessage";
import { cn } from "@/lib/utils";
import {
  buildPickListWhatsAppMessage,
  cleanPickListPhone,
  readRecentPickListNumbers,
  rememberPickListNumber,
} from "@/utils/pickListWhatsApp";


type Staff = { id: string; employee_name: string; phone: string; designation: string | null };

/**
 * Sale Order → Print Available Stock → "Send on WhatsApp" (Dec 2026): the pick list PDF to a
 * staff member from Employee Master or any typed number. Sent through the shop's own WhatsApp
 * (Ezzy ERP WhatsApp / WappConnect). Shops on the Meta Business API get the PDF downloaded and
 * the WhatsApp chat opened, because Meta refuses a free PDF to a number that has not written first.
 */
export function SendPickListWhatsApp({
  organizationId,
  businessName,
  orderNumber,
  orderId,
  customerName,
  orderedPcs,
  disabled,
  buildPdfBase64,
  downloadPdf,
}: {
  organizationId: string | null | undefined;
  businessName: string;
  orderNumber: string;
  orderId?: string | null;
  customerName?: string | null;
  orderedPcs: number;
  disabled?: boolean;
  buildPdfBase64: () => Promise<string>;
  downloadPdf: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { settings } = useWhatsAppAPI();
  const { sendWhatsApp } = useWhatsAppSend();
  const recent = useMemo(() => (open ? readRecentPickListNumbers() : []), [open]);

  const staff = useQuery({
    queryKey: ["pick-list-whatsapp-staff", organizationId],
    enabled: open && !!organizationId,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<Staff[]> => {
      const { data, error: e } = await supabase
        .from("employees")
        .select("id, employee_name, phone, designation, status")
        .eq("organization_id", organizationId as string)
        .is("deleted_at", null)
        .not("phone", "is", null)
        .order("employee_name");
      if (e) throw e;
      return (data || [])
        .filter((r) => String(r.phone || "").replace(/\D/g, "").length >= 10)
        .filter((r) => !r.status || r.status.toLowerCase() === "active")
        .map((r) => ({ id: r.id, employee_name: r.employee_name, phone: String(r.phone), designation: r.designation }));
    },
  });

  const viaShopWhatsApp = !!settings?.is_active && isWappConnectSendProvider(settings?.send_provider);
  const cleaned = cleanPickListPhone(phone);
  const message = buildPickListWhatsAppMessage({ businessName, orderNumber, customerName, orderedPcs });
  const fileName = `PickList_${String(orderNumber).replace(/[^\w-]+/g, "_")}.pdf`;

  const send = async () => {
    if (!cleaned || !organizationId) return;
    setSending(true);
    setError(null);
    try {
      if (viaShopWhatsApp) {
        const pdfBase64 = await buildPdfBase64();
        await invokeSendWhatsAppMessage(organizationId, settings?.send_provider, {
          phone: cleaned,
          message,
          templateType: "stock_pick_list",
          referenceId: orderId || undefined,
          referenceType: "sale_order",
          pdfBlob: pdfBase64,
          documentFilename: fileName,
          documentCaption: `Pick list ${orderNumber}`,
          manualResend: true,
        });
        toast.success(`Pick list sent on WhatsApp to ${cleaned}`);
      } else {
        await downloadPdf();
        await sendWhatsApp(cleaned, `${message}\n\n(PDF downloaded: attach ${fileName})`);
      }
      rememberPickListNumber(cleaned);
      setOpen(false);
      setPhone("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };

  if (!open) {
    return (
      <Button
        variant="outline"
        className="border-emerald-300 text-emerald-800 hover:bg-emerald-50"
        onClick={() => setOpen(true)}
        disabled={disabled}
        data-testid="pick-list-whatsapp-open"
      >
        <MessageCircle className="h-4 w-4 mr-2" />
        Send on WhatsApp
      </Button>
    );
  }

  const chips: { key: string; label: string; phone: string }[] = [
    ...(staff.data || []).map((s) => ({
      key: s.id,
      label: s.designation ? `${s.employee_name} (${s.designation})` : s.employee_name,
      phone: s.phone,
    })),
    ...recent
      .filter((r) => !(staff.data || []).some((s) => cleanPickListPhone(s.phone) === r))
      .map((r) => ({ key: `recent-${r}`, label: r, phone: r })),
  ];

  return (
    <div
      className="w-full rounded-md border border-emerald-200 bg-emerald-50/60 p-3 text-left sm:order-first"
      data-testid="pick-list-whatsapp-panel"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-emerald-900">Send pick list on WhatsApp</p>
        <button
          type="button"
          className="rounded p-1 text-slate-500 hover:bg-white"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {staff.isLoading ? (
        <p className="mb-2 text-xs text-slate-500">Loading staff…</p>
      ) : chips.length > 0 ? (
        <div className="mb-2 flex flex-wrap gap-1.5" data-testid="pick-list-whatsapp-staff">
          {chips.map((c) => {
            const active = cleaned !== "" && cleanPickListPhone(c.phone) === cleaned;
            return (
              <button
                key={c.key}
                type="button"
                onClick={() => {
                  setPhone(c.phone);
                  setError(null);
                }}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs font-medium",
                  active
                    ? "border-emerald-600 bg-emerald-600 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:border-emerald-400",
                )}
              >
                {c.label}
              </button>
            );
          })}
        </div>
      ) : (
        <p className="mb-2 text-xs text-slate-500">
          No staff with a mobile in Employee Master. Type any WhatsApp number below.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={phone}
          onChange={(e) => {
            setPhone(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") void send();
          }}
          placeholder="WhatsApp number (10 digits, or + country code)"
          inputMode="tel"
          className="h-9 max-w-xs bg-white"
          data-testid="pick-list-whatsapp-phone"
        />
        <Button
          onClick={() => void send()}
          disabled={!cleaned || sending || !organizationId}
          className="h-9 bg-emerald-600 hover:bg-emerald-700"
          data-testid="pick-list-whatsapp-send"
        >
          {sending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}
          {viaShopWhatsApp ? "Send PDF" : "Open WhatsApp"}
        </Button>
      </div>
      <p className="mt-1.5 text-xs text-slate-600">
        {viaShopWhatsApp
          ? "The pick list PDF goes straight from the shop's WhatsApp."
          : "Shop WhatsApp (Ezzy ERP WhatsApp) is not connected: the PDF downloads and WhatsApp opens, attach the PDF there."}
      </p>
      {error ? (
        <p className="mt-1.5 text-xs font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
