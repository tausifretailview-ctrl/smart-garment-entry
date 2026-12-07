/**
 * True only when `text` names `billNumber` as a whole number, not as part of a longer one:
 * "INV/26-27/12" is not in "INV/26-27/120", and "12" is not in "INV/26-27/12" or "12/11/2026".
 * Same rule as the database function text_names_bill_number (SQL 144).
 *
 * Payments are matched to bills by the bill number written in their description; a plain
 * `includes` matched every longer number (and dates / amounts) that contained it.
 */
export function textNamesBillNumber(text: string | null | undefined, billNumber: string | null | undefined): boolean {
  const t = String(text ?? "").toLowerCase();
  const n = String(billNumber ?? "").trim().toLowerCase();
  if (!n) return false;
  const word = /[a-z0-9]/;
  const at = (i: number) => (i >= 0 && i < t.length ? t[i] : "");
  for (let from = 0; ; ) {
    const i = t.indexOf(n, from);
    if (i < 0) return false;
    const before = at(i - 1);
    const before2 = at(i - 2);
    const after = at(i + n.length);
    const after2 = at(i + n.length + 1);
    const joinedBefore = word.test(before) || ((before === "/" || before === "-") && word.test(before2));
    const joinedAfter = word.test(after) || ((after === "/" || after === "-") && word.test(after2));
    if (!joinedBefore && !joinedAfter) return true;
    from = i + 1;
  }
}
