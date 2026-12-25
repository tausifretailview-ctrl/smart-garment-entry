import { useEffect, useState } from "react";
import { ImageOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { isUsableImageUrl } from "@/lib/productImages";
import { thumbUrlFor } from "@/lib/photoThumbs";

/**
 * Small product photo for report rows and the Field Sales app. Lazy-loaded; a missing or broken
 * photo shows a light placeholder of the same size so rows stay aligned.
 */
export function ProductThumb({
  url,
  alt = "",
  size = 40,
  className,
  onClick,
}: {
  url?: string | null;
  alt?: string;
  size?: number;
  className?: string;
  onClick?: (e: React.MouseEvent<HTMLImageElement>) => void;
}) {
  // 0 = small copy, 1 = full photo (old photos have no small copy yet), 2 = placeholder.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => setAttempt(0), [url]);
  const small = isUsableImageUrl(url) ? thumbUrlFor(url) : "";
  const src = attempt === 0 ? small : url ?? "";
  const show = isUsableImageUrl(url) && attempt < 2;
  const box = { width: size, height: size };
  if (!show) {
    return (
      <span
        className={cn("inline-flex shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground/50", className)}
        style={box}
        aria-hidden
      >
        <ImageOff style={{ width: size * 0.4, height: size * 0.4 }} />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setAttempt((a) => (a === 0 && small !== url ? 1 : 2))}
      onClick={onClick}
      className={cn("shrink-0 rounded-md border bg-white object-cover", onClick && "cursor-zoom-in", className)}
      style={box}
      data-testid="product-thumb"
    />
  );
}
