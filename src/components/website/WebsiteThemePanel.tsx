import { MakeSmallPhotosCard } from "@/components/website/MakeSmallPhotosCard";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Check, ExternalLink, ImagePlus, Monitor, Smartphone, Tag, Trash2, Video } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { INSIGHTS_TAB_SHELL, InsightsPanel } from "@/components/business-insights/insightsLayout";
import { STALE_SETTINGS } from "@/lib/queryStaleTimes";
import { Input } from "@/components/ui/input";
import {
  loadStorefrontLook,
  loadVideoTagChoices,
  saveStorefrontBanners,
  saveStorefrontShowcase,
  saveStorefrontTheme,
  saveStorefrontVideos,
  uploadStorefrontBannerImage,
  uploadStorefrontVideo,
  type StorefrontLook,
  type VideoTagChoice,
} from "@/lib/storefrontThemeIo";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  STOREFRONT_BANNERS_MAX,
  moveStorefrontBanner,
  type StorefrontBanner,
} from "@/lib/storefrontBanners";
import {
  STOREFRONT_VIDEOS_MAX,
  STOREFRONT_VIDEO_MAX_MB,
  STOREFRONT_VIDEO_PRODUCTS_MAX,
  moveStorefrontVideo,
  type StorefrontVideo,
} from "@/lib/storefrontVideos";
import { useWebsiteSections } from "@/hooks/useWebsiteSections";
import { StoreSizeHelperSettings } from "@/components/website/StoreSizeHelperSettings";
import { StoreTrialRoomSettings } from "@/components/website/StoreTrialRoomSettings";
import { StoreSignalsSettings } from "@/components/website/StoreSignalsSettings";
import { StoreOutOfStockSettings } from "@/components/website/StoreOutOfStockSettings";
import { StoreDiscountSettings } from "@/components/website/StoreDiscountSettings";
import { StoreRequestsSettings } from "@/components/website/StoreRequestsSettings";
import { StoreStripsSettings } from "@/components/website/StoreStripsSettings";
import { activeWebsiteSections } from "@/lib/websiteSections";
import {
  STOREFRONT_THEMES,
  resolveStorefrontTheme,
  type StorefrontThemeId,
} from "@/lib/storefrontThemes";
import { cn } from "@/lib/utils";

