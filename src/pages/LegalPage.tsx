import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowLeft, FileText, ShieldCheck, Trash2 } from "lucide-react";
import { hideAppBootSplash } from "@/lib/appBootSplash";
import { LEGAL_APP_NAME, LEGAL_DOCS, LEGAL_PATHS, LEGAL_UPDATED_ON, type LegalDocId } from "@/lib/legalDocs";
import { EZZY_SUPPORT } from "@/components/support/supportContacts";

const ICONS = { privacy: ShieldCheck, terms: FileText, delete: Trash2 } as const;

/**
 * Privacy policy / terms / delete-account page. Public (no login), readable on a phone and
 * in the Play Store listing's browser. The text lives in src/lib/legalDocs.ts.
 */
export default function LegalPage() {
  const { pathname } = useLocation();
  // The address picks the page (/privacy-policy, /terms, /delete-account).
  const doc = (Object.keys(LEGAL_PATHS) as LegalDocId[]).find((id) => LEGAL_PATHS[id] === pathname.replace(/\/+$/, "")) ?? "privacy";
  const d = LEGAL_DOCS[doc];
  const Icon = ICONS[doc];

  useEffect(() => {
    hideAppBootSplash();
    const before = document.title;
    document.title = `${d.title} – ${LEGAL_APP_NAME}`;
    window.scrollTo(0, 0);
    return () => {
      document.title = before;
    };
  }, [d.title]);

  const canGoBack = typeof window !== "undefined" && window.history.length > 1;

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-800" data-testid={`legal-page-${doc}`}>
      <header className="bg-[#1857A6] text-white">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 pb-6 pt-[calc(env(safe-area-inset-top)+1rem)]">
          {canGoBack && (
            <button
              type="button"
              onClick={() => window.history.back()}
              aria-label="Back"
              className="-ml-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-white/15 active:bg-white/25"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15">
            <Icon className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-white/75">{LEGAL_APP_NAME}</p>
            <h1 className="text-xl font-bold leading-tight sm:text-2xl">{d.title}</h1>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-6">
        <p className="text-xs text-slate-500">Last updated: {LEGAL_UPDATED_ON}</p>
        <p className="mt-3 text-[15px] leading-relaxed">{d.intro}</p>

        {d.sections.map((s) => (
          <section key={s.heading} className="mt-6">
            <h2 className="text-base font-semibold text-slate-900">{s.heading}</h2>
            {s.paragraphs?.map((p) => (
              <p key={p} className="mt-2 text-[15px] leading-relaxed">
                {p}
              </p>
            ))}
            {s.bullets && (
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[15px] leading-relaxed">
                {s.bullets.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            )}
          </section>
        ))}

        <nav className="mt-10 flex flex-wrap gap-x-5 gap-y-2 border-t border-slate-200 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-4 text-sm" aria-label="Legal pages">
          {(Object.keys(LEGAL_DOCS) as LegalDocId[])
            .filter((id) => id !== doc)
            .map((id) => (
              <Link key={id} to={LEGAL_PATHS[id]} className="font-medium text-[#1857A6] underline-offset-2 hover:underline">
                {LEGAL_DOCS[id].title}
              </Link>
            ))}
          <a
            href={EZZY_SUPPORT.website}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[#1857A6] underline-offset-2 hover:underline"
          >
            {EZZY_SUPPORT.websiteDisplay}
          </a>
        </nav>
      </main>
    </div>
  );
}
