/**
 * All Shops → "Send day close to owner" (Dec 2026): every shop's day close in one WhatsApp
 * message, laid out like the thermal day-close slip, for the Owner WhatsApp Number of
 * Company Profile. Sent through the shop's Ezzy ERP WhatsApp (plain text, any time).
 *
 * The slip part sits inside ``` so WhatsApp shows it in a fixed-width font and the amounts line
 * up like a receipt. Lines stay within SLIP_WIDTH characters so they do not wrap on a phone, and
 * amounts carry no ₹ sign inside the block (its width differs between phone fonts and would
 * break the columns); the heading says the amounts are in ₹.
 */
import type { ShopDayClose } from "@/lib/data/allShopsDayClose";

/** Characters per slip line: fits a small phone in portrait without wrapping. */
export const SLIP_WIDTH = 30;

export type OwnerDayCloseShop = {
  /** The name the app shows (short name when set). */
  name: string;
  /** The day's close; null when nothing was saved in Account Tally that day. */
  close: ShopDayClose | null;
  /** The shop's dashboard figures for the day; null when they could not be read. */
  sales: { total: number; bills: number } | null;
};

const amount = (v: number) => {
  const r = Math.round(v);
  return `${r < 0 ? "-" : ""}${Math.abs(r).toLocaleString("en-IN")}`;
};

const signed = (v: number) => (Math.round(v) > 0 ? `+${amount(v)}` : amount(v));

/** "label ....... value" on one slip line (the label is cut when both do not fit). */
export function slipRow(label: string, value: string, width = SLIP_WIDTH): string {
  const room = width - value.length - 1;
  const left = label.length > room ? label.slice(0, Math.max(0, room)) : label;
  return `${left}${" ".repeat(Math.max(1, width - left.length - value.length))}${value}`;
}

/** Words wrapped to the slip width, each line after the first indented by `indent`. */
export function wrapSlip(text: string, width = SLIP_WIDTH, indent = " "): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    const limit = out.length === 0 ? width : width - indent.length;
    if (next.length <= limit) {
      line = next;
      continue;
    }
    if (line) out.push(line);
    line = word.slice(0, limit);
  }
  if (line) out.push(line);
  return out.map((l, i) => (i === 0 ? l : `${indent}${l}`));
}

/** Who closed: the name part of an email login (no full address in a forwarded message). */
export function closedByLabel(closedBy: string): string {
  const v = closedBy.trim();
  return v.includes("@") ? v.slice(0, v.indexOf("@")) : v;
}

const time = (iso: string | null) =>
  iso
    ? new Date(iso)
        .toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })
        .toUpperCase()
    : "";

const dayLabel = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).replace(/,/g, "");
};

/** A day close that belongs to `date` (an older day's close is "not closed" for this day). */
const closeOn = (s: OwnerDayCloseShop, date: string) => (s.close && s.close.date === date ? s.close : null);

const pts = (v: number) => Math.round(v).toLocaleString("en-IN");

/** Points issued / redeemed lines (none when points are off for the shop). */
function pointsLines(p: ShopDayClose["points"]): string[] {
  if (!p) return [];
  const lines = [
    slipRow("Points issued", `${pts(p.issued)} (${p.issuedBills})`),
    slipRow("Points redeemed", `${pts(p.redeemed)} (${p.redeemedBills})`),
  ];
  if (p.redeemed && Math.round(p.redeemedValue) !== Math.round(p.redeemed)) lines.push(slipRow(" Redeem value", amount(p.redeemedValue)));
  return lines;
}

function shopSection(s: OwnerDayCloseShop, date: string): string[] {
  const close = closeOn(s, date);
  const status = close?.closed ? `CLOSED ${time(close.closedAt)}`.trim() : close ? "COUNTED, NOT CLOSED" : "NOT CLOSED";
  const lines = [slipRow(s.name.toUpperCase(), status)];
  const total = s.sales?.total ?? close?.sale?.total ?? null;
  if (total !== null) {
    lines.push(slipRow(close?.closed ? "Sales" : "Sales so far", s.sales ? `${amount(total)} (${s.sales.bills})` : amount(total)));
  }
  if (!close) return lines;
  if (close.sale) {
    if (close.sale.cash) lines.push(slipRow(" Cash", amount(close.sale.cash)));
    if (close.sale.card) lines.push(slipRow(" Card", amount(close.sale.card)));
    if (close.sale.upi) lines.push(slipRow(" UPI", amount(close.sale.upi)));
  }
  if (close.saleReturn && Math.round(close.saleReturn.amount)) {
    lines.push(slipRow("Sale return", `${amount(close.saleReturn.amount)} (${close.saleReturn.count})`));
  }
  lines.push(...pointsLines(close.points));
  // Dec 2026 (owner): the same cash figure came 4 times (Cash, Expected, Counted, Left in drawer).
  // Expected and counted only when they differ or the expected cash is not just the cash sale.
  const matched = Math.abs(close.difference) < 1;
  if (!matched) {
    lines.push(slipRow("Expected cash", amount(close.expected)));
    lines.push(slipRow("Counted cash", amount(close.counted)));
    lines.push(close.difference < 0 ? slipRow("SHORT", amount(close.difference)) : slipRow("EXCESS", signed(close.difference)));
    if (close.shortReason) lines.push(...wrapSlip(`Reason: ${close.shortReason}`));
  } else if (!close.sale || Math.round(close.expected) !== Math.round(close.sale.cash)) {
    lines.push(slipRow("Cash counted OK", amount(close.counted)));
  } else {
    lines.push("Cash counted OK");
  }
  if (close.closed) {
    if (Math.round(close.toOwner)) lines.push(slipRow("To owner", amount(close.toOwner)));
    if (Math.round(close.toBank)) lines.push(slipRow("Bank deposit", amount(close.toBank)));
    if (Math.round(close.toOwner) || Math.round(close.toBank)) lines.push(slipRow("Left in drawer", amount(close.keptInDrawer)));
    else if (Math.round(close.keptInDrawer)) lines.push("All cash left in drawer");
  }
  const by = closedByLabel(close.closedBy);
  if (by) lines.push(...wrapSlip(`${close.closed ? "Closed by" : "Counted by"}: ${by}`));
  return lines;
}

