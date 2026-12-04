import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearOrgSignInLanding,
  isOrgSignInHolding,
  isOrgSignInLandingReached,
  setOrgSignInLanding,
  setOrgSignInProgress,
} from "./orgSignInProgress";

describe("the login page stays up until the sign-in has landed", () => {
  afterEach(() => {
    setOrgSignInProgress(false);
    clearOrgSignInLanding();
    vi.useRealTimers();
  });

  it("holds while signing in and until the address is the landing one", () => {
    setOrgSignInProgress(true);
    expect(isOrgSignInHolding("/shop/pos-sales")).toBe(true);
    setOrgSignInLanding("/shop");
    setOrgSignInProgress(false);
    // Sign-in done, router not moved yet: still the login page, not POS.
    expect(isOrgSignInHolding("/shop/pos-sales")).toBe(true);
    expect(isOrgSignInHolding("/shop/")).toBe(false);
    expect(isOrgSignInLandingReached("/shop")).toBe(true);
    clearOrgSignInLanding();
    expect(isOrgSignInHolding("/shop/pos-sales")).toBe(false);
  });

  it("lets go after a short wait when the landing is never reached", () => {
    vi.useFakeTimers();
    setOrgSignInLanding("/shop");
    expect(isOrgSignInHolding("/shop/settings")).toBe(true);
    vi.advanceTimersByTime(3000);
    expect(isOrgSignInHolding("/shop/settings")).toBe(false);
  });
});
