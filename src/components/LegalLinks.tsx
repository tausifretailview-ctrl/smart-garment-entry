import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { LEGAL_PATHS } from "@/lib/legalDocs";

/** "Privacy Policy · Terms of Use" under a login form (the Play Store listing links the same pages). */
export function LegalLinks({ className }: { className?: string }) {
  return (
    <p className={cn("text-center text-xs text-slate-500", className)} data-testid="legal-links">
      <Link to={LEGAL_PATHS.privacy} className="underline underline-offset-2 hover:text-slate-800">
        Privacy Policy
      </Link>
      <span className="mx-2" aria-hidden="true">
        ·
      </span>
      <Link to={LEGAL_PATHS.terms} className="underline underline-offset-2 hover:text-slate-800">
        Terms of Use
      </Link>
    </p>
  );
}
