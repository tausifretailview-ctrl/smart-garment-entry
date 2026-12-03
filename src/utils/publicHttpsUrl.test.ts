import { describe, expect, it } from "vitest";
import { isPublicHttpsUrl } from "../../supabase/functions/_shared/whatsappUrl";

describe("isPublicHttpsUrl (file links the server fetches)", () => {
  it("accepts the links the app really sends", () => {
    expect(isPublicHttpsUrl("https://lkbbrqcsbhqjvsxiorvp.supabase.co/functions/v1/serve-wappconnect-pdf/x/wappconnect/1_Invoice.pdf")).toBe(true);
    expect(isPublicHttpsUrl("https://app.inventoryshop.in/invoice/view/abc")).toBe(true);
    expect(isPublicHttpsUrl("  https://example.com/a.pdf  ")).toBe(true);
    expect(isPublicHttpsUrl("https://8.8.8.8/a.pdf")).toBe(true);
  });

  it("rejects empty, broken and non-https links", () => {
    expect(isPublicHttpsUrl("")).toBe(false);
    expect(isPublicHttpsUrl(null)).toBe(false);
    expect(isPublicHttpsUrl("not a url")).toBe(false);
    expect(isPublicHttpsUrl("http://example.com/a.pdf")).toBe(false);
    expect(isPublicHttpsUrl("file:///etc/passwd")).toBe(false);
    expect(isPublicHttpsUrl("ftp://example.com/a.pdf")).toBe(false);
    expect(isPublicHttpsUrl("https://user:pass@example.com/a.pdf")).toBe(false);
  });

  it("rejects links into the server's own network", () => {
    for (const url of [
      "https://localhost/a",
      "https://db.internal/a",
      "https://printer.local/a",
      "https://intranet/a",
      "https://127.0.0.1/a",
      "https://10.1.2.3/a",
      "https://172.16.0.9/a",
      "https://172.31.255.1/a",
      "https://192.168.1.1/a",
      "https://169.254.169.254/latest/meta-data",
      "https://100.64.0.1/a",
      "https://0.0.0.0/a",
      "https://2130706433/a",
      "https://0x7f.0.0.1/a",
      "https://[::1]/a",
      "https://[fd00::1]/a",
      "https://[fe80::1]/a",
      "https://[::ffff:127.0.0.1]/a",
    ]) {
      expect(isPublicHttpsUrl(url), url).toBe(false);
    }
  });

  it("keeps public addresses next to the private ranges", () => {
    expect(isPublicHttpsUrl("https://172.15.0.1/a")).toBe(true);
    expect(isPublicHttpsUrl("https://172.32.0.1/a")).toBe(true);
    expect(isPublicHttpsUrl("https://[2606:4700::1111]/a")).toBe(true);
  });
});
