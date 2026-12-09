export type MergedAppRole = "admin" | "manager" | "user" | "platform_admin";

/**
 * The roles a user has in one shop. Inside a shop only the shop's own member role counts, plus
 * platform admin: an all-shops "admin" row in user_roles (given when a user once made a shop of
 * their own) must not make a salesman an admin in the shop that employs them (security review,
 * SQL 172). With no shop picked the all-shops roles are returned as before.
 */
export function mergeRolesForOrg(
  globalRoles: readonly string[],
  orgId: string | null,
  orgMemberRole: string | null | undefined,
): MergedAppRole[] {
  const global = globalRoles as MergedAppRole[];
  if (!orgId) return [...new Set(global)];
  const roles: MergedAppRole[] = [];
  if (global.includes("platform_admin")) roles.push("platform_admin");
  if (orgMemberRole && !roles.includes(orgMemberRole as MergedAppRole)) {
    roles.push(orgMemberRole as MergedAppRole);
  }
  return roles;
}
