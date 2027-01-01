/**
 * "Cancel Invoice" on the Sale, Purchase and POS dashboards (Cancel Selected, per-bill Cancel).
 *
 * Tausif, 1 Jan 2027: "cancel invoice remove from sale, purchase, pos dashboard; if required we
 * enable from user rights; new organization also remove". So the buttons follow their own right,
 * off for every login (owners too) until User Rights switches it on. A new key is used because
 * the old `cancel_invoice` right was saved as on for most logins and new shops.
 *
 * The database still checks the old `cancel_invoice` right when a bill is cancelled, so switching
 * this on in User Rights also sets `cancel_invoice`. The old right also still lets a login save a
 * duplicate Purchase Bill anyway.
 *
 * A login with no User Rights saved (the owner) keeps the switch in
 * organizations.settings.opt_in_menus_by_user[<user id>].cancel_invoice_dashboard.
 */
export const CANCEL_INVOICE_DASHBOARD_RIGHT = "cancel_invoice_dashboard";
