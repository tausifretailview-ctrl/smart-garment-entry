import type { ReactNode } from "react";
import { History } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface AccountsHistoryWindowProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** Usually an AccountsHistoryPanel with `fill` (Sale Order Dashboard grid). */
  children: ReactNode;
}

/**
 * Large floating window for a receipt / payment history list (Payments → Customer Receipts,
 * Supplier Payments). The list inside fills the window and scrolls under a sticky header.
 */
export function AccountsHistoryWindow({ open, onOpenChange, title, description, children }: AccountsHistoryWindowProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="accounts-history-window flex h-[88vh] w-[98vw] max-w-[1900px] flex-col gap-0 overflow-hidden p-0 sm:rounded-xl"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <DialogHeader className="shrink-0 border-b border-slate-200 bg-white px-4 py-3 pr-12 text-left">
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-800">
            <History className="h-5 w-5 text-teal-700" />
            {title}
          </DialogTitle>
          {description ? <DialogDescription className="text-sm">{description}</DialogDescription> : null}
        </DialogHeader>
        <div className="min-h-0 flex-1">{open ? children : null}</div>
      </DialogContent>
    </Dialog>
  );
}
