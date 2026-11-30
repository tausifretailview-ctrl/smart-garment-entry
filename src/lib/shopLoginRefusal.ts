/**
 * "This login is not a member of this shop" on the shop login page, kept outside the page.
 *
 * Signing in redraws the login page from scratch (signed in → loading → signed out again), so a
 * message held in the page was lost, or replaced by a later check made after the sign-out, which
 * reads as a visitor and finds no shops ("…or of any shop"). Patel R Choice, Nov 2026.
 */
import { useSyncExternalStore } from "react";
import type { MyShop } from "@/lib/myShopLinks";

export type ShopLoginRefusal = { slug: string; message: string; shops: MyShop[] };

let current: ShopLoginRefusal | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function getShopLoginRefusal(): ShopLoginRefusal | null {
  return current;
}

/** Show a refusal. One that names the login's shops is not replaced by one for the same link that names none. */
export function setShopLoginRefusal(next: ShopLoginRefusal): void {
  if (current && current.slug === next.slug && current.shops.length > 0 && next.shops.length === 0) return;
  current = next;
  emit();
}

export function clearShopLoginRefusal(): void {
  if (!current) return;
  current = null;
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** The refusal to show on the login page of `slug` (null: none, or it is for another shop's link). */
export function useShopLoginRefusal(slug: string | null | undefined): ShopLoginRefusal | null {
  const r = useSyncExternalStore(subscribe, getShopLoginRefusal, () => null);
  return r && slug && r.slug === slug ? r : null;
}
