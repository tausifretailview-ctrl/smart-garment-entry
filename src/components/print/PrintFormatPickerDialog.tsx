import { useEffect } from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { PrintFormatChoice } from "@/utils/invoicePrintFormatChoice";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  choices: PrintFormatChoice[];
  billNo?: string | null;
  onChoose: (template: string) => void;
};

/** Sales Invoices print button with "Choose format when printing" on: Landscape or Portrait. */
export function PrintFormatPickerDialog({ open, onOpenChange, choices, billNo, onChoose }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="print-format-picker">
        <DialogHeader>
          <DialogTitle>Choose print format</DialogTitle>
          <DialogDescription>
            {billNo ? `Bill ${billNo}: ` : ""}which layout should this invoice print in?
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {choices.map((c, i) => {
            const landscape = /landscape/i.test(c.orientation);
            return (
              <Button
                key={c.template}
                type="button"
                variant={c.isDefault ? "default" : "outline"}
                className="h-auto flex-col gap-2 py-4 whitespace-normal"
                autoFocus={c.isDefault}
                onClick={() => onChoose(c.template)}
                data-testid={`print-format-choice-${c.template}`}
              >
                <span
                  aria-hidden="true"
                  className={`block rounded-sm border-2 border-current ${landscape ? "h-9 w-12" : "h-12 w-9"}`}
                />
                <span className="text-sm font-semibold">
                  {i + 1}. {c.orientation}
                </span>
                <span className="text-xs font-normal opacity-80">{c.name}</span>
              </Button>
            );
          })}
        </div>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Printer className="h-3.5 w-3.5" />
          Press 1 or 2, or click a format. Change the two formats in Settings → Sale → Print format.
        </p>
        {/* Keyboard: 1 / 2 picks a format */}
        <KeyPicker enabled={open} choices={choices} onChoose={onChoose} />
      </DialogContent>
    </Dialog>
  );
}

function KeyPicker({
  enabled,
  choices,
  onChoose,
}: {
  enabled: boolean;
  choices: PrintFormatChoice[];
  onChoose: (template: string) => void;
}) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= choices.length) {
        e.preventDefault();
        onChoose(choices[n - 1].template);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, choices, onChoose]);
  return null;
}
