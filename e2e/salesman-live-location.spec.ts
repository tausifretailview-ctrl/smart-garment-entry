import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Field Sales live location.
 *  - Owner: Salesman Location lists each salesman with Live / last seen, the area name (from
 *    OpenStreetMap, answered here) and a Google Maps link; a day's points show as places.
 *  - Salesman phone (browser fallback here): inside work hours a one-time notice, then points
 *    are sent; after work hours nothing is asked and nothing is sent.
 */
const BLANK_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

const nominatimAnswer = (lat: number) => ({
  address: lat > 19.05 ? { suburb: "Bandra West", city: "Mumbai" } : { suburb: "Dadar West", city: "Mumbai" },
});

test.describe("owner screen", () => {
  test("Salesman Location: live / last seen, area name, Google Maps link, day's places", async ({ page, backend }) => {
    const now = Date.now();
    backend.tables.settings[0].sale_settings = { salesman_tracking: { enabled: true, start: "10:00", end: "20:00" } };
    backend.onRpc("get_salesman_live_locations", () => [
      { user_id: "u1", employee_name: "RAHUL", lat: 19.0176, lng: 72.8562, accuracy_m: 12, recorded_at: new Date(now - 2 * 60_000).toISOString(), source: "background", points_today: 40 },
      { user_id: "u2", employee_name: "AMIT", lat: 19.0596, lng: 72.8295, accuracy_m: 30, recorded_at: new Date(now - 3 * 3_600_000).toISOString(), source: "background", points_today: 5 },
      { user_id: "u3", employee_name: "NEW BOY", lat: null, lng: null, accuracy_m: null, recorded_at: null, source: null, points_today: 0 },
    ]);
    backend.onRpc("get_salesman_location_trail", () => [
      { lat: 19.0176, lng: 72.8562, accuracy_m: 10, recorded_at: new Date(now - 90 * 60_000).toISOString() },
      { lat: 19.0177, lng: 72.8563, accuracy_m: 10, recorded_at: new Date(now - 80 * 60_000).toISOString() },
      { lat: 19.0596, lng: 72.8295, accuracy_m: 10, recorded_at: new Date(now - 30 * 60_000).toISOString() },
    ]);
    const geocodeCalls: string[] = [];
    await page.route("https://nominatim.openstreetmap.org/**", (route) => {
      const url = new URL(route.request().url());
      geocodeCalls.push(url.search);
      return route.fulfill({ json: nominatimAnswer(Number(url.searchParams.get("lat"))) });
    });

    // Map tiles: a blank image instead of OpenStreetMap.
    const tiles: string[] = [];
    await page.route("https://tile.openstreetmap.org/**", (route) => {
      tiles.push(route.request().url());
      return route.fulfill({ contentType: "image/png", body: Buffer.from(BLANK_PNG, "base64") });
    });

    await page.goto(`/${E2E_ORG_SLUG}/salesman-locations`);
    const rows = page.getByTestId("salesman-location-row");
    await expect(rows).toHaveCount(3, { timeout: 60_000 });
    await expect(page.getByText(/between 10:00 AM and 8:00 PM/)).toBeVisible();

    const rahul = rows.filter({ hasText: "RAHUL" });
    await expect(rahul).toContainText("Live");
    await expect(rahul.getByTestId("salesman-area")).toHaveText("Dadar West, Mumbai");
    await expect(rahul.getByRole("link", { name: /Open in Google Maps/ })).toHaveAttribute(
      "href",
      "https://www.google.com/maps/search/?api=1&query=19.017600,72.856200",
    );
    const amit = rows.filter({ hasText: "AMIT" });
    await expect(amit).toContainText(/Last seen 3 hours ago/);
    await expect(amit.getByTestId("salesman-area")).toHaveText("Bandra West, Mumbai");
    await expect(rows.filter({ hasText: "NEW BOY" })).toContainText("No location yet");

    // Map: everyone with a position has a name pin (NEW BOY has none); tiles are loaded.
    const map = page.getByTestId("salesman-live-map");
    await expect(map.getByTestId("map-salesman")).toHaveCount(2);
    await expect.poll(() => tiles.length).toBeGreaterThan(0);
    await expect(map.getByTestId("map-rider")).toHaveCount(0);

    // Tapping RAHUL on the map opens his day: the route, stop times, and where he is now.
    await map.locator('[data-testid="map-salesman"][data-user="u1"]').click();
    const trail = rahul.getByTestId("salesman-trail");
    await expect(trail).toBeVisible();
    await expect(map.getByTestId("map-rider")).toHaveCount(1);
    // 80 → 30 minutes ago has no point: that stretch of the route is dashed (app closed / no signal).
    await expect(map.locator('path.leaflet-interactive[stroke-dasharray="6 8"]')).toBeVisible();
    await expect(trail.getByTestId("salesman-stop-duration").first()).toHaveText("10 min");
    await expect(trail.locator("li")).toHaveCount(2); // the two close points are one place
    await expect(trail.locator("li").first()).toContainText("Dadar West, Mumbai");
    await expect(trail.getByRole("link", { name: /Route in Google Maps/ })).toHaveAttribute("href", /maps\/dir\/\?api=1/);
    // One lookup per ~100 m area: the repeated Dadar point is answered from the cache.
    expect(geocodeCalls.length).toBeLessThanOrEqual(2);
  });
});

