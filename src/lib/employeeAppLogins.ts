import { mobileFromFieldSalesLoginEmail } from "@/lib/fieldSalesLogin";

/**
 * Employee App Logins list (Employee Master).
 *
 * An owner who gave many staff the Field Sales / Dispatch / Leads / Production apps wanted one
 * list of every account: who, which login (mobile) and which apps. Passwords are kept by the
 * sign-in service only as a one-way lock (hash), so nobody can read one back; the list offers
 * "New password" instead, which sets a password and shows it once to share with the employee.
 */

export type AppKey = "field_sales" | "dispatch" | "leads" | "production";

export const APP_LABELS: Record<AppKey, string> = {
  field_sales: "Field Sales",
  dispatch: "Dispatch",
  leads: "Leads",
  production: "Production",
};

export type AppLoginEmployee = {
  id: string;
  employee_name: string;
  designation?: string | null;
  phone?: string | null;
  status?: string | null;
  user_id?: string | null;
  field_sales_access?: boolean | null;
  field_sales_max_devices?: number | null;
  dispatch_app_access?: boolean | null;
  leads_app_access?: boolean | null;
  mfg_app_access?: boolean | null;
};

export type AppLoginUser = { id: string; email: string };

export type AppLoginRow = {
  employeeId: string;
  name: string;
  designation: string;
  phone: string;
  status: string;
  userId: string | null;
  /** What the employee types on the app's login page: the mobile number, or the email. */
  loginId: string;
  /** The login was made in another shop of the owner (same staff in two shops). */
  otherShopLogin: boolean;
  apps: AppKey[];
  phonesAllowed: number | null;
};

/** The apps switched on for an employee, in a fixed order. Production only when the shop uses it. */
export function employeeApps(e: AppLoginEmployee, includeProduction: boolean): AppKey[] {
  const out: AppKey[] = [];
  if (e.field_sales_access) out.push("field_sales");
  if (e.dispatch_app_access) out.push("dispatch");
  if (e.leads_app_access) out.push("leads");
  if (includeProduction && e.mfg_app_access) out.push("production");
  return out;
}

/**
 * One row per employee who has any app or a linked login. Employees with neither are left out.
 * Sorted: active first, then by name.
 */
export function buildAppLoginRows(
  employees: readonly AppLoginEmployee[],
  users: readonly AppLoginUser[],
  opts: { includeProduction: boolean; orgSlug?: string | null },
): AppLoginRow[] {
  const emailById = new Map(users.map((u) => [u.id, u.email]));
  const slug = String(opts.orgSlug ?? "").trim().toLowerCase();
  const rows: AppLoginRow[] = [];
  for (const e of employees) {
    const apps = employeeApps(e, opts.includeProduction);
    if (apps.length === 0 && !e.user_id) continue;
    const email = e.user_id ? emailById.get(e.user_id) ?? "" : "";
    const mobile = mobileFromFieldSalesLoginEmail(email);
    const loginSlug = mobile ? email.toLowerCase().split("@")[0].slice(mobile.length + 1) : "";
    rows.push({
      employeeId: e.id,
      name: e.employee_name || "",
      designation: e.designation || "",
      phone: e.phone || "",
      status: e.status || "active",
      userId: e.user_id || null,
      loginId: mobile ?? email,
      otherShopLogin: !!mobile && !!slug && loginSlug !== slug,
      apps,
      phonesAllowed: e.field_sales_access ? Math.min(5, Math.max(1, Number(e.field_sales_max_devices) || 1)) : null,
    });
  }
  return rows.sort(
    (a, b) =>
      Number(a.status !== "active") - Number(b.status !== "active") ||
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  );
}

/** Rows matching the app filter and the typed search (name, designation, login, phone). */
export function filterAppLoginRows(rows: readonly AppLoginRow[], app: AppKey | "all", search: string): AppLoginRow[] {
  const q = search.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (app === "all" || r.apps.includes(app)) &&
      (!q || [r.name, r.designation, r.loginId, r.phone].some((v) => v.toLowerCase().includes(q))),
  );
}

/** A password that is easy to read out and type on a phone: 4 letters + 4 digits, no look-alikes. */
export function generateEasyPassword(random: () => number = Math.random): string {
  const letters = "abcdefghjkmnpqrstuvwxyz"; // no i, l, o
  const digits = "23456789"; // no 0, 1
  const pick = (set: string) => set[Math.floor(random() * set.length) % set.length];
  let out = "";
  for (let i = 0; i < 4; i++) out += pick(letters);
  for (let i = 0; i < 4; i++) out += pick(digits);
  return out;
}

/** The message sent to the employee after a new password: apps with links, login and password. */
export function appLoginDetailsText(args: {
  employeeName: string;
  shopName: string;
  loginId: string;
  password: string;
  apps: readonly AppKey[];
  links: Partial<Record<AppKey, string>>;
}): string {
  const lines = [`Hi ${args.employeeName}, your ${args.shopName} app login:`.replace(/\s+/g, " ").trim()];
  for (const app of args.apps) {
    const link = args.links[app];
    lines.push(link ? `${APP_LABELS[app]} app: ${link}` : `${APP_LABELS[app]} app`);
  }
  lines.push(`Login: ${args.loginId}`);
  lines.push(`Password: ${args.password}`);
  lines.push("Please keep this password private.");
  return lines.join("\n");
}
