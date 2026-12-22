import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Loader2, MessageCircle } from "lucide-react";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fetchCustomerGroupMembers, type CustomerGroupKey, type CustomerGroupMember } from "@/lib/data/businessAnalysisData";
import { normalizeBulkPhone, type BulkContact } from "@/utils/bulkWhatsAppContacts";
import { CUSTOMER_GROUPS } from "@/components/business-insights/businessAnalysisUtils";

const PAGE = 200;

/** One contact per valid mobile number, biggest buyers first. */
export function groupContacts(members: CustomerGroupMember[]): BulkContact[] {
  const byPhone = new Map<string, BulkContact>();
  for (const m of members) {
    const phone = normalizeBulkPhone(m.phone);
    if (phone && !byPhone.has(phone)) byPhone.set(phone, { phone, name: m.name === "—" ? null : m.name });
  }
  return [...byPhone.values()];
}

/** The names behind a customer group. Nothing is sent from here: Bulk WhatsApp opens with the list. */
export function CustomerGroupDialog({
  organizationId,
  group,
  canWhatsApp,
  onClose,
  onOpenCustomer,
}: {
  organizationId: string;
  group: CustomerGroupKey;
  canWhatsApp: boolean;
  onClose: () => void;
  onOpenCustomer: (customer: { id: string; name: string }) => void;
}) {
  const { orgNavigate } = useOrgNavigation();
  const { hideDc, onlyDc } = useDcVisibility();
  const [shown, setShown] = useState(PAGE);
  const info = CUSTOMER_GROUPS[group];
  const q = useQuery({
    queryKey: ["business-customer-group", organizationId, group, hideDc, onlyDc],
    queryFn: () => fetchCustomerGroupMembers(organizationId, group, hideDc),
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });
  const members = q.data ?? [];
  const contacts = useMemo(() => groupContacts(q.data ?? []), [q.data]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>
            {info.label} customers{q.data ? ` (${members.length.toLocaleString("en-IN")})` : ""}
          </DialogTitle>
          <DialogDescription>{info.rule}. As on today.</DialogDescription>
        </DialogHeader>
        {q.isLoading ? (
          <p className="flex items-center justify-center py-10 text-slate-500">
            <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading names…
          </p>
        ) : q.isError ? (
          <div className="py-8 text-center text-sm">
            <p className="text-destructive">Could not load the names. {(q.error as Error).message}</p>
            <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void q.refetch()}>
              Try again
            </Button>
          </div>
        ) : members.length === 0 ? (
          <p className="py-10 text-center text-slate-500">No customer is in this group today.</p>
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-auto rounded-md border border-slate-200">
              <table className="w-full border-collapse text-[15px]">
                <thead className="sticky top-0 bg-slate-800 text-left text-sm [&_th]:!text-white">
                  <tr>
                    <th className="px-2.5 py-1.5 font-semibold">Customer</th>
                    <th className="px-2.5 py-1.5 font-semibold">Mobile</th>
                    <th className="px-2.5 py-1.5 font-semibold">Area</th>
                    <th className="px-2.5 py-1.5 text-right font-semibold">Bills (1 year)</th>
                    <th className="px-2.5 py-1.5 text-right font-semibold">Total sales</th>
                    <th className="px-2.5 py-1.5 font-semibold">Last bill</th>
                  </tr>
                </thead>
                <tbody>
                  {members.slice(0, shown).map((m) => (
                    <tr key={m.customerId} className="border-t border-slate-200">
                      <td className="border-r border-slate-200 px-2.5 py-1.5">
                        <button
                          type="button"
                          className="text-left font-semibold text-teal-700 hover:underline"
                          onClick={() => onOpenCustomer({ id: m.customerId, name: m.name })}
                        >
                          {m.name}
                        </button>
                      </td>
                      <td className="border-r border-slate-200 px-2.5 py-1.5 tabular-nums">{m.phone ?? "—"}</td>
                      <td className="border-r border-slate-200 px-2.5 py-1.5">{m.area ?? "—"}</td>
                      <td className="border-r border-slate-200 px-2.5 py-1.5 text-right tabular-nums">{m.bills12m}</td>
                      <td className="border-r border-slate-200 px-2.5 py-1.5 text-right font-semibold tabular-nums">
                        ₹{Math.round(m.salesAll).toLocaleString("en-IN")}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5">
                        {m.lastDay ? format(parseISO(m.lastDay), "d MMM yyyy") : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {members.length > shown ? (
                <Button type="button" variant="ghost" className="w-full" onClick={() => setShown((n) => n + PAGE)}>
                  Show more ({(members.length - shown).toLocaleString("en-IN")} left)
                </Button>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-slate-500">
                {contacts.length.toLocaleString("en-IN")} have a valid mobile number.
                {canWhatsApp ? " Nothing is sent until you press Send on the next page." : ""}
              </p>
              {canWhatsApp ? (
                <Button
                  type="button"
                  className="bg-green-600 text-white hover:bg-green-700"
                  disabled={contacts.length === 0}
                  onClick={() => orgNavigate("/bulk-whatsapp", { state: { bulkWhatsAppContacts: contacts } })}
                >
                  <MessageCircle className="mr-1.5 h-4 w-4" /> Open in Bulk WhatsApp
                </Button>
              ) : null}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