test.describe("owner screen: areas", () => {
  test("a day as areas: places in one area are one row, each area change is named; All places still lists every place", async ({ page, backend }) => {
    const now = Date.now();
    backend.tables.settings[0].sale_settings = { salesman_tracking: { enabled: true, start: "10:00", end: "20:00" } };
    backend.onRpc("get_salesman_live_locations", () => [
      { user_id: "u1", employee_name: "RAHUL", lat: 19.018, lng: 72.8562, accuracy_m: 12, recorded_at: new Date(now - 60_000).toISOString(), source: "background", points_today: 40 },
    ]);
    const p = (lat: number, minsAgo: number) => ({ lat, lng: 72.8562, accuracy_m: 10, recorded_at: new Date(now - minsAgo * 60_000).toISOString() });
    // Two places in Dadar (800 m apart), then Bandra, then back to Dadar.
    backend.onRpc("get_salesman_location_trail", () => [p(19.0176, 200), p(19.0177, 190), p(19.025, 150), p(19.0251, 130), p(19.0596, 90), p(19.0597, 70), p(19.018, 20)]);
    await page.route("https://nominatim.openstreetmap.org/**", (route) => {
      const url = new URL(route.request().url());
      return route.fulfill({ json: nominatimAnswer(Number(url.searchParams.get("lat"))) });
    });
    await page.route("https://tile.openstreetmap.org/**", (route) =>
      route.fulfill({ contentType: "image/png", body: Buffer.from(BLANK_PNG, "base64") }),
    );

    await page.goto(`/${E2E_ORG_SLUG}/salesman-locations`);
    const rahul = page.getByTestId("salesman-location-row").filter({ hasText: "RAHUL" });
    await expect(rahul).toBeVisible({ timeout: 60_000 });
    await page.getByTestId("salesman-live-map").locator('[data-testid="map-salesman"][data-user="u1"]').click();
    const trail = rahul.getByTestId("salesman-trail");
    const areas = trail.getByTestId("salesman-area-row");
    await expect(areas).toHaveCount(3, { timeout: 20_000 });
    await expect(areas.nth(0)).toContainText("Dadar West, Mumbai");
    await expect(areas.nth(0)).toContainText("2 places");
    await expect(areas.nth(0).getByTestId("salesman-area-change")).toHaveCount(0);
    await expect(areas.nth(1)).toContainText("Bandra West, Mumbai");
    await expect(areas.nth(1).getByTestId("salesman-area-change")).toHaveText(/Area change · from Dadar West, Mumbai/i);
    await expect(areas.nth(2).getByTestId("salesman-area-change")).toHaveText(/from Bandra West, Mumbai/i);
    await expect(trail.getByTestId("salesman-area-summary")).toHaveText("3 areas · 2 area changes · 4 places");
    await page.screenshot({ path: test.info().outputPath("salesman-areas.png") });

    await trail.getByRole("tab", { name: "All places" }).click();
    await expect(trail.locator("li")).toHaveCount(4);
  });
});

