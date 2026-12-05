/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = { native: true, plugins: new Set(["Filesystem", "Share"]) };
const writeFile = vi.fn(async (o: { path: string; directory: string }) => ({ uri: `file:///${o.directory}/${o.path}` }));
const share = vi.fn(async (_o: unknown) => ({}));
const toastError = vi.fn();
const toastSuccess = vi.fn();

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => state.native,
    isPluginAvailable: (n: string) => state.plugins.has(n),
  },
}));
vi.mock("@capacitor/filesystem", () => ({
  Directory: { Cache: "CACHE", Documents: "DOCUMENTS" },
  Filesystem: {
    writeFile: (o: { path: string; directory: string }) => writeFile(o),
    checkPermissions: async () => ({ publicStorage: "granted" }),
    requestPermissions: async () => ({ publicStorage: "granted" }),
  },
}));
vi.mock("@capacitor/share", () => ({ Share: { share: (o: unknown) => share(o) } }));
vi.mock("sonner", () => ({ toast: { error: (...a: unknown[]) => toastError(...a), success: (...a: unknown[]) => toastSuccess(...a) } }));

import { nativeFilesSupported, safeNativeFileName, saveFileNative, shareFileNative, shareFilesNative } from "./nativeFiles";

const pdf = () => new Blob(["%PDF-1.4"], { type: "application/pdf" });

beforeEach(() => {
  state.native = true;
  state.plugins = new Set(["Filesystem", "Share"]);
  writeFile.mockClear();
  share.mockClear();
  toastError.mockClear();
  toastSuccess.mockClear();
});

describe("PDFs in the Android app", () => {
  it("Send: the file goes to the cache and Android's share sheet opens with it", async () => {
    await expect(shareFileNative(pdf(), "Ledger-RAJ.pdf", "Your statement")).resolves.toBe("shared");
    expect(writeFile).toHaveBeenCalledWith(expect.objectContaining({ path: "Ledger-RAJ.pdf", directory: "CACHE" }));
    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({ files: ["file:///CACHE/Ledger-RAJ.pdf"], text: "Your statement" }),
    );
  });

  it("Download: saved in Documents/EzzyERP and the user is told where", async () => {
    await expect(saveFileNative(pdf(), "Order SO/1.pdf")).resolves.toBe("downloaded");
    expect(writeFile).toHaveBeenCalledWith(
      expect.objectContaining({ path: "EzzyERP/Order SO_1.pdf", directory: "DOCUMENTS", recursive: true }),
    );
    expect(toastSuccess).toHaveBeenCalledWith("Saved in Documents/EzzyERP", expect.objectContaining({ description: "Order SO_1.pdf" }));
  });

  it("Send several files: all go to one share sheet (catalogue in parts)", async () => {
    await expect(
      shareFilesNative([{ blob: pdf(), name: "Cat_Part1of2.pdf" }, { blob: pdf(), name: "Cat_Part2of2.pdf" }], "Catalogue"),
    ).resolves.toBe("shared");
    expect(share).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({ files: ["file:///CACHE/Cat_Part1of2.pdf", "file:///CACHE/Cat_Part2of2.pdf"] }),
    );
  });

  it("closing the share sheet is not an error", async () => {
    share.mockRejectedValueOnce(new Error("Share canceled"));
    await expect(shareFileNative(pdf(), "a.pdf")).rejects.toMatchObject({ name: "AbortError" });
  });

  it("an older app without the plugins says to update, quietly for the caller", async () => {
    state.plugins = new Set();
    expect(nativeFilesSupported()).toBe(false);
    await expect(saveFileNative(pdf(), "a.pdf")).rejects.toMatchObject({ name: "AbortError" });
    expect(toastError).toHaveBeenCalledWith("Update the EzzyERP app to save or send PDFs", expect.anything());
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("file names are safe for phone storage", () => {
    expect(safeNativeFileName('INV/26-27/5: "A"')).toBe("INV_26-27_5_ _A_");
    expect(safeNativeFileName("  ")).toBe("document");
  });
});
