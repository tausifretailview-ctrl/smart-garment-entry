import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import { resolve } from "path";

// Separate customer-app build. Never merged into the ERP bundle:
// own entry (customer.html), own dist (dist-customer), own public dir.
// Deploy dist-customer as its own Vercel project on its own domain.
// Dev server only: every page address opens customer.html (the build has it as its one page),
// so /account, /t/<token> and a reload work as they do on the deployed app. The browser
// tests (e2e/customer-app.spec.ts) run against this server.
const customerHtmlFallback = {
  name: "customer-html-fallback",
  apply: "serve" as const,
  configureServer(server: { middlewares: { use: (fn: (req: { url?: string }, res: unknown, next: () => void) => void) => void } }) {
    server.middlewares.use((req, _res, next) => {
      const url = req.url ?? "/";
      const path = url.split("?")[0];
      const isFile = /\.[a-z0-9]+$/i.test(path) || /^\/(@|src\/|node_modules\/)/.test(path);
      if (!isFile) req.url = "/customer.html";
      next();
    });
  },
};

export default defineConfig({
  plugins: [react(), customerHtmlFallback],
  // Own dependency cache: the ERP dev server uses node_modules/.vite. When the browser tests run
  // both servers at once, a shared folder lets one server rewrite the other's prebuilt files, and
  // the ERP app then fails to load its pages ("Outdated Optimize Dep", 504).
  cacheDir: "node_modules/.vite-customer",
  publicDir: resolve(__dirname, "public-customer"),
  build: {
    outDir: "dist-customer",
    emptyOutDir: true,
    rollupOptions: {
      // The service worker (firebase-messaging-sw.js) is a separate,
      // self-contained build: vite.customer-sw.config.ts.
      input: {
        main: resolve(__dirname, "customer.html"),
      },
      output: {
        entryFileNames: "assets/[name]-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash].[ext]",
      },
    },
  },
  resolve: {
    alias: {
      "@": resolve(__dirname, "src"),
      "@customer": resolve(__dirname, "src/customer"),
    },
  },
});
