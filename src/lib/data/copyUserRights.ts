/**
 * User Rights → "Copy to my other shops": give the same rights to every login with the same
 * role in the owner's other shops (a chain wants every shop's manager set the same, once).
 *
 * Each shop is done on its own; one shop failing does not stop the others. The database decides
 * who may write (a shop admin, see migration 20270712120000_user_rights_manager_scope.sql).
 */
type DbError = { message?: string } | null;
export type CopyRightsDb = {
  from: (table: string) => {
    select: (cols: string) => { eq: (c: string, v: string) => { eq: (c: string, v: string) => PromiseLike<{ data: unknown; error: DbError }> } };
    upsert: (rows: Record<string, unknown>[], opts: { onConflict: string }) => PromiseLike<{ error: DbError }>;
  };
};

export type CopyRightsResult = { organizationId: string; ok: boolean; logins: number; error?: string };

export async function copyRightsToShops(
  db: CopyRightsDb,
  args: { permissions: Record<string, unknown>; role: string; targetOrganizationIds: readonly string[] },
): Promise<CopyRightsResult[]> {
  const results: CopyRightsResult[] = [];
  for (const organizationId of args.targetOrganizationIds) {
    try {
      const { data, error } = await db
        .from("organization_members")
        .select("user_id")
        .eq("organization_id", organizationId)
        .eq("role", args.role);
      if (error) throw new Error(error.message || "Could not read that shop's logins");
      const userIds = [...new Set((Array.isArray(data) ? data : []).map((m) => String((m as { user_id?: unknown }).user_id || "")).filter(Boolean))];
      if (userIds.length === 0) {
        results.push({ organizationId, ok: true, logins: 0 });
        continue;
      }
      const now = new Date().toISOString();
      const { error: writeError } = await db.from("user_permissions").upsert(
        userIds.map((user_id) => ({ organization_id: organizationId, user_id, permissions: args.permissions, updated_at: now })),
        { onConflict: "organization_id,user_id" },
      );
      if (writeError) {
        throw new Error(
          /row-level security/i.test(writeError.message || "")
            ? "Only that shop's admin can set these rights"
            : writeError.message || "Not saved",
        );
      }
      results.push({ organizationId, ok: true, logins: userIds.length });
    } catch (e) {
      results.push({ organizationId, ok: false, logins: 0, error: e instanceof Error ? e.message : "Not saved" });
    }
  }
  return results;
}
