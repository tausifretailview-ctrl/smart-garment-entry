/**
 * Field Sales Android app (product flavor "fieldsales"): after `npx cap sync android`, write its
 * own capacitor.config.json next to the owner one, opening the salesman app instead of the owner
 * dashboard, with the Field Sales orange splash / status bar.
 *
 *   npm run build:android                                  → any shop (salesman picks the shop, then signs in)
 *   CAPACITOR_ORG_SLUG=ella-noor npm run build:android     → opens that shop's Field Sales login
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "android/app/src/main/assets/capacitor.config.json");
const dest = path.join(root, "android/app/src/fieldsales/assets/capacitor.config.json");
const FIELD_SALES_ORANGE = "#F97316";

export function fieldSalesStartUrl(ownerUrl, slugRaw = "") {
  const origin = new URL(ownerUrl).origin;
  const slug = String(slugRaw).trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
  return slug ? `${origin}/${slug}/field-sales?app=fieldsales` : `${origin}/?app=fieldsales`;
}

export function fieldSalesCapacitorConfig(ownerConfig, slugRaw = "") {
  const cfg = structuredClone(ownerConfig);
  cfg.appId = `${cfg.appId}.fieldsales`;
  cfg.appName = "Field Sales";
  cfg.server = { ...(cfg.server ?? {}), url: fieldSalesStartUrl(cfg.server?.url ?? "https://app.inventoryshop.in", slugRaw) };
  cfg.plugins = {
    ...(cfg.plugins ?? {}),
    SplashScreen: { ...(cfg.plugins?.SplashScreen ?? {}), backgroundColor: FIELD_SALES_ORANGE },
    StatusBar: { ...(cfg.plugins?.StatusBar ?? {}), backgroundColor: FIELD_SALES_ORANGE },
  };
  return cfg;
}

const dispatchDest = path.join(root, "android/app/src/dispatch/assets/capacitor.config.json");
const DISPATCH_GREEN = "#047857";

export function dispatchStartUrl(ownerUrl, slugRaw = "") {
  const origin = new URL(ownerUrl).origin;
  const slug = String(slugRaw).trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
  return slug ? `${origin}/${slug}/dispatch-app?app=dispatch` : `${origin}/?app=dispatch`;
}

/** Dispatch Android app (product flavor "dispatch"): green, opens the Dispatch app. */
export function dispatchCapacitorConfig(ownerConfig, slugRaw = "") {
  const cfg = structuredClone(ownerConfig);
  cfg.appId = `${cfg.appId}.dispatch`;
  cfg.appName = "Dispatch";
  cfg.server = { ...(cfg.server ?? {}), url: dispatchStartUrl(cfg.server?.url ?? "https://app.inventoryshop.in", slugRaw) };
  cfg.plugins = {
    ...(cfg.plugins ?? {}),
    SplashScreen: { ...(cfg.plugins?.SplashScreen ?? {}), backgroundColor: DISPATCH_GREEN },
    StatusBar: { ...(cfg.plugins?.StatusBar ?? {}), backgroundColor: DISPATCH_GREEN },
  };
  return cfg;
}

const leadsDest = path.join(root, "android/app/src/leads/assets/capacitor.config.json");
const LEADS_DARK = "#24103A";

export function leadsStartUrl(ownerUrl, slugRaw = "") {
  const origin = new URL(ownerUrl).origin;
  const slug = String(slugRaw).trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
  return slug ? `${origin}/${slug}/leads-app?app=leads` : `${origin}/?app=leads`;
}

/** Leads Android app (product flavor "leads"): dark violet, opens the Leads app. */
export function leadsCapacitorConfig(ownerConfig, slugRaw = "") {
  const cfg = structuredClone(ownerConfig);
  cfg.appId = `${cfg.appId}.leads`;
  cfg.appName = "Leads";
  cfg.server = { ...(cfg.server ?? {}), url: leadsStartUrl(cfg.server?.url ?? "https://app.inventoryshop.in", slugRaw) };
  cfg.plugins = {
    ...(cfg.plugins ?? {}),
    SplashScreen: { ...(cfg.plugins?.SplashScreen ?? {}), backgroundColor: LEADS_DARK },
    StatusBar: { ...(cfg.plugins?.StatusBar ?? {}), backgroundColor: LEADS_DARK },
  };
  return cfg;
}

