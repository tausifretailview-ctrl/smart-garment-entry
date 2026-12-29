import { useEffect, useState } from "react";
import type { OfficialMedia } from "../../../../supabase/functions/_shared/officialWhatsApp";

/** A file just picked, or one already uploaded. */
export type Poster = File | OfficialMedia | null;

/** A link to show the poster, for a file just picked or one already uploaded. */
export function usePosterUrl(poster: Poster): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!(poster instanceof File)) {
      setUrl(poster?.url ?? null);
      return;
    }
    const made = URL.createObjectURL(poster);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [poster]);
  return url;
}
