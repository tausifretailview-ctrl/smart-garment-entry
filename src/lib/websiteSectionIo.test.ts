import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildSettingsSection, sectionMenuFilter } from "./websiteSectionStore";

const writes: { table: string; op: string; values?: unknown }[] = [];
const menuRows: { id: string; label: string; category_filter: string | null; parent_id?: string | null }[] = [];

function createQuery(result: { data: unknown; error: { message: string } | null }, table: string) {
  const query = {
    select: () => query,
    insert: (values: unknown) => {
      writes.push({ table, op: "insert", values });
      return query;
    },
    update: (values: unknown) => {
      writes.push({ table, op: "update", values });
      return query;
    },
    delete: () => {
      writes.push({ table, op: "delete" });
      return query;
    },
    eq: () => query,
    in: () => query,
    order: () => query,
    maybeSingle: () => Promise.resolve(result),
    then: (
      resolve: (value: { data: unknown; error: { message: string } | null }) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => Promise.resolve(result).then(resolve, reject),
  };
  return query;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      if (table === "website_sections") {
        return createQuery(
          {
            data: null,
            error: {
              message: "Could not find the table 'public.website_sections' in the schema cache",
            },
          },
          table,
        );
      }
      if (table === "website_menus") {
        return createQuery({ data: menuRows, error: null }, table);
      }
      if (table === "organizations") {
        return createQuery({ data: { settings: { mobile_number: "91" } }, error: null }, table);
      }
      return createQuery({ data: null, error: { message: `unexpected table ${table}` } }, table);
    },
  },
}));

describe("saveWebsiteSections fallback when website_sections is missing", () => {
  beforeEach(() => {
    writes.length = 0;
  });

  it("loads via menus/settings and never inserts into website_sections", async () => {
    const { loadWebsiteSectionsState, saveWebsiteSections } = await import("./websiteSectionIo");
    const state = await loadWebsiteSectionsState("org-1");
    expect(state.storage).toBe("settings");
    expect(state.sections.some((s) => s.slug === "new-arrival")).toBe(true);
    expect(writes.filter((w) => w.table === "website_sections")).toEqual([]);

    await saveWebsiteSections("org-1", "settings", [
      ...state.sections,
      buildSettingsSection("org-1", {
        label: "Eid Collection",
        slug: "eid-collection",
        display_order: 1,
      }),
    ]);

    const menuInserts = writes.filter((w) => w.table === "website_menus" && w.op === "insert");
    const filters = menuInserts.map((w) => (w.values as { category_filter?: string }).category_filter);
    expect(filters).toContain(sectionMenuFilter("new-arrival"));
    expect(filters).toContain(sectionMenuFilter("eid-collection"));
    expect(writes.filter((w) => w.table === "website_sections")).toEqual([]);
  });
});

describe("saveProductSectionAssignments", () => {
  beforeEach(() => {
    writes.length = 0;
  });

  it("moves many products with one settings write and one batched menu insert", async () => {
    const { saveProductSectionAssignments } = await import("./websiteSectionIo");
    menuRows.push({ id: "sec-formal", label: "Formal", category_filter: sectionMenuFilter("formal") });
    await saveProductSectionAssignments("org-1", ["p1", "p2", "p2", "p3"], "formal");
    menuRows.length = 0;

    const settingsWrites = writes.filter((w) => w.table === "organizations" && w.op === "update");
    expect(settingsWrites).toHaveLength(1);
    const stored = (settingsWrites[0].values as { settings: Record<string, unknown> }).settings;
    expect(JSON.stringify(stored)).toContain('"p1":"formal"');
    expect(JSON.stringify(stored)).toContain('"p3":"formal"');

    const menuInserts = writes.filter((w) => w.table === "website_menus" && w.op === "insert");
    const batched = menuInserts.find((w) => Array.isArray(w.values));
    expect((batched?.values as unknown[]).length).toBe(3);
  });

  it("does nothing for an empty selection", async () => {
    const { saveProductSectionAssignments } = await import("./websiteSectionIo");
    await saveProductSectionAssignments("org-1", [], "formal");
    expect(writes).toEqual([]);
  });
});
