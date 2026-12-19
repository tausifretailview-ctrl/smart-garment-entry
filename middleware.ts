/**
 * Vercel Routing Middleware (runs on Vercel only, never in the Vite app bundle).
 *
 * Skew Protection for the ERP SPA. After a deploy, Vercel serves only the newest
 * build's /assets files, so a window still running an older build gets 404 for any
 * page it has not opened yet ("POS could not open … POSSales-*.js", 13 Dec 2026).
 *
 * Vite apps are not wired up by Vercel automatically: the page must carry the
 * __vdpl cookie with its deployment id. Then every /assets request from that page
 * is served from the same deployment, even after newer deploys, for as long as
 * Skew Protection's max age in Project Settings. A reload picks up the newest build.
 *
 * Does nothing until Skew Protection is switched on (VERCEL_SKEW_PROTECTION_ENABLED=1).
 */
export const config = {
  // Page loads only. Static files never need the cookie set again.
  matcher: [
    "/((?!api/|assets/|fonts/|downloads/|sw\\.js|registerSW\\.js|workbox-|manifest|favicon|robots\\.txt|.*\\.(?:png|jpg|jpeg|svg|ico|webp|woff2?|css|js|json|webmanifest|apk|exe)$).*)",
  ],
};

/** Same as next() from @vercel/functions: continue to the static file / rewrite. */
function next(headers?: Record<string, string>): Response {
  const h = new Headers(headers);
  h.set("x-middleware-next", "1");
  return new Response(null, { headers: h });
}

export default function middleware(request: Request): Response {
  const deploymentId = process.env.VERCEL_DEPLOYMENT_ID;
  if (process.env.VERCEL_SKEW_PROTECTION_ENABLED !== "1" || !deploymentId) return next();
  if (request.headers.get("sec-fetch-dest") !== "document") return next();
  return next({
    "Set-Cookie": `__vdpl=${deploymentId}; Path=/; SameSite=Strict; Secure; HttpOnly`,
  });
}
