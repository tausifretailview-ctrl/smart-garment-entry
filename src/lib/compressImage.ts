const DEFAULT_MAX_EDGE = 1400;
const DEFAULT_QUALITY = 0.82;

/**
 * Resize + compress an image in the browser before upload. JPEG by default; pass "image/webp"
 * for a smaller file (a browser that can't write WebP gives JPEG instead, never PNG).
 */
export async function compressImageFile(
  file: File,
  maxEdge = DEFAULT_MAX_EDGE,
  quality = DEFAULT_QUALITY,
  type: "image/jpeg" | "image/webp" = "image/jpeg",
): Promise<Blob> {
  if (typeof createImageBitmap !== "function") {
    return file;
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return file;
  }
  if (type === "image/jpeg") {
    // JPEG has no transparency: a see-through PNG would otherwise turn black.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const encode = (as: string) =>
    new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, as, quality);
    });
  let blob = await encode(type);
  // toBlob quietly falls back to PNG (large) for a type the browser can't write.
  if (blob && type !== "image/jpeg" && blob.type !== type) blob = await encode("image/jpeg");
  if (!blob) return file;
  return blob;
}
