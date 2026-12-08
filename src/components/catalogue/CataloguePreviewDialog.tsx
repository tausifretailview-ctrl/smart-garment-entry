import { useEffect, useState } from "react";
import { Download, Loader2, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * Product Catalogue → Preview: the PDF exactly as it will be downloaded or sent, before sending.
 * A selection made as several PDFs shows each part on its own button.
 */
export function CataloguePreviewDialog({
  files,
  onClose,
  onDownload,
  onSend,
  busy,
}: {
  files: File[] | null;
  onClose: () => void;
  onDownload: () => void;
  onSend: () => void;
  busy: string;
}) {
  const [part, setPart] = useState(0);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => setPart(0), [files]);
  useEffect(() => {
    const f = files?.[part];
    if (!f) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(f);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [files, part]);

  return (
    <Dialog open={!!files} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex h-[92vh] max-w-5xl flex-col gap-2 p-3" data-testid="catalogue-preview">
        <DialogHeader className="flex-row items-center gap-2 space-y-0 pr-8">
          <DialogTitle className="text-base">Catalogue preview</DialogTitle>
          {files && files.length > 1 && (
            <div className="flex flex-wrap gap-1">
              {files.map((f, i) => (
                <Button key={f.name} size="sm" variant={i === part ? "default" : "outline"} className="h-7" onClick={() => setPart(i)}>
                  Part {i + 1}
                </Button>
              ))}
            </div>
          )}
          <div className="ml-auto flex gap-2">
            <Button size="sm" variant="outline" onClick={onDownload} disabled={!!busy} data-testid="catalogue-preview-download">
              {busy === "download" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
              Download PDF
            </Button>
            <Button size="sm" onClick={onSend} disabled={!!busy} className="bg-green-600 text-white hover:bg-green-700">
              {busy === "share" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Share2 className="mr-1.5 h-4 w-4" />}
              Send to customer
            </Button>
          </div>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-hidden rounded-md border bg-muted/30">
          {url ? (
            <iframe src={url} title="Catalogue preview" className="h-full w-full" data-testid="catalogue-preview-frame" />
          ) : (
            <p className="p-6 text-center text-sm text-muted-foreground">Making the preview…</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
