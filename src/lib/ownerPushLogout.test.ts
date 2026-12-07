import { beforeEach, describe, expect, it } from "vitest";
import {
  OWNER_PUSH_SIGNED_OUT_REASON,
  ownerPushBelongsTo,
  pauseOwnerAlertsOnLogout,
  readOwnerPushPhone,
  rememberOwnerPushPhone,
  resumeOwnerAlertsAfterLogin,
} from "./ownerPushLogout";

type Call = { table: string; op: string; values?: unknown; filters: Array<[string, unknown]> };

/** A stand-in for the Supabase client: records each call and answers with `rows`. */
function fakeDb(rows: unknown[] = []) {
  const calls: Call[] = [];
  const db = {
    from(table: string) {
      const call: Call = { table, op: "", filters: [] };
      calls.push(call);
      const chain = {
        select() {
          call.op = "select";
          return chain;
        },
        update(values: unknown) {
          call.op = "update";
          call.values = values;
          return chain;
        },
        eq(col: string, val: unknown) {
          call.filters.push([col, val]);
          return chain;
        },
        limit() {
          return chain;
        },
        then(resolve: (v: { data: unknown[]; error: null }) => void) {
          resolve({ data: rows, error: null });
        },
      };
      return chain;
    },
  };
  return { db: db as never, calls };
}

describe("owner alerts and logging out (B18)", () => {
  beforeEach(() => localStorage.clear());

  it("remembers the token with the login that turned alerts on", () => {
    rememberOwnerPushPhone("tok-1", "owner");
    expect(readOwnerPushPhone()).toEqual({ token: "tok-1", userId: "owner" });
    rememberOwnerPushPhone(null, null);
    expect(readOwnerPushPhone()).toEqual({ token: null, userId: null });
  });

  it("logout pauses this phone's active rows of that login", async () => {
    rememberOwnerPushPhone("tok-1", "owner");
    const { db, calls } = fakeDb();
    await pauseOwnerAlertsOnLogout("owner", db);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      table: "owner_push_devices",
      op: "update",
      values: { status: "inactive", inactive_reason: OWNER_PUSH_SIGNED_OUT_REASON },
      filters: [["fcm_token", "tok-1"], ["user_id", "owner"], ["status", "active"]],
    });
    // The phone still knows who turned alerts on, so the same login gets them back.
    expect(readOwnerPushPhone()).toEqual({ token: "tok-1", userId: "owner" });
  });

  it("logout of another login, or a phone without alerts, changes nothing", async () => {
    const { db, calls } = fakeDb();
    await pauseOwnerAlertsOnLogout("owner", db);
    rememberOwnerPushPhone("tok-1", "owner");
    await pauseOwnerAlertsOnLogout("staff", db);
    await pauseOwnerAlertsOnLogout(null, db);
    expect(calls).toHaveLength(0);
  });

  it("only the login that turned alerts on keeps them; a staff login on the phone does not", async () => {
    rememberOwnerPushPhone("tok-1", "owner");
    const { db, calls } = fakeDb();
    await expect(ownerPushBelongsTo("owner", db)).resolves.toBe(true);
    await expect(ownerPushBelongsTo("staff", db)).resolves.toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("a phone set up by an older app: the server says whose token it is", async () => {
    localStorage.setItem("ezzy_owner_push_token", "tok-old");
    const none = fakeDb([]);
    await expect(ownerPushBelongsTo("staff", none.db)).resolves.toBe(false);
    expect(none.calls[0].filters).toEqual([["fcm_token", "tok-old"], ["user_id", "staff"]]);
    expect(readOwnerPushPhone().userId).toBeNull();

    const mine = fakeDb([{ id: "d1" }]);
    await expect(ownerPushBelongsTo("owner", mine.db)).resolves.toBe(true);
    expect(readOwnerPushPhone()).toEqual({ token: "tok-old", userId: "owner" });
  });

  it("logging in again switches on only the rows the logout paused", async () => {
    rememberOwnerPushPhone("tok-1", "owner");
    const { db, calls } = fakeDb();
    await resumeOwnerAlertsAfterLogin("owner", db);
    expect(calls[0]).toMatchObject({
      op: "update",
      values: { status: "active", inactive_reason: null },
      filters: [["fcm_token", "tok-1"], ["user_id", "owner"], ["inactive_reason", OWNER_PUSH_SIGNED_OUT_REASON]],
    });
  });
});
