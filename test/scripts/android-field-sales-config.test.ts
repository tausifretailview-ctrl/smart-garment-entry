import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dispatchCapacitorConfig, dispatchStartUrl, fieldSalesCapacitorConfig, fieldSalesStartUrl, leadsCapacitorConfig, leadsStartUrl, whatsappCapacitorConfig, whatsappStartUrl } from "../../scripts/android-field-sales-config.mjs";

/** Field Sales Android app: own app id, opens the salesman app, orange chrome. */
describe("Field Sales Android config", () => {
  const owner = {
    appId: "com.ezzyerp.app",
    appName: "EzzyERP",
    server: { url: "https://app.inventoryshop.in", androidScheme: "https", allowNavigation: ["app.inventoryshop.in"] },
    plugins: { SplashScreen: { backgroundColor: "#1857A6", launchAutoHide: false }, StatusBar: { backgroundColor: "#1857A6", style: "LIGHT" } },
  };

  it("opens the salesman app for any shop, or one shop's Field Sales login", () => {
    expect(fieldSalesStartUrl("https://app.inventoryshop.in")).toBe("https://app.inventoryshop.in/?app=fieldsales");
    expect(fieldSalesStartUrl("https://app.inventoryshop.in/ella-noor", "Ella-Noor")).toBe(
      "https://app.inventoryshop.in/ella-noor/field-sales?app=fieldsales",
    );
  });

  it("keeps the owner settings and changes only id, name, start page and colours", () => {
    const cfg = fieldSalesCapacitorConfig(owner);
    expect(cfg.appId).toBe("com.ezzyerp.app.fieldsales");
    expect(cfg.appName).toBe("Field Sales");
    expect(cfg.server).toEqual({ ...owner.server, url: "https://app.inventoryshop.in/?app=fieldsales" });
    expect(cfg.plugins.SplashScreen).toEqual({ backgroundColor: "#F97316", launchAutoHide: false });
    expect(cfg.plugins.StatusBar).toEqual({ backgroundColor: "#F97316", style: "LIGHT" });
    expect(owner.appId).toBe("com.ezzyerp.app"); // input untouched
  });

  it("the app flavor exists in Gradle with its own application id", () => {
    const gradle = readFileSync("android/app/build.gradle", "utf8");
    expect(gradle).toMatch(/fieldsales\s*\{[^}]*applicationIdSuffix "\.fieldsales"/);
    expect(readFileSync("android/app/src/fieldsales/res/values/strings.xml", "utf8")).toContain(">Field Sales<");
  });
});

/** Dispatch Android app: own app id, opens the Dispatch app, green chrome. */
describe("Dispatch Android config", () => {
  const owner = {
    appId: "com.ezzyerp.app",
    appName: "EzzyERP",
    server: { url: "https://app.inventoryshop.in", androidScheme: "https" },
    plugins: { SplashScreen: { backgroundColor: "#1857A6", launchAutoHide: false }, StatusBar: { backgroundColor: "#1857A6", style: "LIGHT" } },
  };

  it("opens the Dispatch app for any shop, or one shop's Dispatch app", () => {
    expect(dispatchStartUrl("https://app.inventoryshop.in")).toBe("https://app.inventoryshop.in/?app=dispatch");
    expect(dispatchStartUrl("https://app.inventoryshop.in/ella-noor", "Ella-Noor")).toBe(
      "https://app.inventoryshop.in/ella-noor/dispatch-app?app=dispatch",
    );
  });

  it("changes only id, name, start page and colours", () => {
    const cfg = dispatchCapacitorConfig(owner);
    expect(cfg.appId).toBe("com.ezzyerp.app.dispatch");
    expect(cfg.appName).toBe("Dispatch");
    expect(cfg.server).toEqual({ ...owner.server, url: "https://app.inventoryshop.in/?app=dispatch" });
    expect(cfg.plugins.SplashScreen).toEqual({ backgroundColor: "#047857", launchAutoHide: false });
    expect(cfg.plugins.StatusBar).toEqual({ backgroundColor: "#047857", style: "LIGHT" });
    expect(owner.appId).toBe("com.ezzyerp.app");
  });
});

