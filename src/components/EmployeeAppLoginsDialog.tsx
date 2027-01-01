import { useMemo, useState } from "react";
import type * as XLSXType from "xlsx";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Copy, Download, KeyRound, Lock, MessageCircle, Search, Wand2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { whatsappShareUrl } from "@/lib/storefrontShare";
import { cn } from "@/lib/utils";
import { FIELD_SALES_PASSWORD_MIN } from "@/lib/fieldSalesLogin";
import {
  APP_LABELS,
  appLoginDetailsText,
  buildAppLoginRows,
  filterAppLoginRows,
  generateEasyPassword,
  type AppKey,
  type AppLoginEmployee,
  type AppLoginRow,
  type AppLoginUser,
} from "@/lib/employeeAppLogins";

let xlsxModulePromise: Promise<typeof XLSXType> | null = null;
const loadXlsx = (): Promise<typeof XLSXType> => (xlsxModulePromise ??= import("xlsx"));

const APP_COLOURS: Record<AppKey, string> = {
  field_sales: "bg-green-600",
  dispatch: "bg-emerald-700",
  leads: "bg-violet-700",
  production: "bg-teal-700",
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employees: readonly AppLoginEmployee[];
  users: readonly AppLoginUser[];
  usersLoading: boolean;
  includeProduction: boolean;
  organizationId?: string;
  orgSlug?: string | null;
  shopName?: string | null;
  links: Partial<Record<AppKey, string>>;
};

/**
 * Every employee app login of the shop in one window: name, login (mobile), apps, phones allowed.
 * Passwords can't be shown (the sign-in service keeps only a one-way lock); "New password" sets
 * one and shows it once, with Copy / WhatsApp to send it to the employee.
 */
