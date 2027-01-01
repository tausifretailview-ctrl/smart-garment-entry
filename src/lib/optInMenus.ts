/**
 * Main menu items that stay hidden until User Rights turns them on for a login (Tausif, Dec 2026:
 * "Dispatch ... default disable, if required user enable from user rights - user wise", same for
 * Delivery Status). Unlike other menus, they are off even for the shop admin / owner.
 *
 * Where the choice is kept:
 * - A login with saved User Rights: `permissions.mainMenu.<id> === true`.
 * - A login with no saved User Rights (the owner / admin, full access): the shop's
 *   `organizations.settings.opt_in_menus_by_user[<user id>][<id>] === true`. Saving a rights
 *   row for an admin would limit every other screen (and the bill cancel/delete rights in the
 *   database), so the owner's two ticks live in the shop settings instead.
 */
export const OPT_IN_MAIN_MENUS = ["dispatch", "delivery"] as const;
export type OptInMainMenu = (typeof OPT_IN_MAIN_MENUS)[number];

export const OPT_IN_MENU_LABELS: Record<OptInMainMenu, { label: string; help: string }> = {
  dispatch: {
    label: "Dispatch",
    help: "Main menu → Dispatch: pack, dispatch and deliver billed sale orders",
  },
  delivery: {
    label: "Delivery Status",
    help: "Main menu → Delivery Status: delivery dashboard and status updates",
  },
};

export const OPT_IN_SETTINGS_KEY = "opt_in_menus_by_user";

export function isOptInMainMenu(id: string): id is OptInMainMenu {
  return (OPT_IN_MAIN_MENUS as readonly string[]).includes(id);
}

type RightsLike = { mainMenu?: Record<string, boolean> } | null | undefined;

/** The owner-level ticks for one login, from organizations.settings. */
export function optInMenusForUser(
  orgSettings: unknown,
  userId: string | null | undefined,
): Partial<Record<OptInMainMenu, boolean>> {
  if (!userId || !orgSettings || typeof orgSettings !== "object") return {};
  const byUser = (orgSettings as Record<string, unknown>)[OPT_IN_SETTINGS_KEY];
  if (!byUser || typeof byUser !== "object") return {};
  const mine = (byUser as Record<string, unknown>)[userId];
  if (!mine || typeof mine !== "object") return {};
  return mine as Partial<Record<OptInMainMenu, boolean>>;
}

/** True only when this login was given the menu (see the file comment). */
export function isOptInMenuOn(
  menuId: OptInMainMenu,
  permissions: RightsLike,
  orgSettings: unknown,
  userId: string | null | undefined,
): boolean {
  if (permissions) return permissions.mainMenu?.[menuId] === true;
  return optInMenusForUser(orgSettings, userId)[menuId] === true;
}

/**
 * Whether the main menu shows the item. Same as isOptInMenuOn, except Delivery Status is left out
 * of the menu for a login that has Dispatch: the two are separate processes and both showed the
 * same "pending" count (Tausif, 28 Dec 2026: "remove delivery status"). Logins without Dispatch
 * keep Delivery Status if it was ticked. The User Rights tick itself is kept as saved.
 */
export function isOptInMenuShown(
  menuId: OptInMainMenu,
  permissions: RightsLike,
  orgSettings: unknown,
  userId: string | null | undefined,
): boolean {
  if (!isOptInMenuOn(menuId, permissions, orgSettings, userId)) return false;
  if (menuId === "delivery" && isOptInMenuOn("dispatch", permissions, orgSettings, userId)) return false;
  return true;
}

/** organizations.settings with one login's tick changed (other keys and logins kept). */
export function withOptInMenu(
  orgSettings: Record<string, unknown>,
  userId: string,
  menuId: OptInMainMenu | "cancel_invoice_dashboard",
  on: boolean,
): Record<string, unknown> {
  const byUser =
    orgSettings[OPT_IN_SETTINGS_KEY] && typeof orgSettings[OPT_IN_SETTINGS_KEY] === "object"
      ? (orgSettings[OPT_IN_SETTINGS_KEY] as Record<string, Record<string, boolean>>)
      : {};
  return {
    ...orgSettings,
    [OPT_IN_SETTINGS_KEY]: { ...byUser, [userId]: { ...(byUser[userId] ?? {}), [menuId]: on } },
  };
}
