/** @vitest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const phone = vi.hoisted(() => ({
  appId: "com.ezzyerp.app" as string | null,
  register: vi.fn(() => new Promise<void>(() => undefined)),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => "android" },
}));
vi.mock("@capacitor/app", () => ({
  App: {
    getInfo: async () => {
      if (!phone.appId) throw new Error("no app info");
      return { id: phone.appId };
    },
  },
}));
vi.mock("@capacitor/push-notifications", () => ({
  PushNotifications: {
    checkPermissions: async () => ({ receive: "prompt" }),
    requestPermissions: async () => ({ receive: "granted" }),
    createChannel: async () => undefined,
    addListener: async () => ({ remove: async () => undefined }),
    register: () => phone.register(),
  },
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/hooks/useOrgNavigation", () => ({ useOrgNavigation: () => ({ orgNavigate: vi.fn() }) }));
vi.mock("@/hooks/useShopChat", () => ({ openTeamChat: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/contexts/OrganizationContext", () => ({
  useOrganization: () => ({
    currentOrganization: { id: "o1" },
    organizationRole: "admin",
    organizations: [],
    hasResolvedOrganizations: true,
    switchOrganization: vi.fn(),
  }),
}));

import { enableOwnerAlertsOnThisPhone } from "@/lib/ownerPush";
import { OwnerPushBridge } from "./OwnerPushBridge";

(globalThis as { React?: typeof React }).React = React; // test JSX uses the classic runtime
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const asks = () => (document.body.textContent ?? "").includes("Get shop alerts on this phone?");
let root: Root | null = null;

async function closeApp() {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
}

/** Open the app (again) and wait past the moment it asks. */
async function openApp() {
  await closeApp();
  const box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  await act(async () => root?.render(<OwnerPushBridge />));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(6_000);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  sessionStorage.clear();
  phone.appId = "com.ezzyerp.app";
  phone.register.mockClear();
});
afterEach(async () => {
  await closeApp();
  vi.useRealTimers();
});

describe("shop alerts question on the phone", () => {
  it("asks in the EzzyERP app, and not again once Turn on was tapped, even if the app closed midway", async () => {
    await openApp();
    expect(asks()).toBe(true);
    const turnOn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Turn on");
    await act(async () => {
      turnOn?.click();
      await vi.advanceTimersByTimeAsync(1_000);
    });
    // Android is asked for the phone's token and never answers: the app went away here.
    expect(phone.register).toHaveBeenCalledTimes(1);
    await openApp();
    expect(asks()).toBe(false);
  });

  it.each(["whatsapp", "leads", "dispatch"])("never asks in the %s app, nor registers there", async (app) => {
    phone.appId = `com.ezzyerp.app.${app}`;
    await openApp();
    expect(asks()).toBe(false);
    await expect(enableOwnerAlertsOnThisPhone("o1", "u1")).rejects.toThrow("Open the EzzyERP Android app");
    expect(phone.register).not.toHaveBeenCalled();
  });

  it("goes by the app's start link when the phone gives no app id", async () => {
    phone.appId = null;
    sessionStorage.setItem("whatsappApp", "true");
    await openApp();
    expect(asks()).toBe(false);
  });
});
