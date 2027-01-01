import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  BarcodeLetterSeriesSqlMissing,
  cleanBarcodeLetter,
  fetchBarcodeLetterSeries,
  isValidBarcodeLetter,
  parseLetterStart,
  saveBarcodeLetterSeries,
} from "@/lib/data/barcodeLetterSeries";

export const BARCODE_LETTER_QUERY_HEAD = "barcode-letter-series";

const fmt = (n: number) => n.toLocaleString("en-IN");

/**
 * Settings → Barcode → "Barcode starts with a letter" (SQL 244). New barcodes become the letter +
 * the next number after every number already used with it (e.g. J25744 after the old software's
 * J25743), or from a higher start number. Saved at once, apart from the page's Save button.
 */
export function BarcodeLetterSeriesField({ organizationId }: { organizationId: string }) {
  const queryClient = useQueryClient();
  const [letter, setLetter] = useState("");
  const [startText, setStartText] = useState("");
  const [typedLetter, setTypedLetter] = useState("");

  const saved = useQuery({
    queryKey: [BARCODE_LETTER_QUERY_HEAD, organizationId, ""],
    enabled: !!organizationId,
    staleTime: 30_000,
    retry: false,
    queryFn: () => fetchBarcodeLetterSeries(supabase as never, organizationId, null),
  });
  const savedPrefix = saved.data?.saved_prefix ?? "";

  useEffect(() => {
    setLetter(savedPrefix);
    setTypedLetter(savedPrefix);
  }, [savedPrefix]);

  // Preview for the letter typed, half a second after typing stops.
  useEffect(() => {
    const t = window.setTimeout(() => setTypedLetter(cleanBarcodeLetter(letter)), 500);
    return () => window.clearTimeout(t);
  }, [letter]);

  const letterOk = isValidBarcodeLetter(letter);
  const previewLetter = letterOk ? typedLetter : "";
  const preview = useQuery({
    queryKey: [BARCODE_LETTER_QUERY_HEAD, organizationId, previewLetter],
    enabled: !!organizationId && !!previewLetter && previewLetter !== savedPrefix,
    staleTime: 30_000,
    retry: false,
    queryFn: () => fetchBarcodeLetterSeries(supabase as never, organizationId, previewLetter),
  });

  const mutation = useMutation({
    mutationFn: ({ prefix, start }: { prefix: string; start: number | null }) =>
      saveBarcodeLetterSeries(supabase as never, organizationId, prefix, start),
    onSuccess: (next) => {
      if (!next?.saved_prefix) toast.success("Barcode letter removed. New items get the shop's number series again.");
      else toast.success(`Saved. The next new item gets barcode ${next.next_barcode}.`);
      setStartText("");
      void queryClient.invalidateQueries({ queryKey: [BARCODE_LETTER_QUERY_HEAD] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (saved.error instanceof BarcodeLetterSeriesSqlMissing) {
    return (
      <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800" data-testid="barcode-letter-sql">
        Barcodes that start with a letter (like J25744) need SQL 244 in Supabase. Run it once, then reload this page.
      </p>
    );
  }
  const info = saved.data;
  if (!info) return null;

  const clean = cleanBarcodeLetter(letter);
  const shown = previewLetter && previewLetter !== savedPrefix ? preview.data : previewLetter ? info : null;
  const start = parseLetterStart(startText);
  const startBad = startText.trim() !== "" && start == null;
  const startTooLow = start != null && shown != null && start <= shown.highest_number;
  const changed = clean !== savedPrefix || start != null;
  const busy = mutation.isPending;
  const disabled = !info.can_change || info.in_common_group || busy;

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2" data-testid="barcode-letter-series">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <label htmlFor="barcode_letter" className="text-xs font-semibold text-slate-700">
            Barcode starts with letter
          </label>
          <Input
            id="barcode_letter"
            value={letter}
            maxLength={4}
            placeholder="e.g. J"
            className="h-9 w-24 uppercase"
            disabled={disabled}
            onChange={(e) => setLetter(e.target.value.toUpperCase())}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="barcode_letter_start" className="text-xs font-semibold text-slate-700">
            Start number (optional)
          </label>
          <Input
            id="barcode_letter_start"
            value={startText}
            inputMode="numeric"
            placeholder={shown?.next_number ? String(shown.next_number) : "after highest used"}
            className="h-9 w-40"
            disabled={disabled || !clean}
            onChange={(e) => setStartText(e.target.value)}
          />
        </div>
        <Button
          type="button"
          size="sm"
          className="h-9"
          disabled={disabled || !letterOk || !changed || startBad || startTooLow || (!clean && !savedPrefix)}
          onClick={() => mutation.mutate({ prefix: clean, start: clean ? start : null })}
        >
          {clean || !savedPrefix ? "Save letter" : "Remove letter"}
        </Button>
      </div>
      {!letterOk ? (
        <p className="text-xs text-red-600">Use 1 to 4 letters or digits, starting with a letter (e.g. J).</p>
      ) : null}
      {startBad ? <p className="text-xs text-red-600">Start number must be a whole number.</p> : null}
      {startTooLow && shown ? (
        <p className="text-xs text-red-600">
          {shown.highest_used} is already used. Start at {shown.prefix}
          {shown.highest_number + 1} or higher.
        </p>
      ) : null}
      {shown && shown.prefix ? (
        <p className="text-xs text-slate-600" data-testid="barcode-letter-preview">
          {shown.highest_used
            ? `Highest used: ${shown.highest_used} (${fmt(shown.used_count)} items with ${shown.prefix} barcodes). `
            : `No ${shown.prefix} barcodes yet. `}
          Next new item gets{" "}
          <b>{start != null && !startTooLow ? `${shown.prefix}${start}` : shown.next_barcode}</b>
          {clean !== savedPrefix ? " after you save." : "."}
        </p>
      ) : (
        <p className="text-xs text-slate-500">
          Empty = numbers only (the shop's own series). With a letter, new barcodes continue after the highest number already
          used with it, so old numbers are never given again.
        </p>
      )}
      {info.in_common_group ? (
        <p className="text-xs text-amber-700">This shop uses Common barcode series of its shop group, so the letter cannot be set here.</p>
      ) : !info.can_change ? (
        <p className="text-xs text-slate-500">Only a shop admin can change this.</p>
      ) : null}
    </div>
  );
}
