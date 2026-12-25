import { useRef, useState } from "react";
import { uploadPhotoThumb, withThumbPaths } from "@/lib/photoThumbs";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { prepareProductPhoto } from "@/lib/data/productColorImages";
import { Camera, ImageIcon, Loader2, X } from "lucide-react";
import { db, errMsg, lotPhotosKey, packingsKey, SQL177_HINT, type MfgPhoto, type MfgPhotoStep } from "./mfgData";

/** A picture shown on a step that is not a lot photo (e.g. the product or fabric photo from Product Master). */
export interface MfgExtraPhoto {
  key: string;
  url: string;
  caption: string;
}

/** Photo shown large with its caption. */
export function MfgPhotoViewer({ photo, onClose }: { photo: { url: string; caption: string } | null; onClose: () => void }) {
  return (
    <Dialog open={!!photo} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="text-base">{photo?.caption || "Photo"}</DialogTitle>
        </DialogHeader>
        {photo && (
          <img src={photo.url} alt={photo.caption || "Photo"} className="w-full max-h-[70vh] object-contain rounded-md bg-slate-50" />
        )}
      </DialogContent>
    </Dialog>
  );
}

export function MfgThumb({
  url,
  caption,
  size = "md",
  onClick,
  className,
}: {
  url: string | null | undefined;
  caption?: string;
  size?: "sm" | "md" | "lg";
  onClick?: () => void;
  className?: string;
}) {
  const box = size === "sm" ? "h-10 w-10" : size === "lg" ? "h-24 w-24" : "h-16 w-16";
  if (!url) {
    return (
      <div className={cn(box, "rounded-md border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center text-slate-400 shrink-0", className)}>
        <ImageIcon className="h-4 w-4" />
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      title={caption}
      className={cn(box, "rounded-md border border-slate-200 bg-white overflow-hidden shrink-0 hover:ring-2 hover:ring-primary/50", className)}
    >
      <img src={url} alt={caption || "Photo"} className="h-full w-full object-cover" loading="lazy" />
    </button>
  );
}

/**
 * Photos of one step of a lot: thumbnails, a big view on click, and "Add photo" (camera on a phone).
 * Files go to the product-images bucket under <organization_id>/mfg/<lot_id>/.
 */
export function MfgPhotoStrip({
  orgId,
  lotId,
  step,
  stageId,
  jobCardId,
  packingId,
  photos,
  extras = [],
  missing,
  canAdd = true,
  defaultCaption,
  emptyText,
}: {
  orgId: string;
  lotId: string;
  step: MfgPhotoStep;
  stageId?: string | null;
  jobCardId?: string | null;
  packingId?: string | null;
  photos: MfgPhoto[];
  extras?: MfgExtraPhoto[];
  /** SQL 177 not run yet. */
  missing?: boolean;
  canAdd?: boolean;
  defaultCaption?: string;
  emptyText?: string;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<{ url: string; caption: string } | null>(null);

  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      for (const file of files) {
        const blob = await prepareProductPhoto(file);
        const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
        const path = `${orgId}/mfg/${lotId}/${step}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from("product-images")
          .upload(path, blob, { contentType: blob.type || "image/jpeg", cacheControl: "31536000", upsert: false });
        if (upErr) throw new Error(/fetch|network/i.test(upErr.message) ? "No internet: the photo was not uploaded. Try again." : upErr.message);
        await uploadPhotoThumb("product-images", path, blob);
        const url = supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl;
        const { error } = await db.from("mfg_photos").insert({
          organization_id: orgId,
          lot_id: lotId,
          step,
          stage_id: stageId || null,
          job_card_id: jobCardId || null,
          packing_id: packingId || null,
          image_url: url,
          caption: defaultCaption || null,
        });
        if (error) {
          void supabase.storage.from("product-images").remove(withThumbPaths([path]));
          throw error;
        }
      }
    },
    onSuccess: (_d, files) => {
      toast({ title: files.length > 1 ? `${files.length} photos added` : "Photo added" });
      void queryClient.invalidateQueries({ queryKey: lotPhotosKey(lotId) });
      void queryClient.invalidateQueries({ queryKey: packingsKey(orgId) });
    },
    onError: (e) => toast({ title: "Photo not saved", description: errMsg(e), variant: "destructive" }),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("mfg_photos").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: lotPhotosKey(lotId) }),
    onError: (e) => toast({ title: "Could not remove photo", description: errMsg(e), variant: "destructive" }),
  });

  const nothing = photos.length === 0 && extras.length === 0;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {extras.map((x) => (
        <div key={x.key} className="relative">
          <MfgThumb url={x.url} caption={x.caption} onClick={() => setView({ url: x.url, caption: x.caption })} />
        </div>
      ))}
      {photos.map((p) => (
        <div key={p.id} className="relative group">
          <MfgThumb url={p.image_url} caption={p.caption || undefined}
            onClick={() => setView({ url: p.image_url, caption: p.caption || "" })} />
          {canAdd && (
            <button
              type="button"
              aria-label="Remove photo"
              className="absolute -top-1.5 -right-1.5 hidden group-hover:flex h-5 w-5 items-center justify-center rounded-full bg-red-600 text-white shadow"
              onClick={() => remove.mutate(p.id)}
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      ))}
      {nothing && emptyText && <span className="text-xs text-muted-foreground">{emptyText}</span>}
      {canAdd && (
        missing ? (
          <span className="text-xs text-amber-700">{SQL177_HINT}</span>
        ) : (
          <>
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              className="hidden"
              onChange={(e) => {
                const files = Array.from(e.target.files || []);
                e.target.value = "";
                if (files.length) upload.mutate(files);
              }}
            />
            <Button type="button" size="sm" variant="outline" className="h-16 w-16 flex-col gap-1 p-1 text-[11px]"
              disabled={upload.isPending} onClick={() => inputRef.current?.click()}>
              {upload.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
              {upload.isPending ? "Saving" : "Add photo"}
            </Button>
          </>
        )
      )}
      <MfgPhotoViewer photo={view} onClose={() => setView(null)} />
    </div>
  );
}
