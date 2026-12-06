// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { installNativeDownloads, isFileDownloadLink } from "./nativeDownloads";

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("Android app downloads", () => {
  let undo: (() => void) | undefined;
  afterEach(() => {
    undo?.();
    undo = undefined;
    document.body.innerHTML = "";
  });

  const fakeFetch = (text: string) =>
    vi.fn(async () => ({ blob: async () => new Blob([text], { type: "text/csv" }) }));

  it("a file link is one with `download` and a blob: or data: address", () => {
    const a = document.createElement("a");
    a.href = "blob:https://app/1";
    expect(isFileDownloadLink(a)).toBe(false);
    a.setAttribute("download", "x.csv");
    expect(isFileDownloadLink(a)).toBe(true);
    a.href = "https://example.com/file.pdf";
    expect(isFileDownloadLink(a)).toBe(false);
    expect(isFileDownloadLink(null)).toBe(false);
  });

  it("window.saveAs (jsPDF save, Excel writeFile) hands the file to the app", () => {
    const save = vi.fn();
    undo = installNativeDownloads(window, save, fakeFetch(""));
    const blob = new Blob(["pdf"]);
    (window as unknown as { saveAs: (b: Blob, n?: string) => void }).saveAs(blob, "ledger.pdf");
    expect(save).toHaveBeenCalledWith(blob, "ledger.pdf");
  });

  it("a made-up link clicked from code (CSV / backup export) is saved, not followed", async () => {
    const save = vi.fn();
    const fetchFile = fakeFetch("a,b");
    undo = installNativeDownloads(window, save, fetchFile);
    const a = document.createElement("a");
    a.href = "blob:https://app/2";
    a.download = "audit.csv";
    a.click();
    await flush();
    expect(fetchFile).toHaveBeenCalledWith("blob:https://app/2");
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][1]).toBe("audit.csv");
  });

  it("a tap on a download link on the page is saved once", async () => {
    const save = vi.fn();
    undo = installNativeDownloads(window, save, fakeFetch("x"));
    document.body.innerHTML = `<a id="l" download="bill.pdf" href="data:text/plain,x"><span id="s">Get</span></a>`;
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
    document.getElementById("s")!.dispatchEvent(ev);
    await flush();
    expect(ev.defaultPrevented).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][1]).toBe("bill.pdf");
  });

  it("an ordinary link still works, and uninstall puts everything back", () => {
    const save = vi.fn();
    const clicked = vi.fn();
    undo = installNativeDownloads(window, save, fakeFetch(""));
    const a = document.createElement("a");
    a.href = "https://wa.me/919999999999";
    a.addEventListener("click", (e) => {
      e.preventDefault();
      clicked();
    });
    a.click();
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
    undo();
    undo = undefined;
    expect((window as unknown as { saveAs?: unknown }).saveAs).toBeUndefined();
  });
});
