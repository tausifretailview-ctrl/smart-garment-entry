import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, CheckCircle2, Copy, Loader2, Save, XCircle } from "lucide-react";
import { toast } from "sonner";
import { callOfficial } from "@/components/bulk-whatsapp/official/officialApi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";

const SETTING_KEY = "official_whatsapp";
const WEBHOOK_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/whatsapp-official`;

interface Saved {
  app_id?: string;
  config_id?: string;
  verify_token?: string;
  live?: boolean;
  test_org_ids?: string[];
}
interface PlatformStatus {
  secretSet: boolean;
  sqlReady: boolean;
  app: { ok: boolean; text: string } | null;
  shops: {
    organization_id: string;
    shop: string;
    display_phone_number: string | null;
    verified_name: string | null;
    messaging_limit: string | null;
    quality_rating: string | null;
    status: string;
    status_note: string | null;
    first_delivered_at: string | null;
  }[];
}

/**
 * Platform Admin > WhatsApp API: Ezzy's Meta app for "Connect official WhatsApp API" on the Bulk WhatsApp
 * page. The app secret is a function secret (META_APP_SECRET) and never comes to the browser.
 */
export function PlatformOfficialWhatsApp({ organizations }: { organizations: { id: string; name: string }[] }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Required<Saved>>({ app_id: "", config_id: "", verify_token: "", live: false, test_org_ids: [] });
  const [saving, setSaving] = useState(false);
  const settings = useQuery({
    queryKey: ["platform-official-whatsapp"],
    queryFn: async () => {
      const { data, error } = await supabase.from("platform_settings").select("setting_value").eq("setting_key", SETTING_KEY).maybeSingle();
      if (error) throw error;
      return data ? ((data.setting_value ?? {}) as Saved) : null;
    },
  });
  const status = useQuery({
    queryKey: ["platform-official-whatsapp-status"],
    queryFn: () => callOfficial<PlatformStatus>(null, "platform-status"),
    retry: false,
  });
  useEffect(() => {
    if (!settings.data) return;
    setForm({
      app_id: settings.data.app_id ?? "",
      config_id: settings.data.config_id ?? "",
      verify_token: settings.data.verify_token || crypto.randomUUID().replace(/-/g, ""),
      live: settings.data.live === true,
      test_org_ids: settings.data.test_org_ids ?? [],
    });
  }, [settings.data]);

  const save = async () => {
    setSaving(true);
    try {
      const { data, error } = await supabase
        .from("platform_settings")
        .update({ setting_value: { ...form, app_id: form.app_id.trim(), config_id: form.config_id.trim() } })
        .eq("setting_key", SETTING_KEY)
        .select("setting_key");
      if (error) throw error;
      if (!data?.length) throw new Error("Run SQL 238 first");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["platform-official-whatsapp"] }),
        queryClient.invalidateQueries({ queryKey: ["platform-official-whatsapp-status"] }),
      ]);
      toast.success("Saved");
    } catch (e) {
      toast.error((e as Error).message || "Could not save");
    } finally {
      setSaving(false);
    }
  };
  const copy = (text: string) =>
    navigator.clipboard.writeText(text).then(
      () => toast.success("Copied"),
      () => toast.error("Could not copy. Select the text and copy it"),
    );

  const s = status.data;
  const checks: { ok: boolean; label: string; help: string }[] = [
    { ok: settings.data !== null && s?.sqlReady !== false, label: "SQL 238", help: "Run the SQL file from the update" },
    { ok: Boolean(s), label: "Server function", help: "whatsapp-official is not live yet" },
    { ok: Boolean(s?.secretSet), label: "App secret", help: "Add META_APP_SECRET to the function secrets" },
    { ok: Boolean(s?.app?.ok), label: s?.app?.ok ? `Meta app: ${s.app.text}` : "Meta app", help: s?.app?.text || "Fill App ID and save" },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BadgeCheck className="h-5 w-5 text-emerald-600" /> Official WhatsApp API sign-up for shops
        </CardTitle>
        <CardDescription>
          Shops connect their own number on Bulk WhatsApp and bulk.ezzyerp.in. Fill this once from your app at developers.facebook.com.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {checks.map((c) => (
            <Badge key={c.label} variant="outline" className={c.ok ? "border-emerald-300 text-emerald-700" : "border-amber-300 text-amber-800"} title={c.ok ? undefined : c.help}>
              {status.isLoading ? (
                <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
              ) : c.ok ? (
                <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
              ) : (
                <XCircle className="mr-1 h-3.5 w-3.5" />
              )}
              {c.label}
              {!c.ok && !status.isLoading ? `: ${c.help}` : ""}
            </Badge>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="meta-app-id">App ID</Label>
            <Input id="meta-app-id" inputMode="numeric" value={form.app_id} onChange={(e) => setForm({ ...form, app_id: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="meta-config-id">Configuration ID (Facebook Login for Business)</Label>
            <Input id="meta-config-id" inputMode="numeric" value={form.config_id} onChange={(e) => setForm({ ...form, config_id: e.target.value })} />
          </div>
          {[
            { label: "Webhook: Callback URL", value: WEBHOOK_URL },
            { label: "Webhook: Verify token (save before you use it)", value: form.verify_token },
          ].map((f) => (
            <div key={f.label} className="space-y-1">
              <Label>{f.label}</Label>
              <div className="flex gap-1">
                <Input readOnly value={f.value} className="no-uppercase bg-muted text-xs" aria-label={f.label} />
                <Button type="button" size="icon" variant="outline" className="h-8 w-8 shrink-0" title="Copy" onClick={() => void copy(f.value)}>
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="official-test-shop">Test shops (see it before it is open to all)</Label>
          <div className="flex flex-wrap items-center gap-1.5">
            {form.test_org_ids.map((id) => (
              <Badge key={id} variant="secondary">
                {organizations.find((o) => o.id === id)?.name ?? id.slice(0, 8)}
                <button type="button" className="ml-1.5 text-muted-foreground hover:text-destructive" title="Remove" onClick={() => setForm({ ...form, test_org_ids: form.test_org_ids.filter((x) => x !== id) })}>
                  ×
                </button>
              </Badge>
            ))}
            <select
              id="official-test-shop"
              value=""
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
              onChange={(e) => e.target.value && setForm({ ...form, test_org_ids: [...form.test_org_ids, e.target.value] })}
            >
              <option value="">Add a shop…</option>
              {organizations.filter((o) => !form.test_org_ids.includes(o.id)).map((o) => (
                <option key={o.id} value={o.id}>{o.name}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={form.live} onCheckedChange={(live) => setForm({ ...form, live })} aria-label="Open to all shops" />
            Open to all shops with Bulk WhatsApp (after Meta approves the app)
          </label>
          <Button type="button" disabled={saving || settings.isLoading} onClick={() => void save()}>
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />} Save
          </Button>
        </div>
        {s && s.shops.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Shop</TableHead>
                <TableHead>Number</TableHead>
                <TableHead>Daily limit</TableHead>
                <TableHead>Quality</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {s.shops.map((x) => (
                <TableRow key={x.organization_id}>
                  <TableCell className="font-medium">{x.shop}</TableCell>
                  <TableCell className="tabular-nums">{x.display_phone_number} {x.verified_name ? `(${x.verified_name})` : ""}</TableCell>
                  <TableCell>{x.messaging_limit?.replace("TIER_", "") ?? "250"}</TableCell>
                  <TableCell>{x.quality_rating ?? "-"}</TableCell>
                  <TableCell>{x.status === "connected" ? (x.first_delivered_at ? "Sending" : "Connected") : (x.status_note ?? "Disconnected")}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
