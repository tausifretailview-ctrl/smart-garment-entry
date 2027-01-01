import { describe, expect, it } from "vitest";
import { appLoginDetailsText, buildAppLoginRows, filterAppLoginRows, generateEasyPassword } from "./employeeAppLogins";

const users = [
  { id: "u1", email: "9876543210.jindal@fieldsales.ezzy.shop" },
  { id: "u2", email: "7385990258.deejay@fieldsales.ezzy.shop" },
  { id: "u3", email: "staff@gmail.com" },
];

describe("Employee App Logins list", () => {
  const rows = buildAppLoginRows(
    [
      { id: "e1", employee_name: "Ravi", user_id: "u1", field_sales_access: true, dispatch_app_access: true, status: "active" },
      { id: "e2", employee_name: "Amit", user_id: "u2", dispatch_app_access: true, status: "active" },
      { id: "e3", employee_name: "Old", user_id: "u3", leads_app_access: true, status: "inactive" },
      { id: "e4", employee_name: "No app", status: "active" },
      { id: "e5", employee_name: "Mfg", mfg_app_access: true, status: "active" },
    ],
    users,
    { includeProduction: false, orgSlug: "jindal" },
  );

  it("lists employees with an app or a login, active first, login shown as mobile", () => {
    expect(rows.map((r) => r.name)).toEqual(["Amit", "Ravi", "Old"]);
    const ravi = rows.find((r) => r.name === "Ravi")!;
    expect(ravi.loginId).toBe("9876543210");
    expect(ravi.apps).toEqual(["field_sales", "dispatch"]);
    expect(ravi.phonesAllowed).toBe(1);
    expect(ravi.otherShopLogin).toBe(false);
    expect(rows.find((r) => r.name === "Amit")!.otherShopLogin).toBe(true);
    expect(rows.find((r) => r.name === "Old")!.loginId).toBe("staff@gmail.com");
  });

  it("filters by app and search", () => {
    expect(filterAppLoginRows(rows, "dispatch", "").map((r) => r.name)).toEqual(["Amit", "Ravi"]);
    expect(filterAppLoginRows(rows, "all", "98765").map((r) => r.name)).toEqual(["Ravi"]);
  });

  it("makes an 8-character easy password and a login message", () => {
    expect(generateEasyPassword()).toMatch(/^[a-hj-km-np-z]{4}[2-9]{4}$/);
    const text = appLoginDetailsText({
      employeeName: "Ravi", shopName: "JINDAL", loginId: "9876543210", password: "abcd2345",
      apps: ["field_sales"], links: { field_sales: "https://x/fs" },
    });
    expect(text).toContain("Field Sales app: https://x/fs");
    expect(text).toContain("Login: 9876543210");
    expect(text).toContain("Password: abcd2345");
  });
});
