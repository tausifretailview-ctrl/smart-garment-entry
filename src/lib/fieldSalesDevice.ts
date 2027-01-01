/**
 * Field Sales: one phone per salesman login (Dec 2026, SQL 116).
 *
 * The owner sometimes signed in to the Field Sales app with a salesman's login on the owner's
 * phone, and that phone's location went into the salesman's route. The first phone that opens the
 * app with a salesman login becomes his phone (claim_salesman_device); any other phone is shown
 * "used on another phone" and the server keeps no location points from it. The owner frees the
 * login with Reset phone in Salesman Locations.
 *
 * A phone is known by its Android id in the app (Device plugin, from APK 1.6): it stays the same
 * when the app is uninstalled and installed again on the same phone (Dec 2026: a salesman who
 * reinstalled the app was shown "used on another phone"). Without the plugin (older APK, a
 * browser) it is a random id kept in this app's storage, which a reinstall loses.
 */

const DEVICE_ID_KEY = "ezzy_field_sales_device_id";
/** The phone's random id from before the Android id (kept for every shop of the salesman). */
const OLD_DEVICE_ID_KEY = "ezzy_field_sales_old_device_id";
let memoryId: string | null = null;

function randomId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch {
    /* fall through */
  }
  return `fs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}`;
}

/** This phone's id (made once and kept). */
export function getFieldSalesDeviceId(): string {
  try {
    const saved = localStorage.getItem(DEVICE_ID_KEY);
    if (saved && saved.length >= 8) return saved;
    const id = randomId();
    localStorage.setItem(DEVICE_ID_KEY, id);
    return id;
  } catch {
    // No storage (private window): one id for this visit.
    if (!memoryId) memoryId = randomId();
    return memoryId;
  }
}

/** Android's id for this app on this phone (same after a reinstall), or null without the plugin. */
export async function nativeFieldSalesDeviceId(
  device: { getId: () => Promise<{ identifier?: string | null }> } | null | undefined,
): Promise<string | null> {
  if (!device) return null;
  try {
    const { identifier } = await device.getId();
    const id = String(identifier ?? "").trim();
    // "and-" + Android id (16 hex); refuse empty / placeholder ids.
    if (id.length < 6 || /^(unknown|0+)$/i.test(id)) return null;
    return `and-${id}`.slice(0, 100);
  } catch {
    return null;
  }
}

/**
 * The id this phone uses: the Android id when the app has it, else the stored random id. When the
 * phone was set up with its old random id, that id comes back as `previous`, so the server can
 * move the login to the Android id without a Reset phone (claimFieldSalesDeviceWithMove).
 *
 * The old id is kept for good (OLD_DEVICE_ID_KEY) and sent every time, not only until the first
 * move: a salesman of two shops (Jindal Trading and DEEJAY & SONS, Dec 2026) had his phone set up
 * in both shops with the old id. The first shop he opened moved to the Android id and the old id
 * was forgotten, so the second shop still held the old id and showed "Login used on another
 * phone". The server moves a shop only when the old id is the one set there, so sending it again
 * is harmless.
 */
export async function resolveFieldSalesDeviceId(
  device: { getId: () => Promise<{ identifier?: string | null }> } | null | undefined,
): Promise<{ id: string; previous: string | null }> {
  const native = await nativeFieldSalesDeviceId(device);
  if (!native) return { id: getFieldSalesDeviceId(), previous: null };
  let saved: string | null = null;
  let old: string | null = null;
  try {
    saved = localStorage.getItem(DEVICE_ID_KEY);
    old = localStorage.getItem(OLD_DEVICE_ID_KEY);
  } catch {
    saved = null;
  }
  if (saved && saved.length >= 8 && saved !== native) {
    old = saved;
    try {
      localStorage.setItem(OLD_DEVICE_ID_KEY, saved);
    } catch {
      /* sent this time only */
    }
  }
  if (!saved || saved === native) rememberFieldSalesDeviceId(native);
  const previous = old && old.length >= 8 && old !== native ? old : null;
  return { id: native, previous };
}

/** Keep this id as the phone's id (after the server accepted it). */
export function rememberFieldSalesDeviceId(id: string): void {
  try {
    // The random id it replaces is kept: another shop of the salesman may still have it (SQL 187).
    const before = localStorage.getItem(DEVICE_ID_KEY);
    if (before && before.length >= 8 && before !== id && !before.startsWith("and-")) {
      localStorage.setItem(OLD_DEVICE_ID_KEY, before);
    }
    localStorage.setItem(DEVICE_ID_KEY, id);
  } catch {
    /* not remembered: the Android id is read again next time */
  }
}

