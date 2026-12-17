import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { scannedNewSizeBarcodeProblem } from "@/utils/sizeGridBrandBarcode";

export type NewSizeBarcodeRow = {
  key: string;
  productName: string;
  size: string;
  color: string;
  qty: number;
};

type Props = {
  open: boolean;
  rows: NewSizeBarcodeRow[];
  /**
   * Checks the scanned codes against the shop's products. Returns a message per row key for
   * codes that are already used, or an empty object when all are free.
   */
  checkCodes: (codes: Record<string, string>) => Promise<Record<string, string>>;
  onDone: (codes: Record<string, string>) => void;
  /** Add only the sizes the product already has; the new branded sizes are left out. */
  onSkip: () => void;
};

/**
 * Settings > Purchase > "Size grid: keep brand barcode, scan new sizes": a branded product's
 * new size / colour from the size grid needs its universal barcode scanned before it goes on
 * the bill. Scanner Enter moves to the next box; Enter on the last box adds.
 */
export function NewSizeBarcodeScanDialog({ open, rows, checkCodes, onDone, onSkip }: Props) {
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [checking, setChecking] = useState(false);
  const inputs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    setCodes({});
    setProblems({});
    setChecking(false);
    setTimeout(() => inputs.current[0]?.focus(), 50);
  }, [open, rows]);

  const localProblems = (all: Record<string, string>) => {
    const out: Record<string, string> = {};
    rows.forEach((row) => {
      const others = rows.filter((r) => r.key !== row.key).map((r) => all[r.key] || "").filter(Boolean);
      const why = scannedNewSizeBarcodeProblem(all[row.key] || "", others);
      if (why) out[row.key] = why;
    });
    return out;
  };

  const submit = async () => {
    if (checking) return;
    const trimmed = Object.fromEntries(rows.map((r) => [r.key, (codes[r.key] || "").trim()]));
    const local = localProblems(trimmed);
    if (Object.keys(local).length > 0) {
      setProblems(local);
      const first = rows.findIndex((r) => local[r.key]);
      inputs.current[first]?.focus();
      return;
    }
    setChecking(true);
    try {
      const used = await checkCodes(trimmed);
      if (Object.keys(used).length > 0) {
        setProblems(used);
        const first = rows.findIndex((r) => used[r.key]);
        inputs.current[first]?.focus();
        inputs.current[first]?.select();
        return;
      }
      onDone(trimmed);
    } finally {
      setChecking(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !checking) onSkip(); }}>
      <DialogContent className="max-w-xl" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Scan barcode for new sizes</DialogTitle>
          <DialogDescription>
            This is a branded product. Scan the barcode printed on the box for each new size.
          </DialogDescription>
        </DialogHeader>
        <div className="border rounded-md overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted">
              <tr>
                <th className="text-left px-2 py-1.5">Product</th>
                <th className="text-left px-2 py-1.5">Colour</th>
                <th className="text-left px-2 py-1.5">Size</th>
                <th className="text-right px-2 py-1.5">Qty</th>
                <th className="text-left px-2 py-1.5 w-[180px]">Barcode</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={row.key} className="border-t align-top">
                  <td className="px-2 py-1.5">{row.productName}</td>
                  <td className="px-2 py-1.5">{row.color || "—"}</td>
                  <td className="px-2 py-1.5 font-medium">{row.size}</td>
                  <td className="px-2 py-1.5 text-right">{row.qty}</td>
                  <td className="px-2 py-1.5">
                    <Input
                      ref={(el) => { inputs.current[index] = el; }}
                      value={codes[row.key] || ""}
                      placeholder="Scan barcode"
                      className="h-8 font-mono"
                      aria-label={`Barcode for size ${row.size}`}
                      onChange={(e) => {
                        const value = e.target.value;
                        setCodes((prev) => ({ ...prev, [row.key]: value }));
                        setProblems((prev) => {
                          if (!prev[row.key]) return prev;
                          const next = { ...prev };
                          delete next[row.key];
                          return next;
                        });
                      }}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter") return;
                        e.preventDefault();
                        e.stopPropagation();
                        if (index < rows.length - 1) inputs.current[index + 1]?.focus();
                        else void submit();
                      }}
                    />
                    {problems[row.key] ? (
                      <div className="text-xs text-destructive mt-1">{problems[row.key]}</div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onSkip} disabled={checking}>
            Skip new sizes
          </Button>
          <Button onClick={() => void submit()} disabled={checking}>
            {checking ? "Checking…" : "Add to bill"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