test.describe("one phone per salesman login", () => {
  test("owner sees each salesman's phone, a stopped phone, and resets the phone", async ({ page, backend }) => {
    const now = Date.now();
    backend.tables.settings[0].sale_settings = { salesman_tracking: { enabled: true, start: "10:00", end: "20:00" } };
    backend.onRpc("get_salesman_live_locations", () => [
      { user_id: "u1", employee_name: "RAHUL", lat: null, lng: null, accuracy_m: null, recorded_at: null, source: null, points_today: 0 },
      { user_id: "u2", employee_name: "AMIT", lat: null, lng: null, accuracy_m: null, recorded_at: null, source: null, points_today: 0 },
    ]);
    let devices = [
      {
        user_id: "u1", device_label: "Android 14 · SM-A146B · app", bound_at: "2026-12-01T05:00:00Z",
        last_seen_at: new Date(now).toISOString(), last_refused_at: "2026-12-02T06:30:00Z", last_refused_label: "Android 15 · CPH2611 · app",
      },
    ];
    backend.onRpc("get_salesman_devices", () => devices);
    backend.onRpc("reset_salesman_device", (args) => {
      devices = devices.filter((d) => d.user_id !== args.p_user_id);
      return true;
    });

    await page.goto(`/${E2E_ORG_SLUG}/salesman-locations`);
    const rows = page.getByTestId("salesman-location-row");
    await expect(rows).toHaveCount(2, { timeout: 60_000 });
    const rahul = rows.filter({ hasText: "RAHUL" });
    await expect(rahul.getByTestId("salesman-phone-label")).toHaveText("Phone: Android 14 · SM-A146B · app · since 01 Dec");
    await expect(rahul.getByTestId("salesman-phone-refused")).toContainText("Another phone (Android 15 · CPH2611 · app) tried this login");
    await expect(rows.filter({ hasText: "AMIT" }).getByTestId("salesman-phone-label")).toContainText("No phone yet");
    await expect(rows.filter({ hasText: "AMIT" }).getByTestId("salesman-phone-reset")).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("salesman-phones.png") });

    await rahul.getByTestId("salesman-phone-reset").click();
    await page.getByTestId("salesman-phone-reset-confirm").click();
    await expect.poll(() => backend.rpcCalls("reset_salesman_device")).toEqual([{ p_organization_id: E2E_ORG_ID, p_user_id: "u1" }]);
    await expect(rahul.getByTestId("salesman-phone-label")).toContainText("No phone yet");
  });

  test("owner sees why a phone sends no location (SQL 188: permission refused, GPS off)", async ({ page, backend }) => {
    const now = Date.now();
    backend.tables.settings[0].sale_settings = { salesman_tracking: { enabled: true, start: "10:00", end: "20:00" } };
    backend.onRpc("get_salesman_live_locations", () => [
      { user_id: "u1", employee_name: "FAIZAN", lat: null, lng: null, accuracy_m: null, recorded_at: null, source: null, points_today: 0 },
      { user_id: "u2", employee_name: "MADAM", lat: null, lng: null, accuracy_m: null, recorded_at: null, source: null, points_today: 0 },
    ]);
    const seen = new Date(now - 60_000).toISOString();
    backend.onRpc("get_salesman_devices", () => [
      { user_id: "u1", device_label: "Android 14 · SM-A156E · app", bound_at: "2026-12-17T05:00:00Z", last_seen_at: seen, last_refused_at: null, last_refused_label: null, tracking_status: "denied", tracking_status_at: seen },
      { user_id: "u2", device_label: "Android 13 · EB2101 · app", bound_at: "2026-12-17T05:00:00Z", last_seen_at: seen, last_refused_at: null, last_refused_label: null, tracking_status: "gps-off", tracking_status_at: seen },
    ]);

    await page.goto(`/${E2E_ORG_SLUG}/salesman-locations`);
    const rows = page.getByTestId("salesman-location-row");
    await expect(rows).toHaveCount(2, { timeout: 60_000 });
    await expect(rows.filter({ hasText: "FAIZAN" }).getByTestId("salesman-live-hint")).toContainText("Location not allowed on his phone");
    await expect(rows.filter({ hasText: "MADAM" }).getByTestId("salesman-live-hint")).toContainText("Location (GPS) is switched off");
    await page.screenshot({ path: test.info().outputPath("salesman-phone-status.png") });
  });

  test.describe("salesman app", () => {
    test.use({ permissions: ["geolocation"], geolocation: { latitude: 19.0176, longitude: 72.8562, accuracy: 15 } });
    const salesman = { id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "JAVED BHAI", field_sales_access: true, status: "active", deleted_at: null };

    test("another phone with the same login is stopped and sends no location; after Reset it works", async ({ page, backend }) => {
      await page.clock.install({ time: new Date("2026-11-24T12:00:00+05:30") });
      backend.addRows("employees", [salesman]);
      backend.tables.settings[0].sale_settings = { salesman_tracking: { enabled: true, start: "10:00", end: "20:00" } };
      let bound: string | null = "the-salesmans-phone";
      backend.onRpc("claim_salesman_device", (args) => {
        if (!bound) bound = String(args.p_device_id);
        return bound === args.p_device_id
          ? { status: "ok" }
          : { status: "other_device", device_label: "Android 14 · SM-A146B · app", bound_at: "2026-12-01T05:00:00Z", last_seen_at: null };
      });
      backend.onRpc("record_salesman_locations", (args) => (args.p_points as unknown[]).length);

      await page.goto(`/${E2E_ORG_SLUG}/salesman`);
      const blocked = page.getByTestId("fs-other-phone");
      await expect(blocked).toBeVisible({ timeout: 60_000 });
      await expect(blocked).toContainText("Login used on another phone");
      await expect(blocked).toContainText("Android 14 · SM-A146B · app, since 01 Dec");
      await expect(page.getByTestId("field-sales-app")).toHaveCount(0);
      await page.screenshot({ path: test.info().outputPath("field-sales-other-phone.png") });
      await page.clock.fastForward(61_000);
      expect(backend.rpcCalls("record_salesman_locations")).toHaveLength(0);

      // The owner presses Reset phone; the salesman taps Check again on his new phone.
      bound = null;
      await blocked.getByRole("button", { name: "Check again" }).click();
      await expect(page.getByTestId("field-sales-app")).toBeVisible({ timeout: 30_000 });
      const consent = page.getByTestId("field-sales-location-consent");
      if (await consent.isVisible().catch(() => false)) await consent.getByRole("button", { name: "Allow" }).click();
      await page.clock.fastForward(61_000);
      await expect.poll(() => backend.rpcCalls("record_salesman_locations").length).toBeGreaterThan(0);
      const [call] = backend.rpcCalls("record_salesman_locations");
      expect(call.p_device_id).toBe(bound);
    });
  });
});

