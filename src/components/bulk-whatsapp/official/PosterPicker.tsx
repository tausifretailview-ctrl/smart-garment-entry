import { useRef } from "react";
import { FileText, ImagePlus, Video, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { officialMediaProblem, type HeaderType } from "../../../../supabase/functions/_shared/officialWhatsApp";
import { usePosterUrl, type Poster } from "./usePosterUrl";

const ACCEPT: Partial<Record<HeaderType, string>> = { IMAGE: "image/jpeg,image/png", VIDEO: "video/mp4", DOCUMENT: "application/pdf" };
const HINT: Partial<Record<HeaderType, string>> = { IMAGE: "JPG or PNG, up to 5 MB", VIDEO: "MP4, up to 16 MB", DOCUMENT: "PDF, up to 16 MB" };

export function PosterPicker({
  headerType,
  value,
  onChange,
  emptyLabel = "Attach poster",
}: {
  headerType: HeaderType;
  value: Poster;
  onChange: (next: Poster) => void;
  emptyLabel?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const url = usePosterUrl(value);
  return (
    <div>
      <input
        ref={input}
        type="file"
        accept={ACCEPT[headerType]}
        aria-label={emptyLabel}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          const problem = officialMediaProblem(headerType, file.type, file.size);
          if (problem) toast.error(problem);
          else onChange(file);
        }}
      />
      {value ? (
        <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-2">
          {value.type.startsWith("image/") && url ? (
            <img src={url} alt="Poster" className="h-14 w-14 rounded-md object-cover" />
          ) : (
            <span className="flex h-14 w-14 items-center justify-center rounded-md bg-white text-slate-500">
              {headerType === "VIDEO" ? <Video className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
            </span>
          )}
          <div className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800">{value.name}</div>
          <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => input.current?.click()}>
            Change
          </Button>
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="Remove" onClick={() => onChange(null)}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="flex w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-slate-200 py-3 text-sm font-medium text-slate-500 transition hover:border-emerald-300 hover:bg-emerald-50/50 hover:text-emerald-700"
        >
          <ImagePlus className="h-4 w-4" /> {emptyLabel} <span className="text-[11px] font-normal text-slate-400">({HINT[headerType]})</span>
        </button>
      )}
    </div>
  );
}
