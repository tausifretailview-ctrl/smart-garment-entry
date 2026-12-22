import { createRoot } from "react-dom/client";
import { hideAppBootSplash } from "@/lib/appBootSplash";
import { storeBootSplashHasLogo } from "@/lib/storefrontBootBrand";
import { StorefrontApp } from "./StorefrontApp";
import "./storefront.css";

// The shop's logo splash (saved on an earlier visit) stays until the catalogue is
// ready, then StorefrontApp hides it. Without a logo the store skeleton shows at once.
if (storeBootSplashHasLogo()) {
  window.setTimeout(hideAppBootSplash, 12_000);
} else {
  hideAppBootSplash();
}

window.addEventListener("unhandledrejection", (event) => {
  console.error("Unhandled promise rejection:", event.reason);
});

createRoot(document.getElementById("root")!).render(<StorefrontApp />);