/** Leads Android app: own app id, opens the Leads app, dark violet chrome. */
describe("Leads Android config", () => {
  const owner = {
    appId: "com.ezzyerp.app",
    appName: "EzzyERP",
    server: { url: "https://app.inventoryshop.in", androidScheme: "https" },
    plugins: { SplashScreen: { backgroundColor: "#1857A6", launchAutoHide: false }, StatusBar: { backgroundColor: "#1857A6", style: "LIGHT" } },
  };

  it("opens the Leads app for any shop, or one shop's Leads app", () => {
    expect(leadsStartUrl("https://app.inventoryshop.in")).toBe("https://app.inventoryshop.in/?app=leads");
    expect(leadsStartUrl("https://app.inventoryshop.in/ella-noor", "Ella-Noor")).toBe("https://app.inventoryshop.in/ella-noor/leads-app?app=leads");
  });

  it("changes only id, name, start page and colours", () => {
    const cfg = leadsCapacitorConfig(owner);
    expect(cfg.appId).toBe("com.ezzyerp.app.leads");
    expect(cfg.appName).toBe("Leads");
    expect(cfg.server).toEqual({ ...owner.server, url: "https://app.inventoryshop.in/?app=leads" });
    expect(cfg.plugins.SplashScreen).toEqual({ backgroundColor: "#24103A", launchAutoHide: false });
    expect(owner.appId).toBe("com.ezzyerp.app");
  });

  it("rings at the exact time, reads no contact list and no location", () => {
    expect(readFileSync("android/app/build.gradle", "utf8")).toMatch(/leads\s*\{[^}]*applicationIdSuffix "\.leads"/);
    const manifest = readFileSync("android/app/src/leads/AndroidManifest.xml", "utf8");
    expect(manifest).toContain('SCHEDULE_EXACT_ALARM" />');
    expect(manifest).not.toContain("READ_CONTACTS");
    expect(manifest).toMatch(/ACCESS_FINE_LOCATION" tools:node="remove"/);
    const activity = readFileSync("android/app/src/main/java/com/ezzyerp/app/MainActivity.java", "utf8");
    expect(activity.indexOf("registerPlugin(LeadsContactsPlugin.class)")).toBeLessThan(activity.indexOf("super.onCreate(savedInstanceState)"));
  });
});

/** Ezzy Messages (WhatsApp phone app): own app id, opens the WhatsApp app, dark green chrome. */
describe("Ezzy Messages Android config", () => {
  const owner = {
    appId: "com.ezzyerp.app",
    appName: "EzzyERP",
    server: { url: "https://app.inventoryshop.in", androidScheme: "https" },
    plugins: { SplashScreen: { backgroundColor: "#1857A6", launchAutoHide: false }, StatusBar: { backgroundColor: "#1857A6", style: "LIGHT" } },
  };

  it("opens the WhatsApp phone app for any shop, or one shop's", () => {
    expect(whatsappStartUrl("https://app.inventoryshop.in")).toBe("https://app.inventoryshop.in/?app=whatsapp");
    expect(whatsappStartUrl("https://app.inventoryshop.in/ella-noor", "Ella-Noor")).toBe("https://app.inventoryshop.in/ella-noor/whatsapp-app?app=whatsapp");
  });

  it("changes only id, name, start page and colours", () => {
    const cfg = whatsappCapacitorConfig(owner);
    expect(cfg.appId).toBe("com.ezzyerp.app.whatsapp");
    expect(cfg.appName).toBe("Ezzy Messages");
    expect(cfg.server).toEqual({ ...owner.server, url: "https://app.inventoryshop.in/?app=whatsapp" });
    expect(cfg.plugins.SplashScreen).toEqual({ backgroundColor: "#075E54", launchAutoHide: false });
    expect(cfg.plugins.StatusBar).toEqual({ backgroundColor: "#075E54", style: "LIGHT" });
    expect(owner.appId).toBe("com.ezzyerp.app");
  });

  it("installs next to the other apps, under a name that is not WhatsApp's, and reads no location", () => {
    expect(readFileSync("android/app/build.gradle", "utf8")).toMatch(/whatsapp\s*\{[^}]*applicationIdSuffix "\.whatsapp"/);
    expect(readFileSync("android/app/src/whatsapp/res/values/strings.xml", "utf8")).toContain('"app_name">Ezzy Messages<');
    expect(readFileSync("android/app/src/whatsapp/AndroidManifest.xml", "utf8")).toMatch(/ACCESS_FINE_LOCATION" tools:node="remove"/);
    // The phone's font size setting must not break the drawn screens (as for Dispatch and Leads).
    expect(readFileSync("android/app/src/main/java/com/ezzyerp/app/MainActivity.java", "utf8")).toContain('endsWith(".whatsapp")');
  });
});
