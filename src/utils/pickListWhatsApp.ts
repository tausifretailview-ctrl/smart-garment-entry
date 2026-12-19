/** Helpers for Sale Order → Print Available Stock → Send on WhatsApp. */

/** Last numbers the pick list went to on this computer (staff who are not in Employee Master). */
const RECENT_KEY = "ezzy.pickListWhatsAppRecent";

export function readRecentPickListNumbers(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
}

export function rememberPickListNumber(phone: string) {
  try {
    const list = [phone, ...readRecentPickListNumbers().filter((p) => p !== phone)].slice(0, 5);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    /* private window: not remembered */
  }
}

/** Last WhatsApp group the pick list went to on this computer (shown first next time). */
const LAST_GROUP_KEY = "ezzy.pickListWhatsAppGroup";

export function readLastPickListGroupId(): string {
  try {
    return localStorage.getItem(LAST_GROUP_KEY) || "";
  } catch {
    return "";
  }
}

export function rememberPickListGroup(groupId: string) {
  try {
    localStorage.setItem(LAST_GROUP_KEY, groupId);
  } catch {
    /* private window: not remembered */
  }
}

/** Groups to offer: the last one used first, then groups where the shop number is admin, then by name. */
export function sortPickListGroups<T extends { id: string; name: string; isAdmin?: boolean }>(
  groups: T[],
  lastId: string,
): T[] {
  return [...groups].sort(
    (a, b) =>
      Number(b.id === lastId) - Number(a.id === lastId) ||
      Number(Boolean(b.isAdmin)) - Number(Boolean(a.isAdmin)) ||
      a.name.localeCompare(b.name),
  );
}

/** Digits of a typed mobile, or "" when it is too short to be one. */
export function cleanPickListPhone(raw: string): string {
  const t = raw.trim();
  let d = t.replace(/\D/g, "");
  if (!t.startsWith("+") && d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d.length >= 10 ? (t.startsWith("+") ? `+${d}` : d) : "";
}

export function buildPickListWhatsAppMessage(p: {
  businessName: string;
  orderNumber: string;
  customerName?: string | null;
  orderedPcs: number;
}): string {
  const lines = [
    `*Available Stock Pick List*`,
    `Order No: ${p.orderNumber}`,
    p.customerName ? `Party: ${p.customerName}` : "",
    `Ordered: ${p.orderedPcs} pcs`,
    "",
    "Please pick the items as per the attached list.",
    p.businessName ? `- ${p.businessName}` : "",
  ];
  return lines.filter((l, i) => l !== "" || i === 4).join("\n");
}
