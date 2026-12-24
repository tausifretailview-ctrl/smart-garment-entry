import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { forEachBackupPage, GzipBackupJsonWriter } from "../_shared/backupFetch.ts";
import { isInternalDispatch, isServiceRoleRequest } from "../_shared/internalDispatch.ts";
import { purgeOldWappConnectPdfs } from "../_shared/wappConnectPdfCleanup.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Minimum retention we will ever act on. A caller-supplied 0 or negative value would put
// the purge cutoff at (or after) "now", deleting every backup the org has ever taken.
export const MIN_RETENTION_DAYS = 3;
export const MAX_RETENTION_DAYS = 3650;

/** Clamp an untrusted retention value into a safe range. Returns null if not a number. */
export function clampRetentionDays(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(MAX_RETENTION_DAYS, Math.max(MIN_RETENTION_DAYS, Math.floor(value)));
}

// Purge backup files in storage and backup_logs older than retentionDays for one org.
// Caps at 1000 files per run for safety. Returns counts.
async function purgeOldBackups(
  supabase: any,
  organizationId: string,
  retentionDays: number,
): Promise<{ files_deleted: number; logs_deleted: number }> {
  let filesDeleted = 0;
  let logsDeleted = 0;

  // Defence in depth: never purge on a nonsensical retention window, whatever the caller said.
  if (!Number.isFinite(retentionDays) || retentionDays < MIN_RETENTION_DAYS) {
    console.error(
      `Refusing to purge for ${organizationId}: retentionDays=${retentionDays} below floor ${MIN_RETENTION_DAYS}`,
    );
    return { files_deleted: 0, logs_deleted: 0 };
  }

  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);

  try {
    // List files in {orgId}/ folder (cap 1000)
    const { data: files, error: listErr } = await supabase.storage
      .from('organization-backups')
      .list(organizationId, { limit: 1000, sortBy: { column: 'created_at', order: 'asc' } });

    if (listErr) {
      console.error(`Purge list failed for ${organizationId}:`, listErr.message);
    } else if (files?.length) {
      const toDelete = files
        .filter((f: any) => f.created_at && new Date(f.created_at) < cutoff)
        .map((f: any) => `${organizationId}/${f.name}`);

      if (toDelete.length) {
        const { error: delErr } = await supabase.storage
          .from('organization-backups')
          .remove(toDelete);
        if (delErr) {
          console.error(`Purge delete failed for ${organizationId}:`, delErr.message);
        } else {
          filesDeleted = toDelete.length;
          console.log(`Purged ${filesDeleted} old backup files for org ${organizationId}`);
        }
      }
    }
  } catch (err) {
    console.error(`Purge storage error for ${organizationId}:`, err);
  }

  try {
    // Purge backup_logs via RPC helper (created in migration)
    const { data, error } = await supabase.rpc('purge_old_backup_logs' as any, {
      p_org_id: organizationId,
      p_days: retentionDays,
    } as any);
    if (error) {
      console.error(`Purge logs RPC failed for ${organizationId}:`, error.message);
    } else {
      logsDeleted = (data as number) || 0;
      if (logsDeleted > 0) console.log(`Purged ${logsDeleted} old backup_log rows for org ${organizationId}`);
    }
  } catch (err) {
    console.error(`Purge logs error for ${organizationId}:`, err);
  }

  return { files_deleted: filesDeleted, logs_deleted: logsDeleted };
}

