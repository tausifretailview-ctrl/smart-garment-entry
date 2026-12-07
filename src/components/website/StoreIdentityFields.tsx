import { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { readLogoColor } from "@/lib/logoColor";
import {
  STORE_PROFILE_ADDRESS_MAX,
  STORE_PROFILE_NAME_MAX,
  type StorefrontProfile,
} from "@/lib/storefrontProfile";
import { uploadStorefrontLogo } from "@/lib/storefrontThemeIo";

const FIELD_LABEL = "text-[11px] font-semibold uppercase tracking-wide text-slate-500";

/**
 * Website → Store profile: the store's own name, logo and address.
 * Each one is optional; left empty, the store shows the company's (Settings → Company).
 */
export function StoreIdentityFields({
  orgId,
  value,
  onChange,
  companyName,
  companyLogoUrl,
  companyAddress,
  live,
}: {
  orgId?: string;
  value: StorefrontProfile;
  onChange: (next: StorefrontProfile) => void;
  companyName: string;
  companyLogoUrl: string;
  companyAddress: string;
  /** False until the database sends the profile to the store (the SQL file has run). */
  live: boolean | undefined;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const shownLogo = value.logo_url || companyLogoUrl;

  const onPick = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file || !orgId) return;
    setUploading(true);
    try {
      const logo_url = await uploadStorefrontLogo(orgId, file);
      onChange({ ...value, logo_url });
      toast.success("Logo uploaded. Press Save profile to show it on the store.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-4" data-testid="store-identity">
      <div>
        <div className="text-sm font-bold text-slate-800">Store name, logo and address</div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          What customers see on the website. Your bills and company settings do not change.
        </p>
      </div>

      {live === false ? (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status">
          You can fill these in and save now. The store starts showing them once the database update for
          the store profile (SQL 166) has been run.
        </p>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor="store-name" className={FIELD_LABEL}>
          Store name
        </Label>
        <Input
          id="store-name"
          value={value.name}
          maxLength={STORE_PROFILE_NAME_MAX}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
          placeholder={companyName || "Your shop's name"}
          // "no-uppercase": the name is shown on the website exactly as typed.
          className="no-uppercase h-9 text-sm border-slate-200 bg-white"
        />
        <p className="text-xs text-muted-foreground">
          {companyName ? `Empty shows the company name: ${companyName}.` : "Empty shows the company name."}
        </p>
      </div>

      <div className="space-y-1.5">
        <div className={FIELD_LABEL}>Store logo</div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-20 w-40 items-center justify-center rounded-md border border-slate-200 bg-slate-50 p-2">
            {shownLogo ? (
              <img src={shownLogo} alt="Store logo" className="max-h-full max-w-full object-contain" />
            ) : (
              <span className="text-xs text-slate-400">No logo</span>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              aria-label="Store logo file"
              onChange={(e) => void onPick(e.target.files)}
            />
            <Button
              type="button"
              variant="outline"
              className="h-9 text-sm"
              disabled={uploading || !orgId}
              onClick={() => fileRef.current?.click()}
            >
              {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ImagePlus className="mr-2 h-4 w-4" />}
              {value.logo_url ? "Change logo" : "Upload logo"}
            </Button>
            {value.logo_url ? (
              <Button
                type="button"
                variant="ghost"
                className="h-8 justify-start px-2 text-xs text-slate-600"
                onClick={() => onChange({ ...value, logo_url: "" })}
              >
                <Undo2 className="mr-1.5 h-3.5 w-3.5" />
                Use the company logo
              </Button>
            ) : null}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {value.logo_url
            ? "This logo is used on the website only."
            : shownLogo
              ? "Showing the company logo. Upload one here to use a different logo on the website."
              : "PNG, JPG or WebP, up to 2 MB."}{" "}
          A wide logo on a white or see-through background looks best in the header.
        </p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="store-address" className={FIELD_LABEL}>
          Store address
        </Label>
        <Textarea
          id="store-address"
          value={value.address}
          maxLength={STORE_PROFILE_ADDRESS_MAX}
          rows={3}
          onChange={(e) => onChange({ ...value, address: e.target.value })}
          placeholder={companyAddress || "Shop no., street, area, city, PIN code"}
          // "no-uppercase": shown on the website exactly as typed.
          className="no-uppercase text-sm border-slate-200 bg-white"
        />
        <p className="text-xs text-muted-foreground">
          Shown at the bottom of the store with a Get directions link.{" "}
          {companyAddress ? "Empty shows the address printed on your bills." : "Empty shows no address."}
        </p>
      </div>
    </div>
  );
}

/**
 * Store colour: taken from the logo unless the shop picks its own.
 * `logoUrl` is the logo the store shows (the store's own, else the company's).
 */
export function StoreColourField({
  auto,
  onAutoChange,
  accent,
  onAccentChange,
  logoUrl,
}: {
  auto: boolean;
  onAutoChange: (next: boolean) => void;
  accent: string;
  onAccentChange: (next: string) => void;
  logoUrl: string;
}) {
  // undefined = still reading; null = the logo has no colour (or there is no logo).
  const [logoColor, setLogoColor] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setLogoColor(undefined);
    void readLogoColor(logoUrl).then((color) => {
      if (live) setLogoColor(color);
    });
    return () => {
      live = false;
    };
  }, [logoUrl]);

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4" data-testid="store-colour">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="text-sm font-bold text-slate-800">Take the store colour from the logo</div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Street and Zari themes: the top bar, buttons and footer follow your logo's colour.
          </p>
        </div>
        <Switch checked={auto} onCheckedChange={onAutoChange} aria-label="Take the store colour from the logo" />
      </div>

      {auto ? (
        <div className="flex items-center gap-2 text-xs text-slate-600" data-testid="store-logo-colour">
          {logoColor === undefined ? (
            "Reading the logo…"
          ) : logoColor ? (
            <>
              <span
                className="inline-block h-5 w-5 rounded border border-slate-300"
                style={{ background: logoColor }}
                aria-hidden="true"
              />
              Logo colour {logoColor.toUpperCase()}
            </>
          ) : logoUrl ? (
            "This logo is black, white or grey, so the store keeps the theme's own colours. Switch this off to pick a colour."
          ) : (
            "No logo yet, so the store keeps the theme's own colours. Upload a logo or switch this off to pick a colour."
          )}
        </div>
      ) : (
        <div className="space-y-1.5">
          <Label htmlFor="store-accent" className={FIELD_LABEL}>
            Accent color
          </Label>
          <div className="flex items-center gap-3">
            <Input
              type="color"
              value={accent}
              onChange={(e) => onAccentChange(e.target.value)}
              className="h-9 w-16 p-1 border-slate-200"
              aria-label="Accent color picker"
            />
            <Input
              id="store-accent"
              value={accent}
              onChange={(e) => onAccentChange(e.target.value)}
              className="h-9 font-mono text-sm border-slate-200 bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
}
