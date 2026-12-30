import { describe, expect, it } from "vitest";
import { billLinkPreviewLines, billLinkProblem, linksMissingFromBoxes } from "./whatsappBillLinks";

describe("Links on WhatsApp bills", () => {
  it("flags an Instagram link put in the Facebook box (TRIO TRIBE, 30 Dec)", () => {
    expect(billLinkProblem("facebook_link", "https://www.instagram.com/the_triotribe?igsh=abc")).toMatch(/Instagram link/);
    expect(billLinkProblem("facebook_link", "https://facebook.com/triotribe")).toBeNull();
  });

  it("accepts an Instagram share link and @handle, a g.page review link and a group invite", () => {
    expect(billLinkProblem("instagram_link", "https://www.instagram.com/the_triotribe?igsh=MWlqb2Zi")).toBeNull();
    expect(billLinkProblem("instagram_link", "@the_triotribe")).toBeNull();
    expect(billLinkProblem("google_review_link", "https://g.page/r/CaLrjns6b7XTEAE/review")).toBeNull();
    expect(billLinkProblem("google_review_link", "g.page/r/x/review")).toMatch(/https/);
    expect(billLinkProblem("whatsapp_group_link", "https://chat.whatsapp.com/AbC")).toBeNull();
    expect(billLinkProblem("whatsapp_group_link", "https://wa.me/919999999999")).toMatch(/chat\.whatsapp\.com/);
  });

  it("previews the exact lines sent under the bill", () => {
    expect(
      billLinkPreviewLines({
        instagram_link: "https://www.instagram.com/the_triotribe?igsh=MWlq",
        google_review_link: "https://g.page/r/CaLrjns6b7XTEAE/review",
        website_link: "triotribe.in",
      }),
    ).toEqual([
      "📍 Review us on Google: https://g.page/r/CaLrjns6b7XTEAE/review",
      "📷 Follow us on Instagram: https://www.instagram.com/the_triotribe?igsh=MWlq",
      "🌐 Visit our website: https://triotribe.in",
    ]);
    expect(billLinkPreviewLines({})).toEqual([]);
  });

  it("fills only empty boxes from older WhatsApp settings links", () => {
    expect(
      linksMissingFromBoxes(
        { instagram_link: "https://instagram.com/new" },
        { instagram: "https://instagram.com/old", facebook: "https://facebook.com/old", google_review_link: "https://g.page/x" },
      ),
    ).toEqual({ facebook_link: "https://facebook.com/old", google_review_link: "https://g.page/x" });
  });
});