async function markBackupFailed(
  supabase: any,
  backupLogId: string,
  organizationId: string,
  errorMessage: string,
): Promise<void> {
  await supabase.from('backup_logs').update({
    status: 'failed',
    error_message: errorMessage,
    completed_at: new Date().toISOString(),
  }).eq('id', backupLogId);

  await supabase.from('app_error_logs').insert({
    organization_id: organizationId,
    operation: 'auto_backup',
    error_message: errorMessage,
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  let backupLogId: string | null = null;
  // deno-lint-ignore no-explicit-any
  let supabase: any = null;
  let organizationId: string | null = null;

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const body = await req.json();
    const parsed = body as {
      organizationId: string;
      backupType?: string;
      retentionDays?: number;
    };
    organizationId = parsed.organizationId;
    const backupType = parsed.backupType ?? 'automatic';
    const bodyRetention = parsed.retentionDays;

    // SECURITY: identify the caller from HEADERS before opening a service-role client.
    // Internal = shared dispatch secret OR service_role bearer (scheduled-backup fan-out).
    // Never trust a body flag — that previously bypassed membership and admin checks.
    const internalDispatch = isInternalDispatch(req) || isServiceRoleRequest(req);

    if (!organizationId) throw new Error('Organization ID is required');

    // Auth: either internal dispatcher or end-user with org membership.
    // Identify the user (anon client + getUser) before opening the service-role client.
    if (!internalDispatch) {
      const authHeader = req.headers.get('Authorization');
      if (!authHeader) throw new Error('Missing authorization header');

      const userClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
        global: { headers: { Authorization: authHeader } }
      });
      const { data: { user }, error: authError } = await userClient.auth.getUser();
      if (authError || !user) throw new Error('Unauthorized');

      supabase = createClient(supabaseUrl, supabaseServiceKey);

      // Review B25: admin of THIS organization. The old has_role('admin') check was global, so an
      // admin of any shop who was only a user here could start (and trim) this shop's backups.
      const { data: membership, error: membershipError } = await supabase
        .from('organization_members')
        .select('role')
        .eq('organization_id', organizationId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (membershipError) throw new Error('Could not verify organization access');
      if (!membership) throw new Error('User does not belong to this organization');
      if ((membership as { role?: string }).role !== 'admin') {
        return new Response(
          JSON.stringify({ error: 'Only organization admins can trigger a backup' }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
    } else {
      supabase = createClient(supabaseUrl, supabaseServiceKey);
    }

    // Resolve retention days (prefer body, else read from settings). Always clamp so
    // a 0/"delete immediately" value cannot wipe every backup the org has.
    let retentionDays = clampRetentionDays(bodyRetention);
    if (retentionDays === null) {
      const { data: s } = await supabase
        .from('settings')
        .select('backup_retention_days')
        .eq('organization_id', organizationId)
        .single();
      retentionDays = clampRetentionDays((s as any)?.backup_retention_days) ?? 3;
    }

    // Get org name
    const { data: org } = await supabase
      .from('organizations')
      .select('name')
      .eq('id', organizationId)
      .single();
    const orgName = (org as any)?.name || 'Organization';

    // Create backup log
    const { data: backupLog, error: logError } = await supabase
      .from('backup_logs')
      .insert({
        organization_id: organizationId,
        backup_type: backupType,
        status: 'in_progress',
      })
      .select()
      .single();
    if (logError) throw new Error('Failed to create backup log');
    backupLogId = (backupLog as { id: string }).id;

    console.log('Starting cloud backup for organization:', organizationId);

    const orgScopedTables = [
      'customers', 'suppliers', 'products', 'product_variants',
      'sales', 'sale_returns', 'purchase_bills', 'purchase_returns',
      'quotations', 'sale_orders', 'credit_notes', 'voucher_entries',
      'account_ledgers', 'employees', 'settings',
    ];

    const lineItemTables: Record<string, { parent: string; foreignKey: string }> = {
      'sale_items': { parent: 'sales', foreignKey: 'sale_id' },
      'sale_return_items': { parent: 'sale_returns', foreignKey: 'return_id' },
      'purchase_items': { parent: 'purchase_bills', foreignKey: 'bill_id' },
      'purchase_return_items': { parent: 'purchase_returns', foreignKey: 'return_id' },
      'quotation_items': { parent: 'quotations', foreignKey: 'quotation_id' },
      'sale_order_items': { parent: 'sale_orders', foreignKey: 'order_id' },
    };

    // Stream each table page by page into a gzip file. The old code gathered every table,
    // then built one pretty-printed JSON string and a byte copy of it: for big shops that
    // passed the function's memory/CPU limit (HTTP 546 WORKER_RESOURCE_LIMIT) and the night's
    // backup was lost. Only parent ids are kept between tables (needed for the line items).
    const recordsCounts: Record<string, number> = {};
    const parentTables = new Set(Object.values(lineItemTables).map((c) => c.parent));
    const parentIds: Record<string, string[]> = {};
    const out = new GzipBackupJsonWriter();
    await out.begin();

    const failBackup = async (errorMessage: string) => {
      await markBackupFailed(supabase, backupLogId!, organizationId!, errorMessage);
      return new Response(
        JSON.stringify({ success: false, error: errorMessage }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    };

    for (const table of orgScopedTables) {
      const ids: string[] | null = parentTables.has(table) ? [] : null;
      await out.startTable(table);
      const { count, error: fetchError } = await forEachBackupPage(
        supabase,
        table,
        { column: 'organization_id', value: organizationId },
        async (page) => {
          if (ids) for (const row of page) ids.push(String(row.id));
          await out.writeRows(page);
        },
      );
      await out.endTable();
      if (fetchError) return await failBackup(`table ${table}: ${fetchError}`);
      if (ids) parentIds[table] = ids;
      recordsCounts[table] = count;
    }

    for (const [table, config] of Object.entries(lineItemTables)) {
      const ids = parentIds[config.parent] ?? [];
      await out.startTable(table);
      let count = 0;
      if (ids.length) {
        const result = await forEachBackupPage(
          supabase,
          table,
          { column: config.foreignKey, inValues: ids },
          (page) => out.writeRows(page),
        );
        if (result.error) {
          await out.endTable();
          return await failBackup(`table ${table}: ${result.error}`);
        }
        count = result.count;
      }
      await out.endTable();
      recordsCounts[table] = count;
    }

    const allTables = [...orgScopedTables, ...Object.keys(lineItemTables)];

    const { bytes: backupBytes, rawBytes } = await out.finish({
      organization_id: organizationId,
      organization_name: orgName,
      backup_date: new Date().toISOString(),
      backup_type: backupType,
      tables_included: allTables,
      records_count: recordsCounts,
      format: 'json-gzip',
    });

    const fileSize = backupBytes.length;
    const today = new Date().toISOString().split('T')[0];
    const storagePath = `${organizationId}/${today}.json.gz`;
    console.log(`Backup for ${organizationId}: ${rawBytes} bytes JSON, ${fileSize} bytes gzip`);

    const { error: uploadError } = await supabase.storage
      .from('organization-backups')
      .upload(storagePath, backupBytes, {
        contentType: 'application/gzip',
        upsert: true,
      });

    if (uploadError) {
      console.error('Storage upload failed:', uploadError);
      await markBackupFailed(
        supabase,
        backupLogId,
        organizationId,
        `Storage upload failed: ${uploadError.message}`,
      );
      throw new Error(`Storage upload failed: ${uploadError.message}`);
    }

    const fileName = `${orgName.replace(/[^a-zA-Z0-9]/g, '_')}_backup_${today}.json`;

    await supabase.from('backup_logs').update({
      status: 'completed',
      file_name: fileName,
      storage_path: storagePath,
      file_size: fileSize,
      tables_included: allTables,
      records_count: recordsCounts,
      completed_at: new Date().toISOString(),
    }).eq('id', backupLogId);

    await supabase.from('settings').update({
      last_auto_backup_at: new Date().toISOString(),
    }).eq('organization_id', organizationId);

    // Retention purge (per-org, honors backup_retention_days)
    const purgeResult = await purgeOldBackups(supabase, organizationId, retentionDays ?? 3);

    // Old WhatsApp (WappConnect) invoice PDF copies: only needed while the gateway sends them.
    const pdfPurge = await purgeOldWappConnectPdfs(supabase, organizationId);
    if (pdfPurge.error) {
      console.error(`WappConnect PDF purge for ${organizationId}: ${pdfPurge.error}`);
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Cloud backup completed',
        file_name: fileName,
        storage_path: storagePath,
        file_size: fileSize,
        records_count: recordsCounts,
        retention_days: retentionDays,
        purged: purgeResult,
        wappconnect_pdfs_deleted: pdfPurge.files_deleted,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error: unknown) {
    console.error('Auto-backup error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Backup failed';

    if (backupLogId && supabase && organizationId) {
      try {
        await supabase.from('backup_logs').update({
          status: 'failed',
          error_message: errorMessage,
          completed_at: new Date().toISOString(),
        }).eq('id', backupLogId);
      } catch (logErr) {
        console.error('Failed to update backup_logs on error:', logErr);
      }
    }

    return new Response(
      JSON.stringify({ success: false, error: errorMessage }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