const whatsappDest = path.join(root, "android/app/src/whatsapp/assets/capacitor.config.json");
const MESSAGES_GREEN = "#075E54";

export function whatsappStartUrl(ownerUrl, slugRaw = "") {
  const origin = new URL(ownerUrl).origin;
  const slug = String(slugRaw).trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
  return slug ? `${origin}/${slug}/whatsapp-app?app=whatsapp` : `${origin}/?app=whatsapp`;
}

/** Ezzy Messages Android app (product flavor "whatsapp"): dark green, opens the WhatsApp phone app. */
export function whatsappCapacitorConfig(ownerConfig, slugRaw = "") {
  const cfg = structuredClone(ownerConfig);
  cfg.appId = `${cfg.appId}.whatsapp`;
  cfg.appName = "Ezzy Messages";
  cfg.server = { ...(cfg.server ?? {}), url: whatsappStartUrl(cfg.server?.url ?? "https://app.inventoryshop.in", slugRaw) };
  cfg.plugins = {
    ...(cfg.plugins ?? {}),
    SplashScreen: { ...(cfg.plugins?.SplashScreen ?? {}), backgroundColor: MESSAGES_GREEN },
    StatusBar: { ...(cfg.plugins?.StatusBar ?? {}), backgroundColor: MESSAGES_GREEN },
  };
  return cfg;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!fs.existsSync(src)) {
    console.error("android/app/src/main/assets/capacitor.config.json not found. Run: npx cap sync android");
    process.exit(1);
  }
  const owner = JSON.parse(fs.readFileSync(src, "utf8"));
  const cfg = fieldSalesCapacitorConfig(owner, process.env.CAPACITOR_ORG_SLUG ?? process.env.VITE_BUNDLED_ORG_SLUG ?? "");
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, `${JSON.stringify(cfg, null, "\t")}\n`);
  console.log(`Field Sales app config → ${path.relative(root, dest)} (opens ${cfg.server.url})`);
  const dispatchCfg = dispatchCapacitorConfig(owner, process.env.CAPACITOR_ORG_SLUG ?? process.env.VITE_BUNDLED_ORG_SLUG ?? "");
  fs.mkdirSync(path.dirname(dispatchDest), { recursive: true });
  fs.writeFileSync(dispatchDest, `${JSON.stringify(dispatchCfg, null, "\t")}\n`);
  console.log(`Dispatch app config → ${path.relative(root, dispatchDest)} (opens ${dispatchCfg.server.url})`);
  const leadsCfg = leadsCapacitorConfig(owner, process.env.CAPACITOR_ORG_SLUG ?? process.env.VITE_BUNDLED_ORG_SLUG ?? "");
  fs.mkdirSync(path.dirname(leadsDest), { recursive: true });
  fs.writeFileSync(leadsDest, `${JSON.stringify(leadsCfg, null, "\t")}\n`);
  console.log(`Leads app config → ${path.relative(root, leadsDest)} (opens ${leadsCfg.server.url})`);
  const whatsappCfg = whatsappCapacitorConfig(owner, process.env.CAPACITOR_ORG_SLUG ?? process.env.VITE_BUNDLED_ORG_SLUG ?? "");
  fs.mkdirSync(path.dirname(whatsappDest), { recursive: true });
  fs.writeFileSync(whatsappDest, `${JSON.stringify(whatsappCfg, null, "\t")}\n`);
  console.log(`Ezzy Messages app config → ${path.relative(root, whatsappDest)} (opens ${whatsappCfg.server.url})`);
}
