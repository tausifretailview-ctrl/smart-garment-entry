import { useState } from "react";
import { ImageDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { makeMissingShopThumbs, type ThumbBackfillProgress } from "@/lib/photoThumbs";

/**
 * Website → Theme: make the small copies for photos uploaded before small copies existed.
 * New photos get theirs at upload. Runs in this browser; safe to run again (skips done photos).
 */
export function MakeSmallPhotosCard({ orgId }: { orgId: string }) {
  const [progress, setProgress] = useState<ThumbBackfillProgress | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setRunning(true);
    setError(null);
    try {
      await makeMissingShopThumbs(orgId, setProgress);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read the photo list");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" data-testid="make-small-photos">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-slate-800">Small photos for faster pages</p>
          <p className="text-muted-foreground">
            Product cards, POS and the phone app show a small copy of each photo. New photos get one when uploaded; this
            makes them for older photos. Keep this page open until it finishes.
          </p>
        </div>
        <Button size="sm" variant="outline" className="h-9" disabled={!orgId || running} onClick={() => void run()}>
          {running ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <ImageDown className="mr-1 h-4 w-4" />}
          {running ? "Making…" : "Make small photos"}
        </Button>
      </div>
      {progress ? (
        <p className="mt-1.5 text-slate-700" data-testid="make-small-photos-progress">
          {progress.done} of {progress.total} photos checked: {progress.made} made, {progress.skipped} already had one
          {progress.failed ? `, ${progress.failed} could not be made` : ""}.
        </p>
      ) : null}
      {error ? <p className="mt-1.5 text-destructive">{error}</p> : null}
    </div>
  );
}
