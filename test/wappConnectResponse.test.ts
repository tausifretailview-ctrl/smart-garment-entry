import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildWappConnectPdfServeUrl,
  classifyWappConnectResponse,
  extractInvoicePdfStoragePath,
  extractWappConnectErrorMessage,
  isAllowedWappConnectPdfPath,
  newWappConnectPdfPath,
  normalizeWappConnectFileUrl,
} from "../supabase/functions/_shared/wappConnectResponse.ts";

describe("extractWappConnectErrorMessage", () => {
  it("detects body status 400 on HTTP 200 responses", () => {
    expect(
      extractWappConnectErrorMessage({
        status: "400",
        message: "unsupported media type: eyJhbGciOiJIUzI1NiJ9",
      }),
    ).toBe("unsupported media type: eyJhbGciOiJIUzI1NiJ9");
  });

  it("returns undefined for successful provider payloads", () => {
    expect(extractWappConnectErrorMessage({ status: "200", message: "ok" })).toBeUndefined();
    expect(
      extractWappConnectErrorMessage({ data: { connStatus: true, messageIDs: ["abc"] } }),
    ).toBeUndefined();
  });

  it("detects connStatus false in nested data", () => {
    expect(
      extractWappConnectErrorMessage({ data: { connStatus: false, message: "not connected" } }),
    ).toBe("not connected");
  });
});

describe("classifyWappConnectResponse", () => {
  it("fails when HTTP is 200 but provider status is 400", () => {
    const result = classifyWappConnectResponse(200, {
      status: "400",
      message: "unsupported media type",
    });
    expect(result.success).toBe(false);
    expect(result.error).toBe("unsupported media type");
  });

  it("fails on non-2xx HTTP", () => {
    const result = classifyWappConnectResponse(502, { message: "bad gateway" });
    expect(result.success).toBe(false);
    expect(result.error).toBe("WappConnect request failed (HTTP 502)");
  });
});

describe("buildWappConnectPdfServeUrl", () => {
  it("builds a stable functions URL with encoded path", () => {
    const orgId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    const path = `${orgId}/wappconnect/1710000000000_Invoice.pdf`;
    expect(buildWappConnectPdfServeUrl("https://example.supabase.co", path)).toBe(
      `https://example.supabase.co/functions/v1/serve-wappconnect-pdf/1710000000000_Invoice.pdf?path=${encodeURIComponent(path)}`,
    );
    expect(buildWappConnectPdfServeUrl("https://example.supabase.co", path, "anon-key")).toBe(
      `https://example.supabase.co/functions/v1/serve-wappconnect-pdf/1710000000000_Invoice.pdf?path=${encodeURIComponent(path)}&apikey=anon-key`,
    );
  });
});

describe("isAllowedWappConnectPdfPath", () => {
  it("allows only org/wappconnect/*.pdf paths", () => {
    const orgId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    expect(isAllowedWappConnectPdfPath(`${orgId}/wappconnect/171_Invoice.pdf`)).toBe(true);
    expect(isAllowedWappConnectPdfPath(`${orgId}/invoices/171_Invoice.pdf`)).toBe(false);
    expect(isAllowedWappConnectPdfPath("../wappconnect/x.pdf")).toBe(false);
  });
});

describe("extractInvoicePdfStoragePath", () => {
  const orgId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  const storagePath = `${orgId}/wappconnect/171_Invoice.pdf`;

  it("extracts path from signed storage URL", () => {
    const signed =
      `https://lkbbrqcs.supabase.co/storage/v1/object/sign/invoice-pdfs/${encodeURIComponent(storagePath)}?token=eyJhbGci`;
    expect(extractInvoicePdfStoragePath(signed)).toBe(storagePath);
  });

  it("extracts path from serve-wappconnect-pdf URL", () => {
    const serveUrl = buildWappConnectPdfServeUrl("https://example.supabase.co", storagePath);
    expect(extractInvoicePdfStoragePath(serveUrl)).toBe(storagePath);
  });
});

describe("normalizeWappConnectFileUrl", () => {
  const orgId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  const storagePath = `${orgId}/wappconnect/171_Invoice.pdf`;
  const supabaseUrl = "https://example.supabase.co";

  it("rewrites signed storage URLs to serve-wappconnect-pdf", () => {
    const signed =
      `https://example.supabase.co/storage/v1/object/sign/invoice-pdfs/${encodeURIComponent(storagePath)}?token=abc`;
    expect(normalizeWappConnectFileUrl(supabaseUrl, signed)).toBe(
      buildWappConnectPdfServeUrl(supabaseUrl, storagePath),
    );
  });
});

/** Review B27: the shared PDF links open without a login, so their names must not be guessable. */
describe("newWappConnectPdfPath", () => {
  const orgId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  it("a random name the serve function accepts, never the upload time", () => {
    const a = newWappConnectPdfPath(orgId, "Invoice INV/26-27/101.pdf");
    const b = newWappConnectPdfPath(orgId, "Invoice INV/26-27/101.pdf");
    expect(a).not.toBe(b);
    expect(a).toMatch(new RegExp(`^${orgId}/wappconnect/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_Invoice_INV_26-27_101\\.pdf$`));
    expect(isAllowedWappConnectPdfPath(a)).toBe(true);
    expect(isAllowedWappConnectPdfPath(newWappConnectPdfPath(orgId, "ledger"))).toBe(true);
    expect(isAllowedWappConnectPdfPath(newWappConnectPdfPath(orgId, null))).toBe(true);
  });

  it("every WappConnect upload uses it", () => {
    for (const f of ["src/utils/wappConnectPdfUrl.ts", "supabase/functions/_shared/wappConnectSend.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src).toContain("newWappConnectPdfPath(organizationId, filename)");
      expect(src).not.toMatch(/wappconnect\/\$\{timestamp\}/);
    }
  });
});
