import type { ReactNode } from "react";

const POINTS = [
  {
    title: "Hybrid LLM + System 1 decisions",
    body: "LLMs understand the question and write the answer. Eligibility and policy routing are decided by deterministic rules, never guessed.",
  },
  {
    title: "Answers grounded in your documents",
    body: "Every claim cites the exact PDF and page. Fabricated citations are stripped before anyone sees them.",
  },
  {
    title: "Two-layer tenant isolation",
    body: "Scoped repositories plus a database guard that rejects any query not pinned to your organization.",
  },
];

/** Shared two-column shell: product story on the left (desktop), auth card on the right. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <aside className="relative hidden overflow-hidden border-r border-border bg-surface-2 lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-60 [background-image:linear-gradient(to_right,var(--border)_1px,transparent_1px),linear-gradient(to_bottom,var(--border)_1px,transparent_1px)] [background-size:32px_32px] [mask-image:radial-gradient(ellipse_at_top_left,black,transparent_70%)]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-accent/15 blur-3xl"
        />

        <div className="relative flex items-center gap-2.5">
          <BrandMark />
          <span className="text-sm font-semibold tracking-tight">Knowledge Assistant</span>
        </div>

        <div className="relative max-w-md">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Document Q&amp;A for teams</p>
          <h2 className="mt-3 text-3xl font-semibold leading-tight tracking-tight">
            Turn your PDFs into an embeddable assistant your visitors can trust.
          </h2>
          <ul className="mt-10 space-y-6">
            {POINTS.map((p) => (
              <li key={p.title} className="flex gap-3">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
                  <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
                    <path d="M3.5 8.5l3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                <div>
                  <p className="text-sm font-semibold">{p.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-muted">{p.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-muted">Grounded answers · Page-level citations · Per-tenant tokens</p>
      </aside>

      <main className="flex flex-col items-center justify-center px-4 py-12 sm:px-8">
        <div className="mb-8 flex items-center gap-2.5 lg:hidden">
          <BrandMark />
          <span className="text-sm font-semibold tracking-tight">Knowledge Assistant</span>
        </div>
        {children}
      </main>
    </div>
  );
}

function BrandMark() {
  return (
    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-accent-foreground shadow-sm">
      <svg viewBox="0 0 20 20" className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
        <path d="M4 4.5h8.5a3 3 0 013 3V16H7a3 3 0 01-3-3V4.5z" strokeLinejoin="round" />
        <path d="M7.5 8.5h5M7.5 11.5h3" strokeLinecap="round" />
      </svg>
    </span>
  );
}