/** Small drawn sketch of each theme's home page, so the choice is visible before saving. */
function ThemeSketch({ id }: { id: StorefrontThemeId }) {
  if (id === "street") {
    return (
      <div className="h-28 w-full overflow-hidden rounded border border-slate-200 bg-white" aria-hidden="true">
        <div className="h-2 bg-black" />
        <div className="flex h-4 items-center justify-between border-b border-slate-200 px-2">
          <span className="h-1 w-5 bg-slate-300" />
          <span className="h-1.5 w-10 bg-black" />
          <span className="h-1 w-5 bg-slate-300" />
        </div>
        <div className="h-9 bg-slate-800" />
        <div className="grid grid-cols-4 gap-1 p-1.5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i}>
              <div className="h-6 bg-slate-200" />
              <div className="mt-0.5 h-1 w-4/5 bg-black" />
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (id === "zari") {
    return (
      <div className="h-28 w-full overflow-hidden rounded border border-slate-200 bg-[#fffcf8]" aria-hidden="true">
        <div className="h-1.5 bg-[#b3124f]" />
        <div className="flex h-4 items-center justify-between px-2">
          <span className="h-1.5 w-6 rounded-full bg-slate-200" />
          <span className="h-1.5 w-10 rounded-full bg-[#b3124f]" />
          <span className="h-1 w-4 bg-slate-300" />
        </div>
        <div className="flex h-9 items-center gap-2 bg-[#431426] px-2">
          <div className="flex-1">
            <span className="block h-1.5 w-10 bg-white" />
            <span className="mt-1 block h-px w-8 bg-[#ead7ae]" />
          </div>
          {[0, 1].map((i) => (
            <span key={i} className="h-7 w-4 rounded-t-full bg-[#ead7ae]" />
          ))}
        </div>
        <div className="grid grid-cols-4 gap-1.5 px-2 pt-1.5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i}>
              <div className="h-6 rounded-t-full bg-[#fbf2ef]" />
              <div className="mx-auto mt-0.5 h-1 w-3/5 bg-[#b98a3a]" />
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (id === "ella-noor") {
    return (
      <div className="h-28 w-full overflow-hidden rounded border border-slate-200 bg-white" aria-hidden="true">
        <div className="h-1.5 bg-[#12100e]" />
        <div className="flex h-4 items-center gap-2 border-b border-[#c9a227]/40 px-2">
          <span className="h-1.5 w-8 bg-[#12100e]" />
          <span className="ml-auto h-1 w-10 bg-slate-300" />
        </div>
        <div className="flex h-11 items-end bg-[#3a2f25] p-1.5">
          <span className="h-1.5 w-12 bg-[#c9a227]" />
        </div>
        <div className="grid grid-cols-3 gap-1 p-1.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-7 bg-[#f5f3ef]" />
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="h-28 w-full overflow-hidden rounded border border-slate-200 bg-slate-50" aria-hidden="true">
      <div className="flex h-5 items-center gap-2 bg-white px-2">
        <span className="h-2 w-2 rounded-full bg-amber-400" />
        <span className="h-1.5 w-10 bg-slate-400" />
      </div>
      <div className="grid grid-cols-3 gap-1.5 p-2">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="rounded-md bg-white p-1 shadow-sm">
            <div className="h-5 rounded bg-slate-200" />
            <div className="mt-1 h-1 w-3/4 bg-slate-300" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function WebsiteThemePanel({
  orgId,
  orgSlug,
  storeUrl,
}: {
  orgId?: string;
  orgSlug: string;
  storeUrl: string;
}) {
  const queryClient = useQueryClient();
  const themeQuery = useQuery({
    queryKey: ["website_theme", orgId],
    enabled: !!orgId,
    staleTime: STALE_SETTINGS,
    queryFn: () => loadStorefrontLook(orgId!),
  });

  const live = resolveStorefrontTheme(themeQuery.data?.theme, orgSlug);
  const [choice, setChoice] = useState<StorefrontThemeId>(live);
  useEffect(() => {
    if (themeQuery.isSuccess) setChoice(live);
  }, [themeQuery.isSuccess, live]);

  const save = useMutation({
    mutationFn: () => saveStorefrontTheme(orgId!, choice),
    onSuccess: () => {
      queryClient.setQueryData<StorefrontLook>(["website_theme", orgId], (prev) => ({
        banners: prev?.banners ?? [],
        videos: prev?.videos ?? [],
        showcase: prev?.showcase ?? true,
        theme: choice,
      }));
      toast.success("Store theme saved. Reload the store to see it.");
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Could not save the theme");
    },
  });

  const showcaseSave = useMutation({
    mutationFn: (enabled: boolean) => saveStorefrontShowcase(orgId!, enabled),
    onSuccess: (_data, enabled) => {
      queryClient.setQueryData<StorefrontLook>(["website_theme", orgId], (prev) => ({
        theme: prev?.theme ?? null,
        banners: prev?.banners ?? [],
        videos: prev?.videos ?? [],
        showcase: enabled,
      }));
      toast.success(enabled ? "Product slideshow is on. Reload the store to see it." : "Product slideshow is off.");
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Could not save the slideshow setting");
    },
  });

  const chosen = STOREFRONT_THEMES.find((t) => t.id === choice) ?? STOREFRONT_THEMES[0];
  const dirty = choice !== live;

  return (
    <div className={INSIGHTS_TAB_SHELL}>
      <InsightsPanel
        title="Store theme"
        subtitle="How your public store looks to customers. Products, sections, menus and prices stay the same."
        className="flex-1 min-h-0"
      >
        <div className="space-y-4 overflow-y-auto p-4">
          {themeQuery.isError ? (
            <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              Could not read the saved theme. Showing the default for this store.
            </p>
          ) : null}

          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="website-theme-select">Theme</Label>
              <select
                id="website-theme-select"
                value={choice}
                disabled={!orgId || themeQuery.isLoading}
                onChange={(e) => setChoice(e.target.value as StorefrontThemeId)}
                className="h-9 min-w-[14rem] rounded-md border border-slate-200 bg-white px-2 text-sm"
              >
                {STOREFRONT_THEMES.map((theme) => (
                  <option key={theme.id} value={theme.id}>
                    {theme.label}
                    {theme.id === live ? " (in use)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <Button
              size="sm"
              className="h-9"
              disabled={!orgId || !dirty || save.isPending}
              onClick={() => save.mutate()}
            >
              {save.isPending ? "Saving…" : "Save theme"}
            </Button>
            <Button asChild variant="outline" size="sm" className="h-9">
              <a href={storeUrl} target="_blank" rel="noreferrer">
                <ExternalLink className="mr-1 h-4 w-4" />
                View store
              </a>
            </Button>
          </div>

          <p className="text-sm text-muted-foreground">
            {chosen.tagline}
            {chosen.note ? <span className="block text-amber-700">{chosen.note}</span> : null}
          </p>

          <MakeSmallPhotosCard orgId={orgId} />

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {STOREFRONT_THEMES.map((theme) => {
              const selected = theme.id === choice;
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => setChoice(theme.id)}
                  aria-pressed={selected}
                  className={cn(
                    "rounded-lg border bg-white p-3 text-left transition-colors",
                    selected ? "border-teal-600 ring-2 ring-teal-600/20" : "border-slate-200 hover:border-slate-300",
                  )}
                >
                  <ThemeSketch id={theme.id} />
                  <div className="mt-2 flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">{theme.label}</span>
                    {theme.id === live ? (
                      <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[11px] font-semibold text-teal-700">
                        In use
                      </span>
                    ) : null}
                    {selected ? <Check className="ml-auto h-4 w-4 text-teal-600" /> : null}
                  </div>
                  <ul className="mt-1.5 space-y-0.5 text-xs text-slate-600">
                    {theme.features.map((feature) => (
                      <li key={feature}>· {feature}</li>
                    ))}
                  </ul>
                </button>
              );
            })}
          </div>

          <StoreBanners
            orgId={orgId}
            saved={themeQuery.data?.banners}
            ready={themeQuery.isSuccess}
            onSaved={(banners) =>
              queryClient.setQueryData<StorefrontLook>(["website_theme", orgId], (prev) => ({
                theme: prev?.theme ?? null,
                videos: prev?.videos ?? [],
                showcase: prev?.showcase ?? true,
                banners,
              }))
            }
          />

          <StoreVideos
            orgId={orgId}
            saved={themeQuery.data?.videos}
            ready={themeQuery.isSuccess}
            onSaved={(videos) =>
              queryClient.setQueryData<StorefrontLook>(["website_theme", orgId], (prev) => ({
                theme: prev?.theme ?? null,
                banners: prev?.banners ?? [],
                showcase: prev?.showcase ?? true,
                videos,
              }))
            }
          />

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Product slideshow (Street and Zari themes)</h3>
              <p className="text-sm text-muted-foreground">
                Shows your products one by one in a 3D slideshow on the home page, under the videos. It uses
                in-stock products that have a photo, newest first. Shown on phones only; a computer screen
                leaves it out.
              </p>
            </div>
            <Button
              variant={themeQuery.data?.showcase === false ? "outline" : "default"}
              size="sm"
              className="h-9"
              disabled={!orgId || !themeQuery.isSuccess || showcaseSave.isPending}
              onClick={() => showcaseSave.mutate(themeQuery.data?.showcase === false)}
            >
              {showcaseSave.isPending
                ? "Saving…"
                : themeQuery.data?.showcase === false
                  ? "Slideshow is off — turn on"
                  : "Slideshow is on — turn off"}
            </Button>
          </div>

          <StoreOutOfStockSettings orgId={orgId} />

          <StoreDiscountSettings orgId={orgId} />

          <StoreStripsSettings orgId={orgId} />

          <StoreSizeHelperSettings orgId={orgId} />
          <StoreTrialRoomSettings orgId={orgId} />

          <StoreSignalsSettings orgId={orgId} />

          <StoreRequestsSettings orgId={orgId} />
        </div>
      </InsightsPanel>
    </div>
  );
}

/** Home-page banner images for the Street theme. Until any are added it shows sample banners. */
function StoreBanners({
  orgId,
  saved,
  ready,
  onSaved,
}: {
  orgId?: string;
  saved?: StorefrontBanner[];
  ready: boolean;
  onSaved: (banners: StorefrontBanner[]) => void;
}) {
  const sectionsQuery = useWebsiteSections(orgId);
  const sections = activeWebsiteSections(sectionsQuery.data?.sections ?? []);
  const [banners, setBanners] = useState<StorefrontBanner[]>([]);
  const [dirty, setDirty] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  // PC / phone photo of one banner: one hidden file box; photoForRef holds the banner and slot.
  const photoFileRef = useRef<HTMLInputElement | null>(null);
  const photoForRef = useRef<{ id: string; slot: BannerPhotoSlot } | null>(null);
  const [photoUploading, setPhotoUploading] = useState<string | null>(null);

  useEffect(() => {
    if (ready && !dirty) setBanners(saved ?? []);
  }, [ready, saved, dirty]);

  const change = (next: StorefrontBanner[]) => {
    setBanners(next);
    setDirty(true);
  };
  const patch = (id: string, values: Partial<StorefrontBanner>) =>
    change(banners.map((b) => (b.id === id ? { ...b, ...values } : b)));

  const save = useMutation({
    mutationFn: () => saveStorefrontBanners(orgId!, banners),
    onSuccess: () => {
      setDirty(false);
      onSaved(banners);
      toast.success("Banners saved. Reload the store to see them.");
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Could not save the banners");
    },
  });

  const onFiles = async (files: FileList | null) => {
    if (!orgId || !files || files.length === 0) return;
    const room = STOREFRONT_BANNERS_MAX - banners.length;
    const picked = Array.from(files).slice(0, room);
    setUploading(true);
    try {
      const added: StorefrontBanner[] = [];
      for (const file of picked) {
        const image_url = await uploadStorefrontBannerImage(orgId, file);
        added.push({
          id: `banner-${Date.now()}-${added.length}`,
          image_url,
          mobile_image_url: "",
          heading: "",
          subheading: "",
          target: "",
        });
      }
      change([...banners, ...added]);
      toast.success(`${added.length} image${added.length === 1 ? "" : "s"} uploaded. Press Save banners to publish.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const pickPhoto = (bannerId: string, slot: BannerPhotoSlot) => {
    photoForRef.current = { id: bannerId, slot };
    photoFileRef.current?.click();
  };

  const onPhotoFile = async (files: FileList | null) => {
    const target = photoForRef.current;
    const file = files?.[0];
    if (!orgId || !target || !file) return;
    setPhotoUploading(`${target.id}:${target.slot}`);
    try {
      const url = await uploadStorefrontBannerImage(orgId, file);
      setBanners((prev) => prev.map((b) => (b.id === target.id ? { ...b, [target.slot]: url } : b)));
      setDirty(true);
      toast.success(
        `${target.slot === "image_url" ? "PC" : "Phone"} photo uploaded. Press Save banners to publish.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setPhotoUploading(null);
      photoForRef.current = null;
      if (photoFileRef.current) photoFileRef.current.value = "";
    }
  };

  const full = banners.length >= STOREFRONT_BANNERS_MAX;

  return (
    <div className="space-y-3 border-t border-slate-200 pt-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Home page banners (Street and Zari themes)</h3>
          <p className="text-sm text-muted-foreground">
            Until you add your own, the store shows sample banners made from your products. Each banner has two
            photos:
          </p>
          <ul className="list-disc pl-5 text-sm text-muted-foreground">
            <li>
              <span className="font-medium text-slate-700">PC photo</span>: a wide image, about 1920 × 800. Computers
              always show the banner wide; a square or tall photo is cut at the top and bottom.
            </li>
            <li>
              <span className="font-medium text-slate-700">Phone photo</span> (optional): a tall image, about 1080 ×
              1620, for a tall banner on phones like big fashion stores. Without one, phones show the PC photo, smaller.
            </li>
          </ul>
        </div>
        <div className="flex gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => void onFiles(e.target.files)}
          />
          <input
            ref={photoFileRef}
            type="file"
            accept="image/*"
            className="hidden"
            data-testid="banner-photo-file"
            onChange={(e) => void onPhotoFile(e.target.files)}
          />
          <Button
            variant="outline"
            size="sm"
            className="h-9"
            disabled={!orgId || !ready || uploading || full}
            onClick={() => fileRef.current?.click()}
          >
            <ImagePlus className="mr-1 h-4 w-4" />
            {uploading ? "Uploading…" : full ? `Maximum ${STOREFRONT_BANNERS_MAX}` : "Add banner (PC photo)"}
          </Button>
          <Button size="sm" className="h-9" disabled={!orgId || !dirty || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? "Saving…" : "Save banners"}
          </Button>
        </div>
      </div>

      {banners.length === 0 ? (
        <p className="rounded-md border border-dashed border-slate-300 px-3 py-4 text-sm text-slate-600">
          No banner images yet. The store is showing the sample banners.
        </p>
      ) : (
        <ul className="space-y-2">
          {banners.map((banner, index) => (
            <li key={banner.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-2">
              <div className="flex shrink-0 gap-3">
                <BannerPhotoSlotCard
                  label="PC photo"
                  hint="wide"
                  url={banner.image_url}
                  wide
                  bannerNo={index + 1}
                  uploading={photoUploading === `${banner.id}:image_url`}
                  disabled={!orgId || photoUploading !== null}
                  onPick={() => pickPhoto(banner.id, "image_url")}
                />
                <BannerPhotoSlotCard
                  label="Phone photo"
                  hint="tall"
                  url={banner.mobile_image_url}
                  bannerNo={index + 1}
                  uploading={photoUploading === `${banner.id}:mobile_image_url`}
                  disabled={!orgId || photoUploading !== null}
                  onPick={() => pickPhoto(banner.id, "mobile_image_url")}
                  onRemove={() => patch(banner.id, { mobile_image_url: "" })}
                />
              </div>
              <div className="grid min-w-[16rem] flex-1 gap-2 sm:grid-cols-3">
                <Input
                  value={banner.heading}
                  maxLength={60}
                  placeholder="Heading (optional)"
                  aria-label={`Banner ${index + 1} heading`}
                  onChange={(e) => patch(banner.id, { heading: e.target.value })}
                />
                <Input
                  value={banner.subheading}
                  maxLength={120}
                  placeholder="Small line (optional)"
                  aria-label={`Banner ${index + 1} small line`}
                  onChange={(e) => patch(banner.id, { subheading: e.target.value })}
                />
                <select
                  value={banner.target}
                  aria-label={`Banner ${index + 1} opens`}
                  onChange={(e) => patch(banner.id, { target: e.target.value })}
                  className="h-10 rounded-md border border-slate-200 bg-white px-2 text-sm"
                >
                  <option value="">Opens: all products</option>
                  {sections.map((section) => (
                    <option key={section.id} value={section.slug}>
                      Opens: {section.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9"
                  aria-label="Move up"
                  disabled={index === 0}
                  onClick={() => change(moveStorefrontBanner(banners, index, -1))}
                >
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9"
                  aria-label="Move down"
                  disabled={index === banners.length - 1}
                  onClick={() => change(moveStorefrontBanner(banners, index, 1))}
                >
                  <ArrowDown className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 text-destructive"
                  aria-label="Remove banner"
                  onClick={() => change(banners.filter((b) => b.id !== banner.id))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type BannerPhotoSlot = "image_url" | "mobile_image_url";

/** One of a banner's two photos (PC: wide, phone: tall): preview with its own upload button. */
function BannerPhotoSlotCard({
  label,
  hint,
  url,
  wide = false,
  bannerNo,
  uploading,
  disabled,
  onPick,
  onRemove,
}: {
  label: string;
  hint: string;
  url: string;
  wide?: boolean;
  bannerNo: number;
  uploading: boolean;
  disabled: boolean;
  onPick: () => void;
  onRemove?: () => void;
}) {
  const Icon = wide ? Monitor : Smartphone;
  return (
    <div className="flex flex-col items-start gap-1" data-testid={`banner-${bannerNo}-${wide ? "pc" : "phone"}-slot`}>
      <span className="flex items-center gap-1 text-xs font-medium text-slate-700">
        <Icon className="h-3.5 w-3.5" />
        {label} <span className="font-normal text-muted-foreground">({hint})</span>
      </span>
      {url ? (
        <img
          src={url}
          alt=""
          title={label}
          className={cn("rounded border border-slate-200 object-cover", wide ? "h-16 w-36" : "h-16 w-11")}
        />
      ) : (
        <div className="flex h-16 w-11 items-center justify-center rounded border border-dashed border-slate-300 text-[10px] text-muted-foreground">
          None
        </div>
      )}
      <div className="flex gap-1">
        <Button
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs"
          aria-label={`Banner ${bannerNo} ${label.toLowerCase()}`}
          disabled={disabled}
          onClick={onPick}
        >
          {uploading ? "Uploading…" : url ? "Change" : "Add"}
        </Button>
        {url && onRemove ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-destructive"
            aria-label={`Remove banner ${bannerNo} ${label.toLowerCase()}`}
            onClick={onRemove}
          >
            Remove
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** Street theme "Watch & shop" row: short portrait shop videos, played muted in a sideways row. */
function StoreVideos({
  orgId,
  saved,
  ready,
  onSaved,
}: {
  orgId?: string;
  saved?: StorefrontVideo[];
  ready: boolean;
  onSaved: (videos: StorefrontVideo[]) => void;
}) {
  const sectionsQuery = useWebsiteSections(orgId);
  const sections = activeWebsiteSections(sectionsQuery.data?.sections ?? []);
  const [videos, setVideos] = useState<StorefrontVideo[]>([]);
  const [dirty, setDirty] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (ready && !dirty) setVideos(saved ?? []);
  }, [ready, saved, dirty]);

  const change = (next: StorefrontVideo[]) => {
    setVideos(next);
    setDirty(true);
  };
  const patch = (id: string, values: Partial<StorefrontVideo>) =>
    change(videos.map((v) => (v.id === id ? { ...v, ...values } : v)));

  const save = useMutation({
    mutationFn: () => saveStorefrontVideos(orgId!, videos),
    onSuccess: () => {
      setDirty(false);
      onSaved(videos);
      toast.success("Videos saved. Reload the store to see them.");
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Could not save the videos");
    },
  });

  const onFiles = async (files: FileList | null) => {
    if (!orgId || !files || files.length === 0) return;
    const room = STOREFRONT_VIDEOS_MAX - videos.length;
    const picked = Array.from(files).slice(0, room);
    const added: StorefrontVideo[] = [];
    try {
      for (const [i, file] of picked.entries()) {
        setUploading(`Uploading ${i + 1} of ${picked.length}…`);
        const video_url = await uploadStorefrontVideo(orgId, file);
        added.push({ id: `video-${Date.now()}-${added.length}`, video_url, caption: "", target: "", product_ids: [] });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      if (added.length > 0) {
        change([...videos, ...added]);
        toast.success(`${added.length} video${added.length === 1 ? "" : "s"} uploaded. Press Save videos to publish.`);
      }
      setUploading(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const full = videos.length >= STOREFRONT_VIDEOS_MAX;
  // Published products for "Tag products" (loaded once a video exists).
  const tagChoicesQuery = useQuery({
    queryKey: ["website_video_tag_choices", orgId],
    enabled: !!orgId && videos.length > 0,
    staleTime: STALE_SETTINGS,
    queryFn: () => loadVideoTagChoices(orgId!),
  });

  return (
    <div className="space-y-3 border-t border-slate-200 pt-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Home page videos — Watch &amp; shop (Street and Zari themes)</h3>
          <p className="text-sm text-muted-foreground">
            Short portrait clips (reels) of your shop, shown in a sideways row under the banners. They play without
            sound. Use MP4, 9:16, 15–40 seconds, up to {STOREFRONT_VIDEO_MAX_MB} MB each. Shown on phones only; a
            computer screen leaves them out.
          </p>
        </div>
        <div className="flex gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v"
            multiple
            className="hidden"
            onChange={(e) => void onFiles(e.target.files)}
          />
          <Button
            variant="outline"
            size="sm"
            className="h-9"
            disabled={!orgId || !ready || !!uploading || full}
            onClick={() => fileRef.current?.click()}
          >
            <Video className="mr-1 h-4 w-4" />
            {uploading ?? (full ? `Maximum ${STOREFRONT_VIDEOS_MAX}` : "Add video")}
          </Button>
          <Button size="sm" className="h-9" disabled={!orgId || !dirty || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? "Saving…" : "Save videos"}
          </Button>
        </div>
      </div>

      {videos.length === 0 ? (
        <p className="rounded-md border border-dashed border-slate-300 px-3 py-4 text-sm text-slate-600">
          No videos yet. The Watch &amp; shop row is hidden until you add one.
        </p>
      ) : (
        <ul className="space-y-2">
          {videos.map((video, index) => (
            <li key={video.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-2">
              <video
                src={video.video_url}
                muted
                playsInline
                preload="metadata"
                className="h-24 w-[54px] shrink-0 rounded border border-slate-200 bg-slate-100 object-cover"
              />
              <div className="grid min-w-[16rem] flex-1 gap-2 sm:grid-cols-2">
                <Input
                  value={video.caption}
                  maxLength={80}
                  placeholder="Caption (optional)"
                  aria-label={`Video ${index + 1} caption`}
                  onChange={(e) => patch(video.id, { caption: e.target.value })}
                />
                <select
                  value={video.target}
                  aria-label={`Video ${index + 1} Shop now opens`}
                  onChange={(e) => patch(video.id, { target: e.target.value })}
                  className="h-10 rounded-md border border-slate-200 bg-white px-2 text-sm"
                >
                  <option value="">No Shop now button</option>
                  {sections.map((section) => (
                    <option key={section.id} value={section.slug}>
                      Shop now opens: {section.label}
                    </option>
                  ))}
                </select>
                <VideoProductTags
                  index={index}
                  selected={video.product_ids}
                  choices={tagChoicesQuery.data ?? []}
                  loading={tagChoicesQuery.isLoading}
                  onChange={(product_ids) => patch(video.id, { product_ids })}
                />
              </div>
              <div className="flex shrink-0 gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9"
                  aria-label="Move up"
                  disabled={index === 0}
                  onClick={() => change(moveStorefrontVideo(videos, index, -1))}
                >
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9"
                  aria-label="Move down"
                  disabled={index === videos.length - 1}
                  onClick={() => change(moveStorefrontVideo(videos, index, 1))}
                >
                  <ArrowDown className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 text-destructive"
                  aria-label="Remove video"
                  onClick={() => change(videos.filter((v) => v.id !== video.id))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** "Shop the look": pick up to four published products that appear in a video. */
function VideoProductTags({
  index,
  selected,
  choices,
  loading,
  onChange,
}: {
  index: number;
  selected: string[];
  choices: VideoTagChoice[];
  loading: boolean;
  onChange: (productIds: string[]) => void;
}) {
  const [filter, setFilter] = useState("");
  const term = filter.trim().toLowerCase();
  const shown = (term ? choices.filter((c) => c.name.toLowerCase().includes(term)) : choices).slice(0, 60);
  const full = selected.length >= STOREFRONT_VIDEO_PRODUCTS_MAX;
  const toggle = (id: string) => {
    if (selected.includes(id)) onChange(selected.filter((s) => s !== id));
    else if (!full) onChange([...selected, id]);
  };
  const names = selected.map((id) => choices.find((c) => c.productId === id)?.name).filter(Boolean);

  return (
    <div className="sm:col-span-2">
      <Popover>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 max-w-full justify-start gap-2"
            aria-label={`Video ${index + 1} tag products`}
          >
            <Tag className="h-4 w-4 shrink-0" />
            <span className="truncate">
              {selected.length === 0
                ? "Tag products (Shop the look)"
                : `${selected.length} tagged${names.length ? `: ${names.join(", ")}` : ""}`}
            </span>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-80 p-2" align="start">
          <p className="px-1 pb-2 text-xs text-muted-foreground">
            Pick up to {STOREFRONT_VIDEO_PRODUCTS_MAX} products shown in this video. Customers tap “Shop the look” on
            the video to open them.
          </p>
          <Input
            value={filter}
            placeholder="Search product…"
            className="mb-2 h-9"
            onChange={(e) => setFilter(e.target.value)}
          />
          <ul className="max-h-64 space-y-1 overflow-y-auto">
            {loading ? (
              <li className="px-2 py-3 text-sm text-muted-foreground">Loading products…</li>
            ) : shown.length === 0 ? (
              <li className="px-2 py-3 text-sm text-muted-foreground">
                {choices.length === 0 ? "No published products yet. Add products in Catalogue first." : "No match."}
              </li>
            ) : (
              shown.map((choice) => {
                const on = selected.includes(choice.productId);
                return (
                  <li key={choice.productId}>
                    <button
                      type="button"
                      disabled={!on && full}
                      onClick={() => toggle(choice.productId)}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-sm",
                        on ? "border-teal-500 bg-teal-50" : "border-transparent hover:bg-slate-50",
                        !on && full && "opacity-40",
                      )}
                    >
                      {choice.photo ? (
                        <img src={choice.photo} alt="" className="h-9 w-7 shrink-0 rounded object-cover" />
                      ) : (
                        <span className="h-9 w-7 shrink-0 rounded bg-slate-200" />
                      )}
                      <span className="min-w-0 flex-1 truncate">{choice.name}</span>
                      {on ? <Check className="h-4 w-4 shrink-0 text-teal-600" /> : null}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </PopoverContent>
      </Popover>
    </div>
  );
}
