/**
 * Packet barcodes (Soni Brothers, T-shirt wholesale, Dec 2026). Settings → Purchase switch
 * `purchase_settings.packet_barcodes`, off by default.
 *
 * An article is bought as one LOOSE total (3,000 pcs, no sizes). Staff split it into size group
 * packets (32-38 = 4 pcs) with Stock Adjustment → Make Packets, and print one barcode per packet.
 * A packet barcode is a size line with `product_variants.pack_pcs` (SQL 217): stock stays in
 * pieces, and a scan of it on the Sale Bill adds that many pieces.
 */
export const PACKET_BARCODES_KEY = "packet_barcodes";

export function readPacketBarcodesEnabled(purchaseSettings: unknown): boolean {
  const s = (purchaseSettings && typeof purchaseSettings === "object" ? purchaseSettings : {}) as Record<string, unknown>;
  return s[PACKET_BARCODES_KEY] === true;
}

/** Pieces one scan of this size line stands for, or null for a normal line. */
export function packPcsOf(row: { pack_pcs?: number | string | null } | null | undefined): number | null {
  const n = Number(row?.pack_pcs);
  if (!Number.isFinite(n) || n <= 1) return null;
  return Math.round(n);
}

/** 400 pcs of a 4-pc packet → "100 PKT"; 402 → "100 PKT + 2 PCS". */
export function packetsText(pieces: number, packPcs: number | null): string {
  const pcs = Math.max(0, Math.floor(Number(pieces) || 0));
  if (!packPcs || packPcs <= 1) return `${pcs} PCS`;
  const packets = Math.floor(pcs / packPcs);
  const rest = pcs - packets * packPcs;
  return rest > 0 ? `${packets} PKT + ${rest} PCS` : `${packets} PKT`;
}

export type PacketLineInput = { variantId: string; packPcs: string; packets: string };
export type PacketLine = { variant_id: string; pack_pcs: number; packets: number };

const wholeNumber = (text: string): number | null => {
  const t = String(text ?? "").replace(/,/g, "").trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && Number.isInteger(n) ? n : NaN;
};

/**
 * Lines the Make Packets window sends: every line with a pieces-per-packet number (so it is
 * saved even with 0 packets made). Throws a message for the user on a bad number.
 */
export function buildPacketLines(inputs: readonly PacketLineInput[]): { lines: PacketLine[]; pieces: number; packets: number } {
  const lines: PacketLine[] = [];
  let pieces = 0;
  let packets = 0;
  for (const it of inputs) {
    const pack = wholeNumber(it.packPcs);
    const made = wholeNumber(it.packets);
    if (pack === null && (made === null || made === 0)) continue;
    if (pack === null || Number.isNaN(pack) || pack < 1) throw new Error("Type pieces per packet (a whole number) for every line with packets.");
    if (pack > 10000) throw new Error("Pieces per packet is too big.");
    if (Number.isNaN(made)) throw new Error("Packets must be a whole number.");
    const n = made ?? 0;
    lines.push({ variant_id: it.variantId, pack_pcs: pack, packets: n });
    pieces += pack * n;
    packets += n;
  }
  return { lines, pieces, packets };
}

/** The line to take pieces from: the one named LOOSE, else the one with no packet size and most stock. */
export function guessLooseLine<T extends { id: string; size?: string | null; pack_pcs?: number | null; stock_qty?: number | null }>(
  rows: readonly T[],
): T | null {
  const named = rows.find((r) => /\bloose\b/i.test(String(r.size ?? "")));
  if (named) return named;
  const plain = rows.filter((r) => packPcsOf(r) === null);
  if (plain.length === 0) return null;
  return [...plain].sort((a, b) => (Number(b.stock_qty) || 0) - (Number(a.stock_qty) || 0))[0];
}

/** Labels for a line: pieces ÷ pieces per packet, a part packet counts as one. */
export function packetLabelCount(pieces: number, packPcs: number): number {
  const q = Math.max(0, Number(pieces) || 0);
  if (!(packPcs > 1) || q === 0) return q;
  return Math.ceil(q / packPcs - 1e-9);
}
