/**
 * Settings → Save writes only what was changed on this screen.
 *
 * The Settings page loads the shop's settings once and used to write every column back whole.
 * A Settings window left open (or opened on old cached data) then undid whatever was saved
 * meanwhile: settings the owner copied from the main shop, the Pine Labs switch, GST filing
 * marks (Patel R Choice review, Nov 2026).
 *
 * Now the save reads the row again and changes only the keys the user changed since the form
 * was loaded; everything else keeps the value the database has now.
 */
type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** One JSON column: the database's value now, with the keys changed on the form applied. */
export function mergeChangedKeys(baseline: unknown, form: unknown, fresh: unknown): Json {
  const b = isObj(baseline) ? baseline : {};
  const f = isObj(form) ? form : {};
  const out: Json = { ...(isObj(fresh) ? fresh : {}) };
  for (const key of new Set([...Object.keys(b), ...Object.keys(f)])) {
    if (same(b[key], f[key])) continue; // not touched here: the database's value stays
    if (key in f && f[key] !== undefined) out[key] = f[key];
    else delete out[key];
  }
  return out;
}

/**
 * The row to write. `jsonColumns` are merged key by key; `plainColumns` are written only when
 * changed on the form. With no row in the database yet (`fresh` null) the whole form is written.
 * With a row but no loaded form (`baseline` null) nothing is blanked: only filled values go over the row.
 */
export function buildSettingsSavePatch<T extends Json>(
  baseline: T | null,
  form: T,
  fresh: Json | null,
  columns: { json: ReadonlyArray<keyof T & string>; plain: ReadonlyArray<keyof T & string> },
): Json {
  const patch: Json = {};
  if (!fresh) {
    for (const c of [...columns.plain, ...columns.json]) patch[c] = form[c];
    return patch;
  }
  if (!baseline) {
    // The row exists but the form never loaded it (slow or failed load, JOCKEY STORE Dec 2026):
    // the form is mostly blank, so writing it whole wiped the business details and every setting.
    // Only fill what the form has, and never blank a value the database holds.
    for (const c of columns.plain) {
      const v = form[c];
      if (typeof v === "string" ? v.trim() !== "" : v != null) {
        if (!same(v, fresh[c])) patch[c] = v;
      }
    }
    for (const c of columns.json) {
      const f = isObj(form[c]) ? (form[c] as Json) : {};
      const merged: Json = { ...(isObj(fresh[c]) ? (fresh[c] as Json) : {}) };
      for (const [k, v] of Object.entries(f)) if (v !== undefined) merged[k] = v;
      if (!same(merged, fresh[c])) patch[c] = merged;
    }
    return patch;
  }
  for (const c of columns.plain) {
    if (!same(baseline[c], form[c])) patch[c] = form[c];
  }
  for (const c of columns.json) {
    const merged = mergeChangedKeys(baseline[c], form[c], fresh[c]);
    if (!same(merged, fresh[c])) patch[c] = merged;
  }
  return patch;
}
