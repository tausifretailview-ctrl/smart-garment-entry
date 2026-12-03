import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

// Dec 2026 security audit. Each test names one hole that was closed; do not loosen one
// without reading the note next to the code it guards.
describe("security audit guards: database", () => {
  const sql = read("supabase/migrations/20270730120000_security_audit_fixes.sql");

  it("platform_assign_user_to_org trusts p_caller_id only from the server", () => {
    expect(sql).toContain("p_caller_id IS DISTINCT FROM auth.uid()");
    expect(sql).toMatch(/IF NOT v_from_server\s+AND \(auth\.uid\(\) IS NULL OR p_caller_id IS DISTINCT FROM auth\.uid\(\)\) THEN\s+RAISE EXCEPTION/);
    expect(sql).toMatch(
      /REVOKE ALL ON FUNCTION public\.platform_assign_user_to_org\(text, uuid, app_role, uuid\)\s+FROM PUBLIC, anon, authenticated;/,
    );
    // Same lookup as before (see newOrgLogin.guard.test.ts).
    expect(sql).toContain("WHERE lower(email) = lower(trim(p_user_email))");
  });

  it("all-shop maintenance jobs are closed to logins", () => {
    for (const name of [
      "purge_old_audit_logs",
      "scan_stock_alerts_all_orgs",
      "mark_stale_backups",
      "record_login_attempt",
      "cleanup_old_login_attempts",
    ]) {
      expect(sql).toContain(`'${name}'`);
    }
    expect(sql).toContain("REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated");
  });

  it("audit views follow the reader's shop rules and the backup files are admin / manager only", () => {
    expect(sql).toContain("SET (security_invoker = true)");
    expect(sql).toContain("ALTER TABLE public.whatsapp_message_stats_backup_20261022 ENABLE ROW LEVEL SECURITY;");
    expect(sql).toContain('DROP POLICY IF EXISTS "Service role can insert org backups" ON storage.objects;');
    expect(sql).toContain('DROP POLICY IF EXISTS "Service role can delete org backups" ON storage.objects;');
    expect(sql).toContain("om.role IN ('admin'::public.app_role, 'manager'::public.app_role)");
  });
});

describe("security audit guards: server functions", () => {
  it("whatsapp-webhook sends the platform key only to the platform's own API address", () => {
    const src = read("supabase/functions/whatsapp-webhook/index.ts");
    const merge = src.slice(src.indexOf("// Merge platform credentials with org settings"));
    const block = merge.slice(0, merge.indexOf("};"));
    expect(block).toContain("access_token: settings.access_token,");
    expect(block).toContain("custom_api_url: settings.custom_api_url ?? null,");
    expect(block).toContain("api_version: settings.api_version ?? null,");
  });

  it("only the platform admin may write shop details into a named WhatsApp template", () => {
    const src = read("supabase/functions/submit-whatsapp-invoice-template/index.ts");
    expect(src).toContain(
      "if (replaceLogoWithShopDetails ? !isPlatformAdmin : !(isOrgAdminOrManager || isPlatformAdmin)) {",
    );
  });

  it("backup-to-drive is for the shop admin / manager and logs no key or token", () => {
    const src = read("supabase/functions/backup-to-drive/index.ts");
    expect(src).toContain("if (!['admin', 'manager'].includes(String(membership.role))) {");
    expect(src).not.toMatch(/console\.(log|info|warn|error)\([^)]*responseText/);
    expect(src).not.toMatch(/console\.(log|info|warn|error)\([^)]*substring\(/);
  });

  it("generate-einvoice does not log the e-invoice auth response", () => {
    const src = read("supabase/functions/generate-einvoice/index.ts");
    expect(src).not.toMatch(/console\.(log|info|warn|error)\([^)]*JSON\.stringify\(authData\)/);
  });

  it("send-whatsapp accepts only a public https document link", () => {
    const src = read("supabase/functions/send-whatsapp/index.ts");
    expect(src).toContain("if (String(documentUrl ?? '').trim() && !isPublicHttpsUrl(documentUrl)) {");
  });

  it("portal-catalogue search cannot add a filter condition", () => {
    const src = read("supabase/functions/portal-catalogue/index.ts");
    expect(src).toContain(`.replace(/[,()"\\\\]/g, '_')`);
    expect(src).not.toContain("ilike.%${search}%");
  });
});
