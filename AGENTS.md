# AGENTS.md

## Cursor Cloud specific instructions

### What this project is
EzzyERP — one Vite + React + TypeScript web app (multi-tenant retail POS / billing / inventory / accounting for Indian businesses), with thin Capacitor (Android) and Electron (Windows) wrappers; the web app is the primary surface. Package manager is **npm** (`package-lock.json`) and all `package.json` scripts call `npm run`. Never add a second lockfile — Vercel detects the package manager from whichever lockfile is present.

### Backend
- The sole backend is a **cloud-hosted Supabase project** (Postgres + Auth + RLS + Edge Functions), owned by Lovable. Credentials are committed in `.env` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`); no local backend needs to be started.
- That URL is the **live production** instance used by real tenants: do NOT create test users, organizations, or sample data against it. `supabase/migrations/*` are copies kept for review; applying them (SQL editor / Lovable pipeline) is separate from the Vercel build.
- Ezzy's shared WhatsApp key (`platform_settings.default_whatsapp_api`) is read only on the server: never copy it into a shop's `whatsapp_api_settings` row (shop admins can read it; a trigger from SQL 172 blanks it). A server function that sends for a shop uses `resolveOrgWhatsAppSendCredentials` (`supabase/functions/_shared/whatsappOrgCredentials.ts`). Inside a shop, `useUserRoles` counts only the shop's member role plus `platform_admin`, never an all-shops `user_roles` admin.
- New barcodes come from `generate_next_barcode(shop)` (SQL 175): for a shop group with Common barcode series on (Centralised settings) it is one group series (`org_group_next_barcode`, numbers below 10,000,000, can fill missing numbers), else the shop's own series (`generate_next_barcode_shop`). With the switch on, a trigger refuses a barcode another group shop uses for a different product name. Purchase → Add New Product with a product name the group already has gives the new price that barcode (`org_group_barcode_for_name`, SQL 176), and POS asks which price on scan. A barcode only another group shop has (Purchase search, Enter/scan or "Load & add") is copied into the shop with stock 0 (`org_group_product_by_barcode`, SQL 186).
- Common stock (SQL 213, Centralised settings): for a group with `share_stock` on, the same item in every shop carries one `product_variants.group_stock_key`; triggers copy new items to all shops and give every linked item the same `stock_qty` (and price / barcode / product detail changes). Don't write stock to linked rows yourself with the `app.group_stock_sync` flag set. Reset stock / reconcile are refused there (`reset_stock_from_transactions_shop` holds the old body).
- Common product master (SQL 231, `share_products`): the same item copy and links as Common stock (triggers use `org_items_group`), but `stock_qty` is never copied: copied items start at 0, linked items keep their own qty. `org_stock_group` still means Common stock only.
- Edge function source lives in `supabase/functions/`. Merging to `main` and the Vercel build do **not** deploy Deno functions — run `supabase functions deploy <name>` (or the team's pipeline), otherwise production keeps serving the old bundle.

### Running / building (commands live in `package.json`)
- Dev server: `npm run dev` → Vite on **port 8080** (host `::`).
- `vite.config.ts` must keep `envDir` pinned and wrap the Supabase stack plugin in `guardEnvDir()`: the sandbox plugin host hands plugin `configResolved` hooks a config whose `envDir` is unset, so the plugin's `loadEnv("production", config.envDir, ...)` throws and the dev server dies on boot.
- Build: `npm run build` (prod) or `npm run build:dev`. Preview a build with `npm run preview`.
- Lint: `npm run lint`. Thousands of pre-existing eslint errors (mostly `@typescript-eslint/no-explicit-any`) are the repo baseline; judge by the delta on files you touched.

### Console / load performance
- Do **not** add `console.log` / `console.info` on POS, dashboard, or paginated-fetch hot paths — DevTools serializes them on the main thread and the app feels frozen. New probes must use `diagConsoleInfo` (`src/lib/diagConsole.ts`) behind a `localStorage` flag. Details: `docs/console-perf-protections.md`, `.cursor/rules/console-hot-paths.mdc`.
- CI: `npm run check:console-guard`. Do not enable Vite `drop_console` (hides real `console.error`).
- The POS scan box keeps its own text (`defaultValue`, `noteScanBoxTyped` in `POSSales.tsx`): a key typed there must not set screen state, or every scanned character redraws the whole POS screen. Set the text from code with `setSearchInput`; on Enter read the box, not the state. The query cache goes to disk through `src/lib/idleCachePersister.ts` (every 5 s at most, when idle, only changed queries re-serialised); cached data must stay immutable, since unchanged objects reuse their saved JSON.
- A window tab that is open but hidden does not reload or re-render: `HiddenTabQueryPause` (in `CachedTabPane`) unsubscribes its `useQuery` hooks and holds the queries only it was showing; they are refetched once when a screen shows them again (`src/lib/hiddenTabQueries.ts`). Do not drive background work from a hidden screen's `useQuery` data or `refetchInterval`; a dialog the hidden tab draws wakes it.

- Stock screens follow stock changed in other browser tabs and on other computers (`src/lib/liveStockRefresh.ts`): a fetch wrapper notices successful stock writes (`STOCK_WRITE_TABLES` / `STOCK_WRITE_RPCS`) and leaves a localStorage marker for the other tabs; sales / sale-return realtime events cover other computers. A new database function that changes stock goes in `STOCK_WRITE_RPCS`; a new screen query that shows stock gets its key head in `LIVE_STOCK_QUERY_HEADS`. Only screens on show reload; never list a read function as a writer (tabs would set each other off).
- Payments work the same way: `MONEY_WRITE_TABLES` / `MONEY_WRITE_RPCS` (same file) tell the other tabs through the money marker, and `useOrgMoneyRealtimeInvalidation` (mounted in `DesktopAppShell` and the page layouts) reloads payment screens. A new screen that shows payments, balances or payment status gets its key head in `LIVE_MONEY_QUERY_HEADS` (`src/utils/moneyViewFreshnessInvalidation.ts`). A browser tab in the background reloads nothing until it is in front.

### Customer points
- One earn rule: `pointsForBillAmount` (`src/utils/whatsappInvoiceCaption.ts`; `calculatePoints` in `useCustomerPoints` wraps it). A new place that works out a bill's points passes the bill's discounts (`billDiscountForPoints`), or the shop's "No points on a bill with a discount" option is not applied there. `sale_settings.shop_earns_no_points` (Centralised settings → Shops that give no points) belongs to one shop and is never copied between shops (`SALE_KEYS_KEPT_PER_SHOP`).

### Field Sales: own customers
- Settings → Sale → "Salesmen see only their own customers" (`field_sales_own_customers_only`): the server decides (`get_field_sales_customer_scope`, SQL 168: assigned in Customer Master + customers he booked an order for; admins, managers and Employee Master "Can see all customers" see all). A new Field Sales screen that shows a customer's balance or ledger filters with `useFieldSalesCustomerScope` (`src/lib/fieldSalesCustomerScope.ts`). Picking a customer for a new order stays open to all.

### Dispatch app (packing / dispatch staff)
- `/{shop}/dispatch-app` (login `/{shop}/dispatch-app-login`, `src/pages/DispatchApp.tsx`): Employee Master → Dispatch App Access (`employees.dispatch_app_access` / `dispatch_app_only`, SQL 201). A staff login may not update `sale_orders` or other people's `sales` rows, so every save of the app goes through `dispatch_app_save` (`src/lib/dispatchApp.ts`); it writes the same JSON keys as the office Dispatch screen (`dispatchPacking.ts`, `saleDispatchDetails.ts`), so a new packing field is added in both. It has its own install manifest (green icon) and its own Android app (flavor `dispatch`, start link `?app=dispatch`, `src/lib/dispatchAppMode.ts`). While it opens it shows the last shop's logo on green, never the Ezzy ERP splash: `src/lib/dispatchBootBrand.ts` saves the shop, read by the inline script in `index.html` and by `AppBootSplash`. The Dispatch Android app keeps its own text size (`MainActivity.keepDesignedTextSize`, WebView text zoom 100) whatever the phone's Font size setting.

### Leads app (sales staff)
- `/{shop}/leads-app` (login `/{shop}/leads-app-login`, `src/pages/LeadsApp.tsx`, screens in `src/components/leadsapp/`): the phone app for Sales → Leads. Employee Master → Leads App Access (`employees.leads_app_access` / `leads_app_only` / `leads_app_see_all` / `leads_app_max_discount`, SQL 233). The database itself shows an app-only login its own leads (given to it or added by it); owner, managers and "Can see all leads" see all. So a new read of `leads` needs no filter of its own, but a security-definer function that returns leads must call `leads_app_allowed` / follow the same rule.
- Everything written before SQL 233 is run must keep working: the office page reads with `fetchLeadsWithStages` (falls back to the old columns), the app shows `SQL233_HINT`.
- A quotation from the app is saved only through `leads_app_save_quotation` (it checks the staff's discount limit and gives the number of the same series as Sales → Quotation), its paper is `QuotationPaper` (shared with Sales → Quotation), and a Sale Order from it through `leads_app_make_order`.
- Follow-up alarms: `src/lib/leadReminders.ts` puts the phone's whole alarm list on again whenever the leads change, so nothing else may schedule for a lead. A lead given to staff rings only on that staff member's phone.
- Sheets (`LaSheet`) add a Back step on a phone: open a page from a sheet with `goAfterSheet`, never `go` straight away. Loading screen: `src/lib/leadsBootBrand.ts` + `index.html` + `AppBootSplash`, as for Dispatch.

### Official WhatsApp API for bulk (Meta Cloud API)
- A second way to send on Bulk WhatsApp (ERP page and bulk.ezzyerp.in), beside the QR-linked number: the shop connects its own number in Meta's window (Embedded Signup) and sends offers Meta approved. Screens `src/components/bulk-whatsapp/official/`, function `whatsapp-official` (page, Meta webhook and the every-minute `tick` from pg_cron), SQL 238. The phone app does not have it.
- Hidden until Platform Admin > WhatsApp API has App ID + Configuration ID, the function secret `META_APP_SECRET` exists, and the shop is a test shop or "Open to all shops" is on. Any error on the status call keeps it hidden and the page as before.
- The shop's Meta key is in `whatsapp_official_secrets` (service role only, no policy). Never return it, or any Meta answer that holds it, to the browser.
- A campaign is the usual `bulk_whatsapp_campaigns` / `_recipients` row plus one in `whatsapp_official_campaigns`; `bulk-whatsapp` pauses, stops and resends both kinds (`officialCampaign()` tells which). A number is claimed before it is sent; without an answer from Meta it is closed as failed and never sent again by itself.
- Rules without network (offer checks, Meta's error codes in plain words, webhook reading) are in `supabase/functions/_shared/officialWhatsApp.ts`, shared with the page; tests `test/officialWhatsApp.test.ts`, `e2e/bulk-whatsapp-official.spec.ts`. A number still open in the WhatsApp Business app also reports the shop's private chats: only customers who got an offer are stored.

### WhatsApp phone app (Ezzy Messages)
- `/{shop}/whatsapp-app` (login `/{shop}/whatsapp-app-login`, `src/pages/WhatsAppPhoneApp.tsx`, screens in `src/components/waapp/`): the shop's WhatsApp on the phone (logs, analysis, linking with a code, bills waiting, bulk, replies). It is another face of the same feature, with no tables, SQL or edge function of its own: bill messages go through `whatsapp-gateway-proxy`, bulk through `bulk-whatsapp`. Our own name and icon only, never WhatsApp's.
- Who sees what is `waAppAccess` (`src/lib/waApp.ts`): logs with the WhatsApp Logs right, bulk only where Settings has Bulk WhatsApp on and the user has the right, linking for owner / manager / admin only.
- What a bulk send needs (customer list with already messaged / win-back, number check, photo and video upload, links, STOP line, Excel list) is in `src/components/bulk-whatsapp/` (`useCustomerPick.ts`, `bulkSend.ts`, `bulkWhatsAppApi.ts`), used by the office page and the app. Change it there, never in one of the two.
- Open a page from a sheet only after `await overlaysClosed()` (`src/lib/overlayBack.ts`). Login pages of shop phone apps share `useShopAppLogin`. Test: `e2e/whatsapp-app.spec.ts` (`WA_APP_SHOTS=<folder>` also saves a picture of each screen).

### Android apps (Play Store)
- Five apps from one project: EzzyERP (`owner`), Field Sales (`fieldsales`), Dispatch (`dispatch`), Leads (`leads`) and Ezzy Messages (`whatsapp`); all load the live site, so only native changes need a new build. Build, permissions per app and the Play (AAB) steps: `docs/ANDROID_BUILD.md`.
- A WebView ignores web downloads. `src/lib/nativeDownloads.ts` sends them to the file plugin and must stay the first import in `src/erpBootstrap.tsx` (the PDF library reads `window.saveAs` once, at load). A WebView has no print window either: `src/lib/nativePrint.ts` (second import there) turns react-to-print, `window.print()` and written pop-up windows into a PDF on the share sheet, laid out with the `@media print` rules and the `@page` size. A custom `print` passed to `useReactToPrint` skips it, so check `isNativePrintActive()` there.
- On a phone the page area scrolls when a page is taller than it (`mobileMainOverflowClass`, `src/lib/mobileShell.ts`). A phone page with its own header goes in `OWN_HEADER_PHONE_PATHS` (`src/hooks/useMobileChrome.ts`); the shell already draws the bottom bar, so a page must not add one.
- Privacy policy / terms / delete-account pages (`src/lib/legalDocs.ts`) are what Google Play links to: a change in what the apps collect (a permission, an outside service) changes that text in the same PR.

### Public store (Street / Zari themes)
- The catalogue loads through `api/storefront.ts` (Vercel Function, CDN copy per shop for 60 s, so traffic does not hit the shared database once per shopper); `loadPublicStorefront` falls back to the direct RPCs when `/api` is missing (local dev, other hosts). Owner edits show on the website within about a minute. A new public RPC the page needs on first load goes in both places. `get_public_storefront` counts website-order holds once per call (SQL 199); do not call `website_order_reserved_qty` per size again.
- The header stays at the top only while `<body>` is not a scroll box: keep `body.ella-root.street-root { overflow-x: clip }` (`street-storefront.css`); `overflow-x: hidden` there makes the sticky header scroll away with the page.
- The store's name, logo and address come from `organizations.settings.storefront_profile` (Website → Store profile, `src/lib/storefrontProfile.ts`) before the company's. `get_org_public_info` sends only a fixed list of settings keys: a new key the public store reads is added to that list (latest copy: `supabase/migrations/20270824120000_store_description_discount.sql`, SQL 171).
- The store colour is the accent picked in Store profile, else the logo's colour (`src/lib/logoColor.ts`, `storeBrandColor`); Street with neither stays black and white. Videos and the 3D slideshow render on phones only.
- Flags (currency picker in the header) are drawn SVGs (`src/storefront/currencyFlags.tsx`), never emoji: Windows shows flag emoji as two letters. The banner takes the shape of its first photo (`--st-hero-ratio`), so a phone shows the whole banner; each banner has a PC photo (`image_url`) and an optional phone photo (`mobile_image_url`, Website → Theme); the phone photo is used only below 1024px on a screen taller than wide (`STREET_PHONE_BANNER_MEDIA`) for a tall phone banner, never taller than the screen under the header. A screen wider than tall (a PC, even a window under 1024px) always gets a full-width banner at least 2 : 1 (`--st-hero-ratio-wide`).

### Boot resilience
- Boot dynamic imports in `src/main.tsx` must keep their `.catch(onBootImportFailed)`: a failed `import()` fires no script/link error event, so the inline boot guard in `index.html` cannot see it and the tab blanks (2026-10-27: `erpBootstrap-*.js`). Recovery lives in `index.html` (`__ezzyBootImportFailed`); keep `test/bootAssetGuard.test.ts` green.

### Testing (see `test/README.md`)

- Keep the GST HSN product-detail report aggregation in `gstHsnReport.ts`, separate from statutory GSTR-1 grouping, so product descriptions do not label other products' totals.

- `npm test` runs the full Vitest suite. Unit tests pass offline; the 9 integration/seed tests are **skipped** unless a separate **staging** Supabase is configured via `.env.test` (`SUPABASE_TEST_URL`, `SUPABASE_TEST_SERVICE_ROLE_KEY`) — never point test config at production.
- `npm run test:money` runs pure money-path logic (settlement, balance, drift) — fast, no DB.
- Reads by a growing id list (a customer's bills, a school's students, a period's customers) go through `fetchInIdBatches` / `fetchAllRows` (`src/lib/data/fetchInIdBatches.ts`): the gateway rejects URLs past ~200 UUIDs and the server returns at most 1,000 rows, silently. A ratchet test (`scripts/count-unbatched-id-lists.mjs`) fails if unbatched `.in(col, someIds)` reads increase.

### Auth / gotcha for end-to-end UI testing
- There is **no self-service signup**. Access requires an admin-provisioned account. Routes: `/auth` = Platform Admin login; `/:orgSlug` = organization login; `/organization-setup` = org entry / create-org (create-org requires an already-authenticated user).
- Because the backend is live production and no test credentials exist here, authenticated flows (creating a customer, ringing a sale) can't be exercised without real test credentials for a demo org or a provisioned staging backend. Loading `/:orgSlug` does prove connectivity: it fetches real org branding via the `get_org_public_info` RPC and sign-in performs a real auth round-trip.

<!-- code-review-graph MCP tools -->
## MCP Tools: code-review-graph

This project has a knowledge graph. Use it to narrow scope before scanning files, then read the source.

- **Use first**: `semantic_search_nodes_tool` / `query_graph_tool` (exploring; callers_of / callees_of / imports_of / tests_for), `get_impact_radius_tool` (blast radius), `detect_changes_tool` + `get_review_context_tool` (review), `get_affected_flows_tool` (impacted paths), `get_architecture_overview_tool` + `list_communities_tool` (architecture), `refactor_tool` (renames, dead code).
- **Verify in the source**: never change code from graph output alone; read the implementation and relevant tests for non-trivial changes, especially behavior, database logic, migrations, retries, fallbacks, recovery or compatibility code. Source wins over stale graph output, and an empty result can mean "not indexed", not "does not exist".
- The graph auto-updates on file changes via hooks.
<!-- /code-review-graph MCP tools -->
