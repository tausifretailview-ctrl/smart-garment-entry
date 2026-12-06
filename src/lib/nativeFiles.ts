import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { toast } from "sonner";

/**
 * Saving and sending files inside the EzzyERP / Field Sales Android apps (Dec 2026).
 *
 * The app is a WebView: it has no share sheet for files (navigator.share), it ignores a
 * download link (<a download>), and window.print() does nothing. So "Download PDF" and
 * "Send PDF" did nothing on the phone app. From app 1.4.0 the Filesystem and Share plugins are
 * in the app: a download is saved to Documents/EzzyERP and "send" opens Android's share sheet
 * (WhatsApp, Gmail, Drive…). An older app has no plugins and is told to update.
 *
 * The plugins are imported statically: a Capacitor plugin is a Proxy that answers `then`, so
 * it must never be returned from an async function or awaited itself.
 */

/** Folder under Documents where the phone app saves downloads. */
export const NATIVE_DOWNLOAD_FOLDER = "EzzyERP";

function pluginAvailable(name: string): boolean {
  try {
    return typeof Capacitor.isPluginAvailable === "function" && Capacitor.isPluginAvailable(name);
  } catch {
    return false;
  }
}

/** Running inside the Android / iOS app (not a browser). */
export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** The app can save and share files (app 1.4.0 or later). */
export function nativeFilesSupported(): boolean {
  return isNativeApp() && pluginAvailable("Filesystem") && pluginAvailable("Share");
}

/** A file name that is safe on Android storage. */
export function safeNativeFileName(name: string): string {
  const cleaned = String(name ?? "")
    .split("")
    .map((ch) => (ch.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(ch) ? "_" : ch))
    .join("")
    .replace(/_+/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "document";
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the file"));
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
}

function abortError(message: string): Error {
  const err = new Error(message);
  err.name = "AbortError";
  return err;
}

const isShareCancel = (err: unknown) => /cancel/i.test(String((err as Error)?.message ?? err ?? ""));

/** Tell the user of an older app why nothing happened. Thrown as AbortError so callers stay quiet. */
export function nativeAppUpdateNeeded(): Error {
  toast.error("Update the EzzyERP app to save or send PDFs", {
    description: "This version of the app cannot save files. Install the latest app from your shop.",
    duration: 8000,
  });
  return abortError("app-update-needed");
}

async function writeToCache(blob: Blob, fileName: string): Promise<string> {
  const data = await blobToBase64(blob);
  const res = await Filesystem.writeFile({ path: fileName, data, directory: Directory.Cache });
  return res.uri;
}

/** Android share sheet with the file (WhatsApp, Gmail, Drive…). */
export async function shareFileNative(blob: Blob, fileName: string, text?: string): Promise<"shared"> {
  if (!nativeFilesSupported()) throw nativeAppUpdateNeeded();
  const name = safeNativeFileName(fileName);
  const uri = await writeToCache(blob, name);
  try {
    await Share.share({ title: name, text, files: [uri], dialogTitle: "Send" });
  } catch (err) {
    if (isShareCancel(err)) throw abortError("share-cancelled");
    throw err;
  }
  return "shared";
}

/** Android share sheet with a text or link, no file (a bill's link to any app). */
export async function shareTextNative(opts: { title?: string; text?: string; url?: string }): Promise<"shared"> {
  if (!nativeFilesSupported()) throw nativeAppUpdateNeeded();
  try {
    await Share.share({ title: opts.title, text: opts.text, url: opts.url, dialogTitle: "Send" });
  } catch (err) {
    if (isShareCancel(err)) throw abortError("share-cancelled");
    throw err;
  }
  return "shared";
}

/** Android share sheet with several files at once (a catalogue made in parts). */
export async function shareFilesNative(files: Array<{ blob: Blob; name: string }>, text?: string): Promise<"shared"> {
  if (!nativeFilesSupported()) throw nativeAppUpdateNeeded();
  const uris: string[] = [];
  for (const f of files) uris.push(await writeToCache(f.blob, safeNativeFileName(f.name)));
  try {
    await Share.share({ title: text, text, files: uris, dialogTitle: "Send" });
  } catch (err) {
    if (isShareCancel(err)) throw abortError("share-cancelled");
    throw err;
  }
  return "shared";
}

/** Save to Documents/EzzyERP; the toast offers to open / send it. */
export async function saveFileNative(blob: Blob, fileName: string): Promise<"downloaded"> {
  if (!nativeFilesSupported()) throw nativeAppUpdateNeeded();
  const name = safeNativeFileName(fileName);
  const data = await blobToBase64(blob);
  try {
    // Android 10 and older ask for storage permission; newer phones say granted.
    const perm = await Filesystem.checkPermissions();
    if (perm.publicStorage !== "granted") await Filesystem.requestPermissions();
  } catch {
    /* the write below says if it is not allowed */
  }
  try {
    await Filesystem.writeFile({
      path: `${NATIVE_DOWNLOAD_FOLDER}/${name}`,
      data,
      directory: Directory.Documents,
      recursive: true,
    });
  } catch {
    // Storage refused (or a phone without a Documents folder): send it instead, so it can be saved from there.
    return shareFileNative(blob, name).then(() => "downloaded" as const);
  }
  toast.success(`Saved in Documents/${NATIVE_DOWNLOAD_FOLDER}`, {
    description: name,
    duration: 6000,
    action: {
      label: "Open / Send",
      onClick: () => {
        void shareFileNative(blob, name).catch(() => undefined);
      },
    },
  });
  return "downloaded";
}