/** A name the owner can recognise: "Android 14 · SM-A146B · app" / "iPhone · browser". */
export function fieldSalesDeviceLabel(userAgent: string, isNativeApp: boolean): string {
  const ua = userAgent || "";
  const parts: string[] = [];
  const android = /Android\s+([\d.]+)(?:;\s*([^;)]+))?/i.exec(ua);
  if (android) {
    parts.push(`Android ${android[1].split(".")[0]}`);
    const model = (android[2] || "").replace(/\s*Build\/.*$/i, "").trim();
    // Chrome hides the model ("K") on newer Android.
    if (model && model.length > 1 && !/^(wv|mobile|linux|u)$/i.test(model)) parts.push(model);
  } else if (/iPhone|iPad/i.test(ua)) {
    parts.push(/iPad/i.test(ua) ? "iPad" : "iPhone");
  } else if (/Windows/i.test(ua)) {
    parts.push("Windows computer");
  } else if (/Macintosh/i.test(ua)) {
    parts.push("Mac");
  } else {
    parts.push("Phone");
  }
  parts.push(isNativeApp ? "app" : "browser");
  return parts.join(" · ").slice(0, 80);
}

export type FieldSalesDeviceClaim =
  /** `extra`: an extra device of the login (SQL 243, Employee Master "Phones allowed"): orders yes, location no. */
  | { status: "ok"; extra?: boolean }
  | {
      status: "other_device";
      deviceLabel: string | null;
      boundAt: string | null;
      lastSeenAt: string | null;
      /** SQL 243: how many devices the login may use (1 = main phone only). */
      maxDevices?: number | null;
    }
  /** Not a field sales login, or SQL 116 not run yet: nothing to check. */
  | { status: "not_checked" };

type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;

/** True when the server does not have SQL 116 yet (the app then works as before). */
export function isMissingDeviceCheck(error: { message?: string; code?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "PGRST202" || /claim_salesman_device|could not find the function/i.test(String(error.message ?? ""));
}

/**
 * Ask the server whether this phone may use the login. A network error throws (the caller keeps
 * its last answer); a server without SQL 116 answers "not_checked".
 */
export async function claimFieldSalesDevice(
  rpc: Rpc,
  organizationId: string,
  deviceId: string,
  deviceLabel: string,
): Promise<FieldSalesDeviceClaim> {
  const { data, error } = await rpc("claim_salesman_device", {
    p_organization_id: organizationId,
    p_device_id: deviceId,
    p_device_label: deviceLabel,
  });
  if (error) {
    if (isMissingDeviceCheck(error)) return { status: "not_checked" };
    throw new Error(error.message || "Could not check this phone");
  }
  return parseClaim(data);
}

function parseClaim(data: unknown): FieldSalesDeviceClaim {
  const row = (data ?? {}) as {
    status?: string;
    extra?: boolean;
    device_label?: string | null;
    bound_at?: string | null;
    last_seen_at?: string | null;
    max_devices?: number | null;
  };
  if (row.status === "ok") return row.extra === true ? { status: "ok", extra: true } : { status: "ok" };
  if (row.status === "other_device") {
    return {
      status: "other_device",
      deviceLabel: row.device_label ?? null,
      boundAt: row.bound_at ?? null,
      lastSeenAt: row.last_seen_at ?? null,
      ...(typeof row.max_devices === "number" ? { maxDevices: row.max_devices } : {}),
    };
  }
  return { status: "not_checked" };
}

/**
 * Ask with the Android id, moving the login over from the phone's old random id when that is the
 * phone set for it. The id the phone must use from now on comes back as `deviceId`: the Android
 * id, or (server without SQL 158) the old id, asked about the old way.
 */
export async function claimFieldSalesDeviceWithMove(
  rpc: Rpc,
  organizationId: string,
  ids: { id: string; previous: string | null },
  deviceLabel: string,
): Promise<{ claim: FieldSalesDeviceClaim; deviceId: string }> {
  if (!ids.previous) {
    return { claim: await claimFieldSalesDevice(rpc, organizationId, ids.id, deviceLabel), deviceId: ids.id };
  }
  const { data, error } = await rpc("claim_salesman_device", {
    p_organization_id: organizationId,
    p_device_id: ids.id,
    p_device_label: deviceLabel,
    p_previous_device_id: ids.previous,
  });
  if (error) {
    // SQL 158 not run: the server knows only the old id. Never "not checked" here.
    if (isMissingDeviceCheck(error)) {
      return { claim: await claimFieldSalesDevice(rpc, organizationId, ids.previous, deviceLabel), deviceId: ids.previous };
    }
    throw new Error(error.message || "Could not check this phone");
  }
  const claim = parseClaim(data);
  if (claim.status === "ok") rememberFieldSalesDeviceId(ids.id);
  return { claim, deviceId: ids.id };
}

const LAST_CLAIM_KEY = "ezzy_field_sales_device_claim";

/** The last answer for this login on this phone (used when offline). */
export function readLastDeviceClaim(orgId: string, userId: string): FieldSalesDeviceClaim["status"] | null {
  try {
    const raw = localStorage.getItem(`${LAST_CLAIM_KEY}:${orgId}:${userId}`);
    return raw === "ok" || raw === "other_device" || raw === "not_checked" ? raw : null;
  } catch {
    return null;
  }
}

export function saveLastDeviceClaim(orgId: string, userId: string, status: FieldSalesDeviceClaim["status"]): void {
  try {
    localStorage.setItem(`${LAST_CLAIM_KEY}:${orgId}:${userId}`, status);
  } catch {
    /* not remembered */
  }
}
