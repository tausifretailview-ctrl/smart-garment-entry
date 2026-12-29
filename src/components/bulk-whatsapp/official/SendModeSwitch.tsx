import { BadgeCheck, Smartphone } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SendMode } from "./useSendMode";

const MODES: { id: SendMode; label: string; hint: string; icon: typeof Smartphone }[] = [
  { id: "linked", label: "My WhatsApp (QR)", hint: "Your linked phone, no charge, sent slowly one by one", icon: Smartphone },
  { id: "official", label: "Official WhatsApp API", hint: "Approved by Meta, fast, real buttons, paid per offer", icon: BadgeCheck },
];

export function SendModeSwitch({ mode, onChange }: { mode: SendMode; onChange: (next: SendMode) => void }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Send from">
      {MODES.map((m) => {
        const active = m.id === mode;
        return (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(m.id)}
            className={cn(
              "flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left shadow-sm transition",
              active ? "border-emerald-500 bg-emerald-50 ring-2 ring-emerald-500/20" : "border-slate-200 bg-white hover:border-emerald-300",
            )}
          >
            <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", active ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-500")}>
              <m.icon className="h-5 w-5" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-slate-900">{m.label}</span>
              <span className="block text-[11px] text-slate-500">{m.hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
