import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, MessageCircle, Send } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fetchShopDayClose } from "@/lib/data/allShopsDayClose";
import { fetchOwnerDayCloseSetup } from "@/lib/data/ownerDayClose";
import { groupPeriodRange, toShopStats, type GroupShop } from "@/lib/data/groupShops";
import { buildOwnerDayCloseMessage, type OwnerDayCloseShop } from "@/lib/ownerDayCloseMessage";
import { fetchErpDashboardStatsAfterSr } from "@/utils/saleReturnAdjustTotal";
import { getEdgeFunctionErrorMessage } from "@/utils/edgeFunctionError";
import { useWhatsAppSend } from "@/hooks/useWhatsAppSend";
import { getOrgSettingsRow } from "@/hooks/useSettings";
import { BUILTIN_WHATSAPP_NAME } from "@/constants/whatsappSendProvider";
import { cn } from "@/lib/utils";

type Day = "today" | "yesterday";

/**
 * All Shops → "Day close to owner" (Dec 2026): every shop's day close as one thermal-slip style
 * WhatsApp message to the Owner WhatsApp Number (Company Profile), sent through a shop's
 * Ezzy ERP WhatsApp. Without Ezzy ERP WhatsApp the message opens in WhatsApp to send by hand.
 */
export function SendDayCloseToOwner({ shops, hideDc, phone = false }: { shops: GroupShop[]; hideDc: boolean; phone?: boolean }) {
  const [open, setOpen] = useState(false);
  if (shops.length === 0) return null;
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className={cn("h-9 gap-1.5 text-sm", phone && "w-full justify-center border-emerald-200 bg-emerald-50 text-emerald-800")}
        onClick={() => setOpen(true)}
        data-testid="owner-day-close-open"
      >
        <MessageCircle className="h-4 w-4" />
        Day close to owner
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto" data-testid="owner-day-close-dialog">
          {open ? <DayCloseToOwnerBody shops={shops} hideDc={hideDc} onDone={() => setOpen(false)} /> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function DayCloseToOwnerBody({ shops, hideDc, onDone }: { shops: GroupShop[]; hideDc: boolean; onDone: () => void }) {
  const [day, setDay] = useState<Day>("today");
  const [sendError, setSendError] = useState<string | null>(null);
  const { sendWhatsApp } = useWhatsAppSend();
  const queryClient = useQueryClient();
  const date = groupPeriodRange(day, new Date()).from;
  const shopIds = shops.map((s) => s.id);
  const shopKey = shopIds.join(",");

  const setup = useQuery({
    queryKey: ["owner-day-close-setup", shopKey],
    staleTime: 0,
    queryFn: () =>
      fetchOwnerDayCloseSetup(supabase as never, shopIds, (id) => getOrgSettingsRow(queryClient, id) as never),
  });
  const closes = useQuery({
    queryKey: ["owner-day-close", shopKey, date, hideDc],
    staleTime: 0,
    queryFn: () =>
      Promise.all(
        shops.map(async (s): Promise<OwnerDayCloseShop> => {
          const [close, stats] = await Promise.all([
            fetchShopDayClose(supabase as never, s.id, date, date).catch(() => null),
            fetchErpDashboardStatsAfterSr(s.id, date, date, { hideDc })
              .then((raw) => (raw ? toShopStats(raw) : null))
              .catch(() => null),
          ]);
          return { name: s.name, close, sales: stats ? { total: stats.total_sales, bills: stats.invoice_count } : null };
        }),
      ),
  });

  const message = useMemo(
    () => (closes.data ? buildOwnerDayCloseMessage({ date, shops: closes.data }) : ""),
    [closes.data, date],
  );
  const owner = setup.data?.owner ?? null;
  const senderId = setup.data?.senderShopId ?? null;
  const nameOf = (id: string | null | undefined) => shops.find((s) => s.id === id)?.name ?? "";

  const send = useMutation({
    mutationFn: async () => {
      if (!owner || !senderId || !message) throw new Error("Nothing to send");
      const { data, error } = await supabase.functions.invoke("send-whatsapp", {
        body: {
          organizationId: senderId,
          phone: owner.phone,
          message,
          messageType: "text",
          templateType: "owner_day_close",
          useWappConnect: true,
        },
      });
      if (error) throw new Error(await getEdgeFunctionErrorMessage(error, data, "Could not send"));
      if (!data?.success) throw new Error(data?.error || "Could not send");
    },
    onMutate: () => setSendError(null),
    onSuccess: () => {
      toast.success(`Day close sent to the owner's WhatsApp`);
      onDone();
    },
    onError: (e) => setSendError(e instanceof Error ? e.message : String(e)),
  });

  const loading = setup.isLoading || closes.isLoading;
  const openInWhatsApp = () => {
    if (owner && message) void sendWhatsApp(owner.phone, message);
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Day close to owner</DialogTitle>
        <DialogDescription>Every shop's day close in one WhatsApp message, like the day-close slip.</DialogDescription>
      </DialogHeader>

      <div className="flex rounded-md border border-slate-200 bg-white p-0.5" role="tablist" aria-label="Day">
        {(
          [
            ["today", "Today"],
            ["yesterday", "Yesterday"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={day === id}
            onClick={() => {
              setDay(id);
              setSendError(null);
            }}
            className={cn(
              "flex-1 rounded px-3 py-1.5 text-sm font-semibold",
              day === id ? "bg-slate-700 text-white" : "text-slate-600 hover:bg-slate-100",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <dl className="space-y-1 text-sm" data-testid="owner-day-close-route">
        <div className="flex gap-2">
          <dt className="w-12 shrink-0 text-slate-500">To</dt>
          <dd className="min-w-0" data-testid="owner-day-close-to">
            {setup.isLoading ? (
              "…"
            ) : owner ? (
              <>
                <b>+{owner.phone.length === 10 ? `91${owner.phone}` : owner.phone}</b>
                <span className="block text-xs text-slate-500">Owner WhatsApp Number · Company Profile of {nameOf(owner.shopId)}</span>
              </>
            ) : (
              <span className="text-red-700">
                No Owner WhatsApp Number. Add it in <b>Settings → Company Profile</b>.
              </span>
            )}
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="w-12 shrink-0 text-slate-500">From</dt>
          <dd className="min-w-0" data-testid="owner-day-close-from">
            {setup.isLoading ? (
              "…"
            ) : senderId ? (
              <>
                <b>{nameOf(senderId)}</b> · {BUILTIN_WHATSAPP_NAME}
              </>
            ) : (
              <span className="text-amber-800">
                No shop is on {BUILTIN_WHATSAPP_NAME} (Settings → WhatsApp): the message opens in WhatsApp to send.
              </span>
            )}
          </dd>
        </div>
      </dl>

      <div className="rounded-md border border-slate-200 bg-slate-50 p-2" data-testid="owner-day-close-preview">
        {loading ? (
          <p className="text-sm text-slate-500">Reading the shops' day close…</p>
        ) : closes.isError ? (
          <p className="text-sm text-red-700">Could not read the shops' day close.</p>
        ) : (
          <MessagePreview message={message} />
        )}
      </div>

      {sendError ? (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert" data-testid="owner-day-close-error">
          Not sent: {sendError}
        </p>
      ) : null}

      {/* Kept on screen while the slip scrolls (phone). */}
      <div className="sticky -bottom-8 -mx-8 -mb-8 flex flex-wrap justify-end gap-2 border-t border-slate-100 bg-card px-8 py-3">
        {senderId && !sendError ? null : (
          <Button variant="outline" onClick={openInWhatsApp} disabled={!owner || !message} data-testid="owner-day-close-wa-me">
            <MessageCircle className="mr-1.5 h-4 w-4" />
            Open in WhatsApp
          </Button>
        )}
        {senderId ? (
          <Button
            onClick={() => send.mutate()}
            disabled={!owner || !message || send.isPending}
            className="bg-emerald-600 hover:bg-emerald-700"
            data-testid="owner-day-close-send"
          >
            {send.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />}
            {sendError ? "Try again" : "Send on WhatsApp"}
          </Button>
        ) : null}
      </div>
    </>
  );
}

/** The message as WhatsApp shows it: *bold* heading, the ``` part in a fixed-width font. */
function MessagePreview({ message }: { message: string }) {
  const lines = message.split("\n");
  const open = lines.indexOf("```");
  const close = lines.lastIndexOf("```");
  const head = open >= 0 ? lines.slice(0, open) : lines;
  const slip = open >= 0 && close > open ? lines.slice(open + 1, close) : [];
  return (
    <>
      {head.map((l, i) => {
        const bold = /^\*.*\*$/.test(l);
        return (
          <p key={i} className={cn("text-xs text-slate-700", bold && "text-sm font-bold text-slate-900")}>
            {bold ? l.slice(1, -1) : l}
          </p>
        );
      })}
      {slip.length ? (
        <pre className="mt-2 max-h-[42vh] overflow-auto whitespace-pre font-mono text-[11px] leading-snug text-slate-800">
          {slip.join("\n")}
        </pre>
      ) : null}
    </>
  );
}
