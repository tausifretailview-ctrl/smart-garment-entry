import { describe, expect, it } from "vitest";
import {
  isRecentBackup,
  offsiteObjectKey,
  r2ObjectUrl,
  readR2Config,
  safeShopName,
} from "../../supabase/functions/_shared/offsiteBackup";

describe("weekly offsite backup helpers", () => {
  it("lists every missing R2 secret", () => {
    const env: Record<string, string> = { R2_ACCOUNT_ID: "acc", R2_BUCKET: " " };
    const { config, missing } = readR2Config((n) => env[n]);
    expect(config).toBeNull();
    expect(missing).toEqual(["R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"]);
  });

  it("reads a full R2 config", () => {
    const env: Record<string, string> = {
      R2_ACCOUNT_ID: "acc", R2_ACCESS_KEY_ID: "id", R2_SECRET_ACCESS_KEY: "secret", R2_BUCKET: "ezzy-backups",
    };
    expect(readR2Config((n) => env[n])).toEqual({
      config: { accountId: "acc", accessKeyId: "id", secretAccessKey: "secret", bucket: "ezzy-backups" },
      missing: [],
    });
  });

  it("builds one weekly folder with a readable shop name", () => {
    expect(safeShopName("SM HAIR REPLACEMENT & Co.")).toBe("SM-HAIR-REPLACEMENT-Co");
    expect(safeShopName("")).toBe("shop");
    expect(
      offsiteObjectKey({
        runDate: "2026-12-27",
        orgId: "org-1",
        orgName: "DEEJAY & SONS",
        storagePath: "org-1/2026-12-26.json.gz",
      }),
    ).toBe("weekly/2026-12-27/DEEJAY-SONS_org-1_2026-12-26.json.gz");
  });

  it("points at the account's R2 endpoint", () => {
    const config = { accountId: "abc123", accessKeyId: "", secretAccessKey: "", bucket: "ezzy-backups" };
    expect(r2ObjectUrl(config, "weekly/2026-12-27/A B.json.gz")).toBe(
      "https://abc123.r2.cloudflarestorage.com/ezzy-backups/weekly/2026-12-27/A%20B.json.gz",
    );
  });

  it("only copies a backup from the last 8 days", () => {
    const now = new Date("2026-12-27T04:30:00Z");
    expect(isRecentBackup("2026-12-26T17:35:00Z", now)).toBe(true);
    expect(isRecentBackup("2026-12-15T17:35:00Z", now)).toBe(false);
    expect(isRecentBackup(null, now)).toBe(false);
  });
});
