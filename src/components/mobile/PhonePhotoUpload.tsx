import { useRef, useState } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, ImagePlus, Loader2, Search, X } from "lucide-react";
import { toast } from "sonner";
import { ProductPhotoViewer } from "@/components/ProductPhotoViewer";
import { cn } from "@/lib/utils";
import { fetchColorCards, saveColorPhoto, type ColorCard, type PhotoFilter, type PhotoSaveStep } from "@/lib/data/productColorImages";

export const PHONE_PHOTO_QUERY_HEAD = "phone-product-photos";
const PAGE = 30;
const STEP_LABEL: Record<PhotoSaveStep, string> = { preparing: "Preparing…", uploading: "Uploading…", saving: "Saving…" };

/**
 * Product photos from the phone (Field Sales and the owner app, Dec 2026): find the article,
 * then take a photo with the camera or pick one from the gallery. The same colour-wise photos
 * as Product Master → Photos: one photo for every size, MRP and price of the article's colour.
 */
export function PhonePhotoUpload({ orgId, accent = "orange" }: { orgId: string; accent?: "orange" | "blue" }) {
  const queryClient = useQueryClient();
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<PhotoFilter>("missing");
  // Every card being saved and its step: a salesman can take the next photo while one uploads.
  const [busy, setBusy] = useState<ReadonlyMap<string, PhotoSaveStep>>(() => new Map());
  const [viewer, setViewer] = useState<{ url: string; name: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const target = useRef<ColorCard | null>(null);

  const query = useInfiniteQuery({
    queryKey: [PHONE_PHOTO_QUERY_HEAD, orgId, search, filter],
    enabled: !!orgId,
    staleTime: 30_000,
    // The app's default watches data/error only: "Load more" shows its spinner while it loads.
    notifyOnChangeProps: ["data", "error", "isFetchingNextPage"],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const page = await fetchColorCards(orgId, { search, photo: filter, limit: PAGE, offset: pageParam });
      if (!page) throw new Error("Product photos need SQL 77 in the database.");
      return page;
    },
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.cards.length, 0);
      return last.cards.length === PAGE && loaded < last.total ? loaded : undefined;
    },
  });
  const cards = (query.data?.pages ?? []).flatMap((p) => p.cards);
  const first = query.data?.pages[0];
  const keyOf = (c: ColorCard) => `${c.product_id}|${c.color}`;

  const choose = (card: ColorCard, from: "camera" | "gallery") => {
    target.current = card;
    (from === "camera" ? cameraInput : galleryInput).current?.click();
  };

  const onFile = async (file: File | undefined) => {
    const card = target.current;
    if (!file || !card) return;
    const key = keyOf(card);
    target.current = null;
    if (busy.has(key)) return;
    const setStep = (step: PhotoSaveStep | null) =>
      setBusy((old) => {
        const next = new Map(old);
        if (step) next.set(key, step);
        else next.delete(key);
        return next;
      });
    setStep("preparing");
    const queryKey = [PHONE_PHOTO_QUERY_HEAD, orgId, search, filter];
    try {
      const url = await saveColorPhoto(orgId, card, file, setStep);
      // Show it at once on this card (and the "with photo" count); the lists of every screen reload.
      queryClient.setQueryData<typeof query.data>(queryKey, (old) => {
        if (!old) return old;
        const hadPhoto = old.pages.some((p) => p.cards.some((c) => keyOf(c) === key && !!c.image_url));
        return {
          ...old,
          pages: old.pages.map((p, i) => ({
            ...p,
            withPhoto: i === 0 && !hadPhoto ? Math.min(p.all, p.withPhoto + 1) : p.withPhoto,
            cards: p.cards.map((c) => (keyOf(c) === key ? { ...c, image_url: url, photo_count: c.product_ids.length } : c)),
          })),
        };
      });
      void queryClient.invalidateQueries({ queryKey: ["product-color-cards"] });
      void queryClient.invalidateQueries({ queryKey: ["catalogue-products"] });
      toast.success(`Photo saved: ${card.product_name}${card.color ? ` · ${card.color}` : ""}`, {
        description: card.product_ids.length > 1 ? `For all ${card.product_ids.length} sizes / prices of this article.` : undefined,
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Photo not saved");
    } finally {
      setStep(null);
    }
  };

  const tone = accent === "orange" ? "bg-orange-700 active:bg-orange-800" : "bg-blue-700 active:bg-blue-800";
  const chip = (on: boolean) =>
    cn("rounded-full border px-3 py-1.5 text-sm font-semibold", on ? "border-slate-800 bg-slate-800 text-white" : "border-slate-200 bg-white text-slate-700");

  return (
    <div className="space-y-3 px-3 pb-6 pt-3" data-testid="phone-photo-upload">
      {/* Hidden file pickers: camera (back camera) and gallery. */}
      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        data-testid="phone-photo-camera-input"
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={galleryInput}
        type="file"
        accept="image/*"
        className="hidden"
        data-testid="phone-photo-gallery-input"
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
        <input
          value={searchText}
          onChange={(e) => {
            const v = e.target.value;
            setSearchText(v);
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => setSearch(v.trim()), 350);
          }}
          placeholder="Article, brand or colour"
          autoCapitalize="characters"
          className="h-12 w-full rounded-2xl border border-slate-200 bg-white pl-11 pr-10 text-base font-medium text-slate-900 outline-none focus:border-slate-400"
          aria-label="Search products"
        />
        {searchText ? (
          <button
            type="button"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
            onClick={() => {
              setSearchText("");
              setSearch("");
            }}
            aria-label="Clear search"
          >
            <X className="h-5 w-5" />
          </button>
        ) : null}
      </div>

      <div className="flex gap-2" role="tablist" aria-label="Photo filter">
        {(
          [
            ["missing", "No photo"],
            ["all", "All"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={filter === id} className={chip(filter === id)} onClick={() => setFilter(id)}>
            {label}
          </button>
        ))}
        {first ? (
          <span className="ml-auto self-center text-xs text-slate-500" data-testid="phone-photo-count">
            {first.withPhoto} of {first.all} with photo
          </span>
        ) : null}
      </div>

      {query.isLoading ? (
        <div className="flex items-center gap-2 py-6 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading products…
        </div>
      ) : query.isError ? (
        <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{(query.error as Error).message}</p>
      ) : cards.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500" data-testid="phone-photo-empty">
          {filter === "missing" ? "Every product here has a photo." : "No products found."}
        </p>
      ) : (
        <div className="space-y-2">
          {cards.map((c) => {
            const key = keyOf(c);
            const step = busy.get(key);
            const isBusy = !!step;
            return (
              <div key={key} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-sm" data-testid="phone-photo-card">
                <button
                  type="button"
                  className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-slate-100"
                  onClick={() => (c.image_url ? setViewer({ url: c.image_url, name: c.product_name }) : choose(c, "camera"))}
                  aria-label={c.image_url ? `View photo of ${c.product_name}` : `Take a photo of ${c.product_name}`}
                >
                  {c.image_url ? (
                    <img src={c.image_url} alt="" className="h-full w-full object-cover" loading="lazy" />
                  ) : (
                    <span className="flex h-full w-full flex-col items-center justify-center text-[11px] font-semibold text-slate-400">
                      <Camera className="mb-0.5 h-6 w-6" />
                      No photo
                    </span>
                  )}
                  {isBusy ? (
                    <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-white/80" data-testid="phone-photo-busy">
                      <Loader2 className="h-6 w-6 animate-spin text-slate-700" />
                      <span className="text-[11px] font-semibold text-slate-700">{STEP_LABEL[step]}</span>
                    </span>
                  ) : null}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-bold text-slate-900">{c.product_name}</div>
                  <div className="truncate text-xs text-slate-500">
                    {[c.brand, c.color].filter(Boolean).join(" · ") || "—"}
                  </div>
                  {c.sizes ? <div className="truncate text-xs text-slate-500">{c.sizes}</div> : null}
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => choose(c, "camera")}
                      className={cn("flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl text-sm font-semibold text-white disabled:opacity-60", tone)}
                      data-testid="phone-photo-take"
                    >
                      <Camera className="h-4 w-4" /> {c.image_url ? "Retake" : "Camera"}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => choose(c, "gallery")}
                      className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 active:bg-slate-50 disabled:opacity-60"
                      data-testid="phone-photo-pick"
                    >
                      <ImagePlus className="h-4 w-4" /> Gallery
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
          {query.hasNextPage ? (
            <button
              type="button"
              onClick={() => void query.fetchNextPage()}
              disabled={query.isFetchingNextPage}
              className="flex h-11 w-full items-center justify-center rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700"
            >
              {query.isFetchingNextPage ? <Loader2 className="h-4 w-4 animate-spin" /> : "Load more"}
            </button>
          ) : null}
        </div>
      )}
      <ProductPhotoViewer url={viewer?.url} name={viewer?.name} onClose={() => setViewer(null)} />
    </div>
  );
}