/**
 * The whole WhatsApp message: heading, one slip section per shop, then all shops' totals.
 * One shop (the message sent by itself when that shop closes the day): the heading names the
 * shop; `updated` marks a day close changed after it was first sent.
 */
export function buildOwnerDayCloseMessage(input: {
  date: string;
  shops: readonly OwnerDayCloseShop[];
  updated?: boolean;
}): string {
  const { date, shops, updated = false } = input;
  const closed = shops.filter((s) => closeOn(s, date)?.closed);
  const notClosed = shops.filter((s) => !closeOn(s, date)?.closed);
  const rule = "-".repeat(SLIP_WIDTH);

  const body: string[] = [];
  shops.forEach((s, i) => {
    if (i > 0) body.push(rule);
    body.push(...shopSection(s, date));
  });

  if (shops.length > 1) {
    const read = shops.filter((s) => s.sales);
    const sales = read.reduce((sum, s) => sum + (s.sales?.total ?? 0), 0);
    const bills = read.reduce((sum, s) => sum + (s.sales?.bills ?? 0), 0);
    const closes = closed.map((s) => closeOn(s, date)!);
    const diff = closes.reduce((sum, c) => sum + c.difference, 0);
    const diffShops = closes.filter((c) => Math.abs(c.difference) >= 1).length;
    body.push("=".repeat(SLIP_WIDTH));
    body.push("ALL SHOPS");
    body.push(slipRow("Sales", `${amount(sales)} (${bills})`));
    if (read.length < shops.length) body.push(` without ${shops.length - read.length} shop not read`);
    const toOwner = closes.reduce((sum, c) => sum + c.toOwner, 0);
    const toBank = closes.reduce((sum, c) => sum + c.toBank, 0);
    if (Math.round(toOwner)) body.push(slipRow("Cash to owner", amount(toOwner)));
    if (Math.round(toBank)) body.push(slipRow("Bank deposit", amount(toBank)));
    const returns = closes.filter((c) => c.saleReturn);
    const returnAmount = returns.reduce((t, c) => t + (c.saleReturn?.amount ?? 0), 0);
    if (Math.round(returnAmount)) {
      body.push(slipRow("Sale return", `${amount(returnAmount)} (${returns.reduce((t, c) => t + (c.saleReturn?.count ?? 0), 0)})`));
    }
    const withPoints = closes.filter((c) => c.points);
    if (withPoints.length > 0) {
      const sum = (k: "issued" | "issuedBills" | "redeemed" | "redeemedBills") =>
        withPoints.reduce((t, c) => t + (c.points?.[k] ?? 0), 0);
      body.push(slipRow("Points issued", `${pts(sum("issued"))} (${sum("issuedBills")})`));
      body.push(slipRow("Points redeemed", `${pts(sum("redeemed"))} (${sum("redeemedBills")})`));
    }
    if (diffShops > 0) {
      body.push(slipRow("Short / excess", `${signed(diff)} (${diffShops} shop${diffShops === 1 ? "" : "s"})`));
    }
    if (notClosed.length > 0) body.push(...wrapSlip(`Not closed: ${notClosed.map((s) => s.name).join(", ")}`));
  }

  const heading =
    shops.length === 1
      ? [`*Day close${updated ? " updated" : ""} · ${shops[0].name}*`, `${dayLabel(date)} · amounts in ₹`]
      : [
          `*Day close${updated ? " updated" : ""} · all shops*`,
          `${dayLabel(date)} · ${closed.length} of ${shops.length} closed · amounts in ₹`,
        ];
  return [
    ...heading,
    "```",
    ...body,
    "```",
  ].join("\n");
}
