import { useSearchParams } from "react-router-dom";
import { useWaApp } from "./WaAppContext";
import type { AppShop } from "@/lib/waAppScope";

/** The shop whose chat is on the screen; null = the address names none of this login's shops. */
export function useChatShop(kind: "inbox" | "bulk"): AppShop | null {
  const { scope } = useWaApp();
  const [params] = useSearchParams();
  const shops = scope[kind];
  if (!scope.all) return shops[0] ?? null;
  return shops.find((s) => s.slug === params.get("shop")) ?? null;
}
