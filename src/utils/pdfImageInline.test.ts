import { afterEach, describe, expect, it, vi } from "vitest";
import {
  __clearVerifiedImageCacheForTests,
  fetchVerifiedImage,
  isCompleteImageBytes,
} from "@/utils/pdfImageInline";

const jpeg = (complete: boolean) =>
  new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, ...(complete ? [0xff, 0xd9] : [7, 8])]);
const png = (complete: boolean) =>
  new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3,
    ...(complete ? [0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82] : [9, 9, 9, 9]),
  ]);

describe("isCompleteImageBytes", () => {
  it("spots a cut-short JPEG / PNG", () => {
    expect(isCompleteImageBytes(jpeg(true))).toBe(true);
    expect(isCompleteImageBytes(jpeg(false))).toBe(false);
    expect(isCompleteImageBytes(png(true))).toBe(true);
    expect(isCompleteImageBytes(png(false))).toBe(false);
  });
});

describe("fetchVerifiedImage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    __clearVerifiedImageCacheForTests();
  });

  const response = (bytes: Uint8Array, length = bytes.length) =>
    new Response(bytes, { headers: { "content-type": "image/jpeg", "content-length": String(length) } });

  it("retries a half-downloaded logo and keeps the whole copy", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response(jpeg(false)))
      .mockResolvedValueOnce(response(jpeg(true)));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("Image", undefined);
    const r = await fetchVerifiedImage("https://x.test/logo.jpg");
    expect(r.status).toBe("ok");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1].cache).toBe("reload");
    // second bill: no download
    await fetchVerifiedImage("https://x.test/logo.jpg");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("marks a logo that never arrives whole as broken", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => response(jpeg(false))));
    expect((await fetchVerifiedImage("https://x.test/b.jpg")).status).toBe("broken");
  });

  it("leaves a logo it cannot download (CORS/offline) to html2canvas", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    expect((await fetchVerifiedImage("https://x.test/c.jpg")).status).toBe("unavailable");
  });
});