export function EmployeeAppLoginsDialog({
  open,
  onOpenChange,
  employees,
  users,
  usersLoading,
  includeProduction,
  organizationId,
  orgSlug,
  shopName,
  links,
}: Props) {
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [app, setApp] = useState<AppKey | "all">("all");
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  /** Password just set, per employee, shown until the window closes. Never saved anywhere. */
  const [justSet, setJustSet] = useState<Record<string, string>>({});

  const rows = useMemo(
    () => buildAppLoginRows(employees, users, { includeProduction, orgSlug }),
    [employees, users, includeProduction, orgSlug],
  );
  const shown = useMemo(() => filterAppLoginRows(rows, app, search), [rows, app, search]);
  const appsInUse = useMemo(
    () => (["field_sales", "dispatch", "leads", "production"] as AppKey[]).filter((k) => rows.some((r) => r.apps.includes(k))),
    [rows],
  );

  const close = (o: boolean) => {
    if (!o) {
      setResetFor(null);
      setPassword("");
      setJustSet({});
    }
    onOpenChange(o);
  };

  const detailsText = (r: AppLoginRow, pw: string) =>
    appLoginDetailsText({
      employeeName: r.name,
      shopName: shopName || "",
      loginId: r.loginId,
      password: pw,
      apps: r.apps,
      links,
    });

  const copy = async (text: string, title: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title });
    } catch {
      toast({ title: "Could not copy", description: text });
    }
  };

  const savePassword = async (r: AppLoginRow) => {
    if (!r.userId || !organizationId) return;
    const pw = password.trim();
    if (pw.length < FIELD_SALES_PASSWORD_MIN) {
      toast({ title: `Password needs at least ${FIELD_SALES_PASSWORD_MIN} characters`, variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-reset-user-password", {
        body: { target_user_id: r.userId, new_password: pw, organization_id: organizationId },
      });
      if (error) {
        let msg = error.message;
        try {
          const body = await (error as { context?: Response }).context?.json?.();
          if (body?.error) msg = body.error;
        } catch {
          /* keep the first message */
        }
        throw new Error(msg);
      }
      if ((data as { error?: string } | null)?.error) throw new Error((data as { error: string }).error);
      setJustSet((m) => ({ ...m, [r.employeeId]: pw }));
      setResetFor(null);
      setPassword("");
      toast({ title: "New password set", description: `${r.name} logs in with ${r.loginId} and the new password.` });
    } catch (err) {
      toast({
        title: "Password not changed",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const exportExcel = async () => {
    const XLSX = await loadXlsx();
    const data = shown.map((r, i) => ({
      "#": i + 1,
      Employee: r.name,
      Designation: r.designation,
      "Login (mobile / email)": r.loginId || "Not linked",
      Apps: r.apps.map((a) => APP_LABELS[a]).join(", "),
      "Phones allowed": r.phonesAllowed ?? "",
      Status: r.status,
      "App links": r.apps.map((a) => links[a]).filter(Boolean).join("  "),
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "App Logins");
    XLSX.writeFile(wb, `${(shopName || "Shop").replace(/[^\w -]+/g, "")} App Logins.xlsx`);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="w-[96vw] sm:max-w-6xl max-h-[92dvh] overflow-hidden flex flex-col gap-3 p-5">
        <DialogHeader>
          <DialogTitle className="text-xl flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-blue-600" />
            Employee App Logins
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-sm font-semibold text-slate-600">
              {shown.length === rows.length ? `${rows.length} logins` : `${shown.length} of ${rows.length}`}
            </span>
          </DialogTitle>
        </DialogHeader>

        <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Passwords are saved locked (one-way), so no one can see an old password, not the owner and not Ezzy. If an
            employee forgot it, tap <b>New password</b>, then send the new login details on WhatsApp.
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-72 max-w-full">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search name, mobile…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 pl-9 text-[15px]"
            />
          </div>
          {(["all", ...appsInUse] as const).map((k) => (
            <Button
              key={k}
              type="button"
              size="sm"
              variant={app === k ? "default" : "outline"}
              className="h-9"
              onClick={() => setApp(k)}
            >
              {k === "all" ? "All apps" : APP_LABELS[k]}
              <span className="ml-1.5 tabular-nums opacity-80">
                {k === "all" ? rows.length : rows.filter((r) => r.apps.includes(k)).length}
              </span>
            </Button>
          ))}
          <Button type="button" size="sm" variant="outline" className="ml-auto h-9 gap-1.5" onClick={() => void exportExcel()} disabled={shown.length === 0}>
            <Download className="h-4 w-4" />
            Excel
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto rounded-md border border-slate-300">
          <table className="w-full border-collapse text-[15px]">
            <thead className="sticky top-0 z-10 bg-slate-800 text-white">
              <tr>
                <th className="w-10 px-2 py-2 text-left font-semibold">#</th>
                <th className="px-2 py-2 text-left font-semibold">Employee</th>
                <th className="px-2 py-2 text-left font-semibold">Login (mobile)</th>
                <th className="px-2 py-2 text-left font-semibold">Apps</th>
                <th className="px-2 py-2 text-center font-semibold">Phones</th>
                <th className="px-2 py-2 text-left font-semibold">Status</th>
                <th className="px-2 py-2 text-left font-semibold">Password</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">
                    {rows.length === 0 ? "No employee has an app login yet." : "No login matches."}
                  </td>
                </tr>
              ) : (
                shown.map((r, i) => {
                  const pw = justSet[r.employeeId];
                  return (
                    <tr key={r.employeeId} className="border-t border-slate-200 align-top odd:bg-white even:bg-slate-50">
                      <td className="px-2 py-2 tabular-nums text-slate-500">{i + 1}</td>
                      <td className="px-2 py-2">
                        <div className="font-semibold text-slate-900">{r.name}</div>
                        {r.designation ? <div className="text-sm text-slate-500">{r.designation}</div> : null}
                      </td>
                      <td className="px-2 py-2">
                        {r.loginId ? (
                          <span className="font-mono font-semibold tabular-nums">{r.loginId}</span>
                        ) : r.userId && usersLoading ? (
                          <span className="text-slate-400">Loading…</span>
                        ) : (
                          <Badge variant="outline" className="border-amber-500 text-amber-700">Not linked</Badge>
                        )}
                        {r.otherShopLogin ? <div className="text-xs text-slate-500">Login of another shop (same staff)</div> : null}
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex flex-wrap gap-1">
                          {r.apps.length === 0 ? (
                            <span className="text-sm text-slate-400">No app</span>
                          ) : (
                            r.apps.map((a) => (
                              <Badge key={a} className={cn("text-xs text-white", APP_COLOURS[a])}>{APP_LABELS[a]}</Badge>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="px-2 py-2 text-center tabular-nums">{r.phonesAllowed ?? "-"}</td>
                      <td className="px-2 py-2">
                        <Badge variant={r.status === "active" ? "default" : "secondary"}>{r.status}</Badge>
                      </td>
                      <td className="px-2 py-2 min-w-[260px]">
                        {!r.userId ? (
                          <span className="text-sm text-slate-400">No login</span>
                        ) : resetFor === r.employeeId ? (
                          <div className="flex flex-wrap items-center gap-1">
                            <Input
                              autoFocus
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") void savePassword(r);
                                if (e.key === "Escape") { e.stopPropagation(); setResetFor(null); }
                              }}
                              placeholder={`New password (min ${FIELD_SALES_PASSWORD_MIN})`}
                              autoComplete="new-password"
                              className="h-8 w-40 font-mono"
                            />
                            <Button type="button" size="icon" variant="ghost" className="h-8 w-8" title="Make an easy password"
                              onClick={() => setPassword(generateEasyPassword())}>
                              <Wand2 className="h-4 w-4" />
                            </Button>
                            <Button type="button" size="sm" className="h-8" disabled={saving} onClick={() => void savePassword(r)}>
                              {saving ? "Saving…" : "Save"}
                            </Button>
                            <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => setResetFor(null)}>
                              Cancel
                            </Button>
                          </div>
                        ) : pw ? (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="rounded bg-green-100 px-2 py-0.5 font-mono font-semibold text-green-800">{pw}</span>
                            <Button type="button" size="icon" variant="ghost" className="h-8 w-8" title="Copy login details"
                              onClick={() => void copy(detailsText(r, pw), "Login details copied")}>
                              <Copy className="h-4 w-4" />
                            </Button>
                            <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-green-600" title="Send login details on WhatsApp"
                              onClick={() => window.open(whatsappShareUrl(detailsText(r, pw), r.phone), "_blank", "noopener,noreferrer")}>
                              <MessageCircle className="h-4 w-4" />
                            </Button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-slate-400" title="Saved locked, can't be shown">••••••</span>
                            <Button type="button" size="sm" variant="outline" className="h-8 gap-1"
                              onClick={() => { setResetFor(r.employeeId); setPassword(generateEasyPassword()); }}>
                              <KeyRound className="h-3.5 w-3.5" />
                              New password
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </DialogContent>
    </Dialog>
  );
}
