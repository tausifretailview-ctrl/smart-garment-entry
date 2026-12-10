import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.join(__dirname, "..", "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

describe("Android app settings for the Play Store", () => {
  const main = read("android/app/src/main/AndroidManifest.xml");
  const owner = read("android/app/src/owner/AndroidManifest.xml");

  it("no app data in a cloud backup or a phone-to-phone transfer", () => {
    expect(main).toContain('android:allowBackup="false"');
    expect(main).toContain('android:dataExtractionRules="@xml/data_extraction_rules"');
    const rules = read("android/app/src/main/res/xml/data_extraction_rules.xml");
    expect(rules).toMatch(/<cloud-backup>[\s\S]*<exclude domain="root" \/>[\s\S]*<\/cloud-backup>/);
    expect(rules).toMatch(/<device-transfer>[\s\S]*<exclude domain="root" \/>[\s\S]*<\/device-transfer>/);
  });

  it("the location service cannot be started by other apps, and the owner app has none", () => {
    expect(main).toMatch(/BackgroundGeolocationService"\s+android:exported="false"\s+tools:replace="android:exported"/);
    expect(owner).toMatch(/BackgroundGeolocationService"\s+tools:node="remove"/);
    expect(owner).toMatch(/android\.hardware\.location\.gps" tools:node="remove"/);
  });

  it("the app opens only the shop site and this project's Supabase inside it", () => {
    const cfg = read("capacitor.config.ts");
    expect(cfg).not.toContain('"*.supabase.co"');
    expect(cfg).toContain('allowNavigation: ["app.inventoryshop.in", SUPABASE_HOST]');
  });
});
