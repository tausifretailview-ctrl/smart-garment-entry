import { useState } from "react";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CheckCircle2, CircleDashed, Clock3, Route } from "lucide-react";
import type { LotJourneyStep } from "@/utils/manufacturing";
import { MFG_CARD, MFG_CARD_TITLE, mtr, pcs, type MfgPhoto } from "./mfgData";
import { MfgPhotoViewer, MfgThumb, type MfgExtraPhoto } from "./MfgPhotos";

const STATE_STYLE = {
  done: "border-emerald-300 bg-emerald-50",
  active: "border-amber-300 bg-amber-50",
  todo: "border-slate-200 bg-white opacity-70",
} as const;

const STATE_LABEL = { done: "Done", active: "In progress", todo: "Not started" } as const;

/**
 * The whole lot on one strip: fabric → cutting → each stage → ready in stock → packed,
 * with the photos of each step. Click a photo to see it large.
 */
export function LotJourney({
  steps,
  stageName,
  photosFor,
  extrasFor,
  dispatched,
  cartons,
}: {
  steps: LotJourneyStep[];
  stageName: (stageId: string) => string;
  photosFor: (step: LotJourneyStep) => MfgPhoto[];
  extrasFor: (step: LotJourneyStep) => MfgExtraPhoto[];
  dispatched: number;
  cartons: number;
}) {
  const [view, setView] = useState<{ url: string; caption: string } | null>(null);

  const title = (s: LotJourneyStep) =>
    s.kind === "fabric" ? "Fabric issued"
      : s.kind === "cutting" ? "Cutting"
        : s.kind === "stage" ? stageName(s.stage_id || "")
          : s.kind === "finished" ? "Ready in stock"
            : "Packed in warehouse";

  const line = (s: LotJourneyStep) => {
    if (s.kind === "fabric") return s.value > 0 ? mtr(s.value) : "No fabric yet";
    if (s.kind === "cutting") return s.state === "done" ? `${pcs(s.value)} pcs cut` : "Not saved yet";
    if (s.kind === "stage") return s.of ? `${pcs(s.value)} of ${pcs(s.of)} pcs back` : "Waiting";
    if (s.kind === "finished") return `${pcs(s.value)} pcs in stock`;
    return s.of ? `${pcs(s.value)} of ${pcs(s.of)} pcs · ${pcs(cartons)} cartons` : "Nothing ready yet";
  };

  return (
    <Card className={MFG_CARD}>
      <CardHeader className="space-y-1 border-b border-slate-100 px-4 py-3">
        <CardTitle className={MFG_CARD_TITLE}><Route className="h-5 w-5" /> Lot journey</CardTitle>
        <CardDescription className="text-xs">Every step of this lot with its photos, from fabric to the packed carton.</CardDescription>
      </CardHeader>
      <CardContent className="p-3">
        <div className="flex gap-2 overflow-x-auto pb-1">
          {steps.map((s, i) => {
            const photos = photosFor(s);
            const extras = extrasFor(s);
            const thumbs = [
              ...extras.map((x) => ({ key: x.key, url: x.url, caption: x.caption })),
              ...photos.map((p) => ({ key: p.id, url: p.image_url, caption: p.caption || title(s) })),
            ];
            const Icon = s.state === "done" ? CheckCircle2 : s.state === "active" ? Clock3 : CircleDashed;
            return (
              <div key={s.key} className="flex items-stretch gap-2 shrink-0">
                <div className={cn("w-[170px] rounded-lg border p-2.5 flex flex-col gap-2", STATE_STYLE[s.state])}>
                  <div className="flex items-start gap-1.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-800 text-[11px] font-bold text-white">
                      {i + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold leading-tight truncate" title={title(s)}>{title(s)}</div>
                      <div className="text-xs tabular-nums text-slate-700">{line(s)}</div>
                    </div>
                  </div>
                  <div className="flex gap-1.5 min-h-[40px]">
                    {thumbs.length === 0 ? (
                      <MfgThumb url={null} size="sm" />
                    ) : (
                      thumbs.slice(0, 3).map((t) => (
                        <MfgThumb key={t.key} url={t.url} caption={t.caption} size="sm" onClick={() => setView({ url: t.url, caption: t.caption })} />
                      ))
                    )}
                    {thumbs.length > 3 && (
                      <span className="self-center text-xs text-muted-foreground">+{thumbs.length - 3}</span>
                    )}
                  </div>
                  <div className={cn("flex items-center gap-1 text-[11px] font-medium",
                    s.state === "done" ? "text-emerald-700" : s.state === "active" ? "text-amber-700" : "text-slate-500")}>
                    <Icon className="h-3.5 w-3.5" />
                    {s.kind === "packing" && dispatched > 0 ? `${pcs(dispatched)} pcs dispatched` : STATE_LABEL[s.state]}
                  </div>
                </div>
                {i < steps.length - 1 && <div className="self-center text-slate-300 text-lg">→</div>}
              </div>
            );
          })}
        </div>
      </CardContent>
      <MfgPhotoViewer photo={view} onClose={() => setView(null)} />
    </Card>
  );
}
