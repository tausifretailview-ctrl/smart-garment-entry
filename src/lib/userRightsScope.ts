/**
 * Whose rights a login may set on the User Rights screen (the database enforces the same rule,
 * migration 20270712120000_user_rights_manager_scope.sql).
 *
 * A shop admin sets everyone's. A manager sets staff logins only (role "user"): not their own,
 * not another manager's, not the admin's / owner's. Before, a manager could give themselves
 * every right or cut the owner's (Patel R Choice review, Nov 2026).
 */
export type RightsMember = { user_id: string; role: string };

export function canSetRightsOf(
  viewerRole: string | null | undefined,
  viewerId: string | null | undefined,
  target: RightsMember,
): boolean {
  if (viewerRole === "admin") return true;
  if (viewerRole !== "manager") return false;
  return target.user_id !== viewerId && target.role === "user";
}

export function membersWhoseRightsCanBeSet<T extends RightsMember>(
  viewerRole: string | null | undefined,
  viewerId: string | null | undefined,
  members: readonly T[],
): T[] {
  return members.filter((m) => canSetRightsOf(viewerRole, viewerId, m));
}
