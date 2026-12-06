import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reviewPhotoPath } from "@/lib/productReviews";

/**
 * Code review 6 Dec 2026, items A5 and A6. Migration 20270810120000.
 *
 * A5: a review photo sat in a folder named by the bill id, its public address was sent to the
 * shop's website, and the bill id alone opens the invoice. A6: a shop admin could set
 * is_suspended back to false with a direct update.
 *
 * Checked on a local Postgres 16 with the functions as last defined here:
 *   before -> after
 *   website receives the old photo address (bill id in it) -> no photo address
 *   upload into the bill-id folder: allowed -> refused; into the bill's random folder: allowed
 *   review saved with a bill-id photo address: accepted -> "Photo could not be attached"
 *   shop admin lifts own suspension: went through -> refused; name change still goes through;
 *   platform admin and SQL on the server still suspend / lift.
 */
const migration = readFileSync(
  join(process.cwd(), "supabase/migrations/20270810120000_review_photo_folders_and_suspension_guard.sql"),
  "utf8",
);
const reviews = readFileSync(
  join(process.cwd(), "supabase/migrations/20270501120000_product_reviews.sql"),
  "utf8",
);

function functionBody(name: string): string {
  const start = reviews.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  expect(start, name).toBeGreaterThan(-1);
  return reviews.slice(start, reviews.indexOf("$$;", start));
}

// The migration's patterns in JavaScript form.
const SUBMIT_FOLDER = /(review-photos\/'\s*\|\|\s*)p_sale_id::text(\s*\|\|)/gi;
const PUBLIC_PHOTO = /'photo_url'\s*,\s*sh\.photo_url\s*,/gi;

describe("review photos do not reveal the bill", () => {
  it("writes the migration's patterns the way this test reads them", () => {
    expect(migration).toContain(String.raw`'(review-photos/''\s*\|\|\s*)p_sale_id::text(\s*\|\|)'`);
    expect(migration).toContain(String.raw`'''photo_url''\s*,\s*sh\.photo_url\s*,'`);
  });

  it("finds each expression once in the function's last full definition", () => {
    const submit = functionBody("submit_public_product_review");
    expect(submit.match(SUBMIT_FOLDER)?.length).toBe(1);
    const shown = functionBody("get_public_product_reviews");
    expect(shown.match(PUBLIC_PHOTO)?.length).toBe(1);
    // The rewritten expression reads the bill id from the same row.
    expect(shown).toMatch(/SELECT pr\.product_id, pr\.sale_id,/);
    expect(shown).toMatch(/SELECT o\.\*, row_number\(\)/);
  });

  it("refuses a photo address when the bill has no photo folder yet", () => {
    // NULL in the pattern would make the check pass; '-' can never be an upload folder.
    expect(migration).toContain(
      "coalesce((SELECT f.folder::text FROM public.review_photo_folders f WHERE f.sale_id = p_sale_id), ''-'')",
    );
  });

  it("accepts an upload only into a folder that belongs to a live bill", () => {
    const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.review_photo_upload_allowed(");
    const body = migration.slice(start, migration.indexOf("$$;", start));
    expect(body).toContain("FROM public.review_photo_folders f");
    expect(body).toContain("WHERE f.folder = v_folder::uuid");
    expect(body).not.toContain("WHERE s.id = v_folder::uuid");
    expect(body).toContain("RETURN v_count < 30;");
  });

  it("keeps the folder list closed and the folder table private", () => {
    expect(migration).toContain('DROP POLICY IF EXISTS "Public can view review photos" ON storage.objects;');
    expect(migration).not.toMatch(/^CREATE POLICY "Public can view review photos"/m);
    expect(migration).toContain("ALTER TABLE public.review_photo_folders ENABLE ROW LEVEL SECURITY;");
    expect(migration).toContain("REVOKE ALL ON TABLE public.review_photo_folders FROM PUBLIC, anon, authenticated;");
  });

  it("puts a new photo under the folder it is given, not under the bill id", () => {
    const folder = "0b0e7a52-63c1-4f0e-9d3e-2f6f5b0c9a11";
    const path = reviewPhotoPath(folder, "10000000-0000-0000-0000-000000000001", 1796615000000, "ab12cd");
    expect(path).toBe(`${folder}/10000000-1796615000000-ab12cd.jpg`);
    // The shape review_photo_upload_allowed and submit_public_product_review accept.
    expect(path).toMatch(/^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,80}$/);
  });

  it("asks the server for the bill's folder before the upload", () => {
    const source = readFileSync(join(process.cwd(), "src/lib/productReviews.ts"), "utf8");
    expect(source).toContain('rpcClient.rpc("get_review_photo_folder", { p_sale_id: saleId })');
    expect(source).toContain("const folder = (await reviewPhotoFolder(saleId)) ?? saleId;");
  });

  it("sends only a newly added photo when a review is saved again", () => {
    const page = readFileSync(join(process.cwd(), "src/pages/PublicProductReview.tsx"), "utf8");
    expect(page).toContain("photoUrl: photoUrl !== item.photo_url ? photoUrl : null,");
  });
});

describe("a shop cannot lift its own suspension", () => {
  it("guards only the suspension columns, for signed-in users who are not platform admins", () => {
    expect(migration).toContain("BEFORE UPDATE OF is_suspended, suspension_reason");
    expect(migration).toContain("NEW.is_suspended IS DISTINCT FROM OLD.is_suspended");
    expect(migration).toContain("NEW.suspension_reason IS DISTINCT FROM OLD.suspension_reason");
    expect(migration).toContain("AND auth.uid() IS NOT NULL");
    expect(migration).toContain("AND NOT public.has_role(auth.uid(), 'platform_admin'::public.app_role)");
  });
});