test.describe("salesman phone", () => {
  test.use({ permissions: ["geolocation"], geolocation: { latitude: 19.0176, longitude: 72.8562, accuracy: 15 } });

  const salesman = { id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "JAVED BHAI", field_sales_access: true, status: "active", deleted_at: null };

  test("inside work hours: notice once, then the position is sent", async ({ page, backend }) => {
    await page.clock.install({ time: new Date("2026-11-24T12:00:00+05:30") });
    backend.addRows("employees", [salesman]);
    backend.tables.settings[0].sale_settings = { salesman_tracking: { enabled: true, start: "10:00", end: "20:00" } };
    backend.onRpc("record_salesman_locations", (args) => (args.p_points as unknown[]).length);

    await page.goto(`/${E2E_ORG_SLUG}/salesman`);
    const notice = page.getByTestId("field-sales-location-consent");
    await expect(notice).toBeVisible({ timeout: 60_000 });
    await expect(notice).toContainText("10:00 AM");
    await expect(notice).toContainText("8:00 PM");
    expect(backend.rpcCalls("record_salesman_locations")).toHaveLength(0);

    await notice.getByRole("button", { name: "Allow" }).click();
    await expect(page.getByTestId("field-sales-location-status")).toHaveText(/Location on/);
    await page.clock.fastForward(61_000);
    await expect.poll(() => backend.rpcCalls("record_salesman_locations").length).toBeGreaterThan(0);
    const [call] = backend.rpcCalls("record_salesman_locations") as Array<{ p_organization_id: string; p_points: Array<Record<string, unknown>> }>;
    expect(call.p_organization_id).toBe(E2E_ORG_ID);
    expect(call.p_points[0]).toMatchObject({ lat: 19.0176, lng: 72.8562, source: "foreground" });

    // Accepted once: no notice on the next visit.
    await page.reload();
    await expect(page.getByTestId("field-sales-location-status")).toHaveText(/Location on/, { timeout: 60_000 });
    await expect(notice).toHaveCount(0);
  });

  test("after work hours: asked once, then nothing is sent until the hours start", async ({ page, backend }) => {
    await page.clock.install({ time: new Date("2026-11-24T21:00:00+05:30") });
    backend.addRows("employees", [salesman]);
    backend.tables.settings[0].sale_settings = { salesman_tracking: { enabled: true, start: "10:00", end: "20:00" } };
    await page.goto(`/${E2E_ORG_SLUG}/salesman`);
    const notice = page.getByTestId("field-sales-location-consent");
    await expect(notice).toBeVisible({ timeout: 60_000 });
    await notice.getByRole("button", { name: "Allow" }).click();
    await expect(notice).toHaveCount(0);
    await expect(page.getByTestId("field-sales-location-status")).toHaveText("Location from 10:00 AM to 8:00 PM");
    await page.clock.fastForward(61_000);
    expect(backend.rpcCalls("record_salesman_locations")).toHaveLength(0);
  });

  test("switched on in Settings while the app is open: asked when the app comes back to the front", async ({ page, backend }) => {
    await page.clock.install({ time: new Date("2026-11-24T12:00:00+05:30") });
    backend.addRows("employees", [salesman]);
    backend.tables.settings[0].sale_settings = {};
    await page.goto(`/${E2E_ORG_SLUG}/salesman`);
    await expect(page.getByTestId("field-sales-app")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("field-sales-location-consent")).toHaveCount(0);

    // The owner turns it on; the salesman switches back to the app.
    backend.tables.settings[0].sale_settings = { salesman_tracking: { enabled: true, start: "10:00", end: "20:00" } };
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(page.getByTestId("field-sales-location-consent")).toBeVisible({ timeout: 15_000 });
  });
});

