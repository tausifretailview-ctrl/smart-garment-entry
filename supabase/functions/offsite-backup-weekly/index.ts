// Weekly offsite copy: takes each shop's latest completed nightly backup file from the
// `organization-backups` bucket and copies it to a Cloudflare R2 bucket (another company),
// so the backups survive even if this cloud project or its account is lost.
//
// Runs from pg_cron every Sunday (dispatch_weekly_offsite_backup, SQL 216) with a one-time
// ticket, or by hand with the dispatch secret / service_role key. Each run is written to
// public.offsite_backup_runs.
//
// Secrets (Lovable → Cloud → Secrets): R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY,
// R2_BUCKET. The R2 API token only needs "Object Read & Write" on that one bucket.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";
import {
  isInternalDispatch,
  isServiceRoleRequest,
  parseDispatchTicketFromBody,
  parseDispatchTicketHeader,
} from "../_shared/internalDispatch.ts";
import {
  isRecentBackup,
  offsiteObjectKey,
  r2ObjectUrl,
  readR2Config,
} from "../_shared/offsiteBackup.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Wall-clock limit is 400 s on paid plans; stop starting new copies well before it.
const SOFT_DEADLINE_MS = 330_000;

// deno-lint-ignore no-explicit-any
type ServiceClient = any;

async function authorize(req: Request, supabaseUrl: string, serviceKey: string): Promise<boolean> {
  if (isInternalDispatch(req) || isServiceRoleRequest(req)) return true;
  let ticket = parseDispatchTicketHeader(req);
  if (!ticket) {
    try {
      ticket = parseDispatchTicketFromBody(await req.clone().json());
    } catch {
      ticket = null;
    }
  }
  if (!ticket) return false;
  const supabase = createClient(supabaseUrl, serviceKey);
  const { data, error } = await supabase.rpc("consume_backup_dispatch_ticket", {
    p_id: ticket.id,
    p_token: ticket.token,
  });
  if (error) {
    console.error("consume_backup_dispatch_ticket failed:", error.message);
    return false;
  }
  return data === true;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function finishRun(
  supabase: ServiceClient,
  runId: string | null,
  fields: Record<string, unknown>,
): Promise<void> {
  if (!runId) return;
  const { error } = await supabase
    .from("offsite_backup_runs")
    .update({ ...fields, finished_at: new Date().toISOString() })
    .eq("id", runId);
  if (error) console.error("offsite_backup_runs update failed:", error.message);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  if (!(await authorize(req, supabaseUrl, serviceKey))) {
    return json({ error: "Forbidden" }, 403);
  }

  const startedMs = Date.now();
  const supabase = createClient(supabaseUrl, serviceKey);
  const { data: run } = await supabase
    .from("offsite_backup_runs")
    .insert({ status: "running" })
    .select("id")
    .single();
  const runId: string | null = (run as { id?: string } | null)?.id ?? null;

  const { config, missing } = readR2Config((n) => Deno.env.get(n));
  if (!config) {
    const message = `R2 secrets not set: ${missing.join(", ")}`;
    console.error(message);
    await finishRun(supabase, runId, { status: "failed", error_message: message });
    return json({ success: false, error: message }, 500);
  }

  const r2 = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: "s3",
    region: "auto",
  });

  try {
    const { data: orgs, error: orgsError } = await supabase
      .from("organizations")
      .select("id, name, is_suspended")
      .order("name", { ascending: true });
    if (orgsError) throw new Error(`organizations: ${orgsError.message}`);

    const now = new Date();
    const runDate = now.toISOString().slice(0, 10);
    const copied: { shop: string; key: string; bytes: number }[] = [];
    const failed: { shop: string; error: string }[] = [];
    const noRecentBackup: string[] = [];
    const deferred: string[] = [];
    let totalBytes = 0;

    for (const org of (orgs ?? []) as { id: string; name: string | null; is_suspended: boolean | null }[]) {
      if (org.is_suspended) continue;
      const shop = org.name || org.id;

      if (Date.now() - startedMs > SOFT_DEADLINE_MS) {
        deferred.push(shop);
        continue;
      }

      const { data: log, error: logError } = await supabase
        .from("backup_logs")
        .select("storage_path, completed_at")
        .eq("organization_id", org.id)
        .eq("status", "completed")
        .not("storage_path", "is", null)
        .order("completed_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (logError) {
        failed.push({ shop, error: `backup_logs: ${logError.message}` });
        continue;
      }
      const latest = log as { storage_path: string; completed_at: string } | null;
      if (!latest || !isRecentBackup(latest.completed_at, now)) {
        noRecentBackup.push(shop);
        continue;
      }

      try {
        const { data: file, error: dlError } = await supabase.storage
          .from("organization-backups")
          .download(latest.storage_path);
        if (dlError || !file) throw new Error(`download: ${dlError?.message ?? "empty file"}`);

        const key = offsiteObjectKey({
          runDate,
          orgId: org.id,
          orgName: org.name,
          storagePath: latest.storage_path,
        });
        const body = new Uint8Array(await file.arrayBuffer());
        const res = await r2.fetch(r2ObjectUrl(config, key), {
          method: "PUT",
          body,
          headers: {
            "Content-Type": latest.storage_path.endsWith(".gz") ? "application/gzip" : "application/json",
            // Skip hashing the whole file for the signature (R2 still checks the upload).
            "X-Amz-Content-Sha256": "UNSIGNED-PAYLOAD",
            "x-amz-meta-shop": encodeURIComponent(shop).slice(0, 200),
            "x-amz-meta-backup-completed-at": latest.completed_at,
          },
        });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          throw new Error(`R2 HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ""}`);
        }
        copied.push({ shop, key, bytes: body.length });
        totalBytes += body.length;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`Offsite copy failed for ${shop}:`, message);
        failed.push({ shop, error: message.slice(0, 300) });
      }
    }

    const status = failed.length || deferred.length ? "partial" : "completed";
    await finishRun(supabase, runId, {
      status,
      shops_copied: copied.length,
      shops_failed: failed.length,
      total_bytes: totalBytes,
      details: { failed, no_recent_backup: noRecentBackup, deferred, folder: `weekly/${runDate}/` },
    });
    console.log(
      `Offsite weekly copy ${status}: ${copied.length} copied, ${failed.length} failed, ` +
        `${noRecentBackup.length} without recent backup, ${deferred.length} deferred`,
    );
    return json({
      success: true,
      status,
      copied: copied.length,
      failed,
      no_recent_backup: noRecentBackup,
      deferred,
      total_bytes: totalBytes,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("Offsite weekly copy error:", message);
    await finishRun(supabase, runId, { status: "failed", error_message: message });
    return json({ success: false, error: message }, 500);
  }
});
