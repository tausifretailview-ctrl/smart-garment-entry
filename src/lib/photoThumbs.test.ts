import { describe, expect, it } from "vitest";
import { photoStorageRef, thumbImgProps, thumbUrlFor, withThumbPaths } from "./photoThumbs";

const BASE = "https://x.supabase.co/storage/v1/object/public";

describe("photo small copies", () => {
  it("points product and website photos at their small copy", () => {
    expect(thumbUrlFor(`${BASE}/product-images/org1/p1/123.jpg`)).toBe(`${BASE}/product-images/org1/p1/123.jpg.thumb.webp`);
    expect(thumbUrlFor(`${BASE}/website-photos/org1/l1/9.webp?v=2`)).toBe(`${BASE}/website-photos/org1/l1/9.webp.thumb.webp`);
  });

  it("leaves other photos as they are", () => {
    for (const url of [
      "https://cdn.example.com/a.jpg",
      `${BASE}/company-logos/org1/logo.png`,
      `${BASE}/product-images/org1/p1/anim.gif`,
      `${BASE}/product-images/org1/p1/123.jpg.thumb.webp`,
      `${BASE}/website-photos/org1/videos/clip.mp4`,
    ]) {
      expect(thumbUrlFor(url)).toBe(url);
      expect(thumbImgProps(url)).toEqual({ src: url });
    }
    expect(thumbUrlFor(null)).toBe("");
  });

  it("gives an <img> the small copy and the full photo to fall back to", () => {
    const full = `${BASE}/product-images/org1/p1/1.jpg`;
    const props = thumbImgProps(full);
    expect(props.src).toBe(`${full}.thumb.webp`);
    const img = { src: props.src, dataset: {} as Record<string, string> };
    props.onError!({ currentTarget: img } as never);
    expect(img.src).toBe(full);
    img.src = "broken";
    props.onError!({ currentTarget: img } as never);
    expect(img.src).toBe("broken");
  });

  it("reads bucket and path, and deletes the small copy with the photo", () => {
    expect(photoStorageRef(`${BASE}/product-images/org1/p1/1.png`)).toEqual({ bucket: "product-images", path: "org1/p1/1.png" });
    expect(withThumbPaths(["org1/p1/1.jpg", "org1/x.gif"])).toEqual(["org1/p1/1.jpg", "org1/p1/1.jpg.thumb.webp", "org1/x.gif"]);
  });
});