test.describe("owner screen: route lines", () => {
  test("everyone's route today in his colour, dashed where the app was closed, km summary, browser hint, Play route", async ({ page, backend }) => {
    const now = Date.now();
    backend.tables.settings[0].sale_settings = { salesman_tracking: { enabled: true, start: "10:00", end: "21:00" } };
    backend.onRpc("get_salesman_live_locations", () => [
      { user_id: "u1", employee_name: "GOVIND BHAI", lat: 19.212, lng: 72.87, accuracy_m: 6, recorded_at: new Date(now - 60_000).toISOString(), source: "foreground", points_today: 4 },
      { user_id: "u2", employee_name: "JAVED BHAI", lat: 19.205, lng: 72.86, accuracy_m: 3, recorded_at: new Date(now - 5 * 60_000).toISOString(), source: "background", points_today: 2 },
    ]);
    const p = (lat: number, lng: number, minsAgo: number) => ({ lat, lng, accuracy_m: 10, recorded_at: new Date(now - minsAgo * 60_000).toISOString() });
    const trails: Record<string, unknown[]> = {
      // GOVIND: two stretches, 60 minutes with no location between them (browser closed).
      u1: [p(19.2, 72.87, 90), p(19.201, 72.87, 88), p(19.21, 72.87, 28), p(19.212, 72.87, 20)],
      u2: [p(19.2, 72.86, 20), p(19.205, 72.86, 5)],
    };
    backend.onRpc("get_salesman_location_trail", (args) => trails[String((args as { p_user_id?: string })?.p_user_id)] ?? []);
    backend.onRpc("get_salesman_devices", () => [
      { user_id: "u1", device_label: "Android 10 · browser", bound_at: new Date(now - 86_400_000).toISOString(), last_seen_at: new Date(now).toISOString(), last_refused_at: null, last_refused_label: null },
      { user_id: "u2", device_label: "Android 13 · app", bound_at: new Date(now - 86_400_000).toISOString(), last_seen_at: new Date(now).toISOString(), last_refused_at: null, last_refused_label: null },
    ]);
    await page.route("https://nominatim.openstreetmap.org/**", (route) => route.fulfill({ json: { address: { suburb: "Thakur Village", city: "Mumbai" } } }));
    await page.route("https://tile.openstreetmap.org/**", (route) =>
      route.fulfill({ contentType: "image/png", body: Buffer.from(BLANK_PNG, "base64") }),
    );

    await page.goto(`/${E2E_ORG_SLUG}/salesman-locations`);
    const rows = page.getByTestId("salesman-location-row");
    await expect(rows).toHaveCount(2, { timeout: 60_000 });
    const map = page.getByTestId("salesman-live-map");

    // Nobody picked: both routes are on the map, each in its own colour; GOVIND's gap is dashed.
    const lines = map.locator("path.leaflet-interactive");
    await expect.poll(() => lines.count()).toBeGreaterThanOrEqual(4); // 3 solid stretches + 1 dashed gap (+ start dots)
    const strokes = await lines.evaluateAll((els) => els.map((e) => e.getAttribute("stroke")));
    expect(new Set(strokes.filter(Boolean)).size).toBeGreaterThanOrEqual(2);
    await expect(map.locator('path.leaflet-interactive[stroke-dasharray="6 8"]')).toHaveCount(1);
    await expect(page.getByTestId("salesman-map-legend")).toContainText("Each salesman's route today");

    const govind = rows.filter({ hasText: "GOVIND BHAI" });
    await expect(govind.getByTestId("salesman-route-summary")).toContainText(/Today: ≈ 1\.3 km · .* · no location for 1 h$/);
    await expect(govind.getByTestId("salesman-browser-hint")).toContainText("install the EzzyERP Field Sales Android app");
    await expect(rows.filter({ hasText: "JAVED BHAI" }).getByTestId("salesman-browser-hint")).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("salesman-route-lines.png") });

    // Pick GOVIND: only his route, then replay it along the line.
    await map.locator('[data-testid="map-salesman"][data-user="u1"]').click();
    await expect(map.locator('path.leaflet-interactive[stroke-dasharray="6 8"]')).toHaveCount(1);
    await page.getByTestId("salesman-play-route").click();
    await expect(map.getByTestId("map-replay")).toBeVisible();
    await expect(page.getByTestId("salesman-play-route")).toHaveText(/Playing/);
    await expect(map.getByTestId("map-replay")).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByTestId("salesman-play-route")).toHaveText(/Play route/);

    await page.getByRole("button", { name: "Show everyone" }).click();
    await expect(page.getByTestId("salesman-map-legend")).toContainText("Each salesman's route today");
  });
});
