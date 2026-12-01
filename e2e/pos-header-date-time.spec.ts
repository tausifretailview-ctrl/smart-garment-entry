import { format } from "date-fns";
import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * POS top bar (Dec 2026): today's date and the time in bold, before "New Sale". Cashiers were
 * unsure which date the counter was on; the only clock was a small time in the footer.
 */
async function openPos(page: import("@playwright/test").Page) {
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  await expect(page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true })).toBeVisible({ timeout: 60_000 });
  // No "visible" filter: on a narrow screen the date takes no room at all, by design.
  return page.locator("header").filter({ visible: true }).getByTestId("pos-header-datetime");
}

/** "10:40:05 PM" → seconds since midnight. */
function secondsOfDay(text: string): number {
  const m = /^(\d{2}):(\d{2}):(\d{2}) (AM|PM)$/.exec(text);
  if (!m) throw new Error(`not a 12-hour time: "${text}"`);
  return ((Number(m[1]) % 12) + (m[4] === "PM" ? 12 : 0)) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

test("POS top bar shows today's date and the time in bold before New Sale, and keeps time", async ({ page, backend: _backend }) => {
  await page.setViewportSize({ width: 1920, height: 900 });
  const chip = await openPos(page);
  // Like "Tue, 01 Dec 2026" and "10:40:05 PM": the real date and time of this computer.
  const before = new Date();
  const dateText = (await chip.getByTestId("pos-header-date").textContent())!;
  const timeText = (await chip.getByTestId("pos-header-time").textContent())!;
  const after = new Date();
  expect([format(before, "EEE, dd MMM yyyy"), format(after, "EEE, dd MMM yyyy")]).toContain(dateText);
  const shown = secondsOfDay(timeText);
  const real = before.getHours() * 3600 + before.getMinutes() * 60 + before.getSeconds();
  // Within a few seconds of the real time (or across midnight).
  expect(Math.min(Math.abs(shown - real), 86_400 - Math.abs(shown - real))).toBeLessThanOrEqual(5);
  await expect(chip.getByTestId("pos-header-date")).toHaveCSS("font-weight", "800");
  await expect(chip.getByTestId("pos-header-time")).toHaveCSS("font-weight", "800");

  // Before the New Sale button, on the same row.
  const header = page.locator("header").filter({ visible: true });
  const newSale = header.getByRole("button", { name: "New Sale" });
  const [c, n] = [await chip.boundingBox(), await newSale.boundingBox()];
  expect(c!.x + c!.width).toBeLessThanOrEqual(n!.x);
  expect(Math.abs(c!.y + c!.height / 2 - (n!.y + n!.height / 2))).toBeLessThan(6);
  await page.screenshot({ path: test.info().outputPath("pos-header-date-time.png"), clip: { x: 0, y: 0, width: 1920, height: 150 } });

  // The clock moves on by itself (its own one-second timer).
  await expect(chip.getByTestId("pos-header-time")).not.toHaveText(timeText, { timeout: 5_000 });
  const next = secondsOfDay((await chip.getByTestId("pos-header-time").textContent())!);
  expect((next - shown + 86_400) % 86_400).toBeGreaterThan(0);
  expect((next - shown + 86_400) % 86_400).toBeLessThanOrEqual(6);
});

/** Is this part of the date / time on show (not on the cut-off second row)? */
async function onShow(chip: import("@playwright/test").Locator, testId: string): Promise<boolean> {
  return chip.evaluate((slot, id) => {
    const el = slot.querySelector(`[data-testid="${id}"]`)!;
    const [s, r] = [slot.getBoundingClientRect(), el.getBoundingClientRect()];
    return r.top >= s.top - 1 && r.bottom <= s.bottom + 1 && r.left >= s.left - 1 && r.right <= s.right + 1;
  }, testId);
}

/**
 * How many rows the top bar's buttons take and whether any is cut off by the bar: as it is,
 * and with the date and time taken out.
 */
async function barLayout(header: import("@playwright/test").Locator) {
  return header.evaluate((el) => {
    const measure = () => {
      const kids = [...el.querySelectorAll("button")].filter((k) => (k as HTMLElement).offsetParent !== null);
      const bar = el.getBoundingClientRect();
      return {
        rows: new Set(kids.map((k) => Math.round(k.getBoundingClientRect().top + k.getBoundingClientRect().height / 2))).size,
        cutOff: kids.filter((k) => k.getBoundingClientRect().bottom > bar.bottom + 1 || k.getBoundingClientRect().right > bar.right + 1).length,
      };
    };
    const slot = el.querySelector<HTMLElement>('[data-testid="pos-header-datetime"]')!;
    const withDate = measure();
    slot.style.display = "none";
    const without = measure();
    slot.style.display = "";
    return { withDate, without };
  });
}

for (const width of [2560, 1920, 1500, 1366, 1280, 1024]) {
  test(`POS top bar at ${width}px: the date never pushes a button to a second row`, async ({ page, backend: _backend }) => {
    await page.setViewportSize({ width, height: 768 });
    const chip = await openPos(page);
    const header = page.locator("header").filter({ visible: true });
    // The buttons sit exactly as they do without the date and time.
    const { withDate, without } = await barLayout(header);
    expect(withDate, `with ${JSON.stringify(withDate)} / without ${JSON.stringify(without)}`).toEqual(without);

    const [date, time] = [await onShow(chip, "pos-header-date"), await onShow(chip, "pos-header-time")];
    // Nothing is ever shown cut in half: each part is fully on show or fully away.
    const pieces = await chip.evaluate((slot) => {
      const s = slot.getBoundingClientRect();
      return [...slot.children].filter((k) => {
        const r = k.getBoundingClientRect();
        const inRow = r.top < s.bottom - 1 && r.bottom > s.top + 1;
        return r.width > 0 && inRow && (r.left < s.left - 1 || r.right > s.right + 1);
      }).length;
    });
    expect(pieces, "parts shown cut off").toBe(0);
    // The time is dropped before the date, never the other way round.
    if (time) expect(date).toBe(true);
    if (width >= 1920) expect(date).toBe(true);
    if (width >= 2560) expect(time).toBe(true);
    test.info().annotations.push({ type: "shown", description: `${width}px: date ${date}, time ${time}, button rows ${withDate.rows}` });
    await page.screenshot({ path: test.info().outputPath(`pos-header-${width}.png`), clip: { x: 0, y: 0, width, height: 120 } });
  });
}

test("POS footer shows today's date above the time at any width, so the date is always on screen", async ({ page, backend: _backend }) => {
  // A small laptop: the top bar may have no room for the date.
  await page.setViewportSize({ width: 1280, height: 720 });
  await openPos(page);
  const date = page.getByTestId("pos-footer-date").filter({ visible: true });
  const before = new Date();
  const text = (await date.textContent())!;
  expect([format(before, "EEE, dd MMM yyyy"), format(new Date(), "EEE, dd MMM yyyy")]).toContain(text);
  await expect(date).toHaveCSS("font-weight", "800");
  await page.screenshot({ path: test.info().outputPath("pos-footer-date.png"), clip: { x: 0, y: 560, width: 1280, height: 160 } });
});
