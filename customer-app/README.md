# Customer bill page — Vercel project

The customer app (`src/customer`, built by `npm run build:customer`) is deployed as its
**own** Vercel project from this repo. This folder is that project's Root Directory, so
it uses `customer-app/vercel.json` instead of the ERP's root `vercel.json`.

## Vercel project settings

| Setting | Value |
|---|---|
| Root Directory | `customer-app` |
| Include files outside the Root Directory | On (default) |
| Framework preset | Other |
| Build / install / output | leave empty (taken from `customer-app/vercel.json`) |

Environment variables (Production + Preview):

- `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`,
  `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`,
  `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_VAPID_KEY` (Firebase console → Project settings).
- `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` come from the committed `.env`.

## Domains

All shops share one host: **`demo.inventoryshop.in`**. Bill links carry the shop in the
query string, e.g. `https://demo.inventoryshop.in/t/<token>?shop=prcw`, and the app remembers
that shop for later pages (`/account`, `/bills`, push links). No per-shop DNS is needed.

- ERP project env: `VITE_CUSTOMER_PAGE_DOMAIN=inventoryshop.in` (enables bill links).
- Supabase `push-send` uses the same format (`supabase/functions/_shared/customerBillLink.ts`).

A shop with its own host (e.g. `ella-noor.inventoryshop.in`, CNAME → `cname.vercel-dns.com`
and added under this project's Domains) still works: with no `?shop=` the first host label is
the shop.
