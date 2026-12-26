"use client";

import { useEffect, useState, type ReactNode } from "react";
import { MAX_DOCUMENTS_PER_ORG } from "@/lib/limits";
import { apiError } from "./ui";

export type UsageSummary = {
  questionsAsked: number;
  questionsAnswered: number;
  questionsUnanswered: number;
  documents: number;
  activeTokens: number;
};

/** KPI cards backed by GET /api/usage. Re-fetches whenever `version` changes. */
export function UsageStrip({ version }: { version: number }) {
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/usage", { cache: "no-store" });
        if (cancelled) return;
        if (!res.ok) return setError(await apiError(res));
        setUsage((await res.json()) as UsageSummary);
        setError(null);
      } catch {
        if (!cancelled) setError("Couldn't load usage.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [version]);

  const u = usage;
  const docPct = u ? Math.min(100, Math.round((u.documents / MAX_DOCUMENTS_PER_ORG) * 100)) : 0;
  const answerRate = u && u.questionsAsked > 0 ? Math.round((u.questionsAnswered / u.questionsAsked) * 100) : null;

  return (
    <div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label="Documents"
          icon={<path d="M4.5 2.5h5l3 3v8a1 1 0 01-1 1h-7a1 1 0 01-1-1v-10a1 1 0 011-1zM9.5 2.5v3h3" />}
          value={u ? <>{u.documents}<span className="text-base font-medium text-muted"> / {MAX_DOCUMENTS_PER_ORG}</span></> : null}
          footer={
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2" aria-hidden>
              <div
                className={`h-full rounded-full transition-all ${docPct >= 100 ? "bg-danger" : docPct >= 80 ? "bg-warning" : "bg-accent"}`}
                style={{ width: `${docPct}%` }}
              />
            </div>
          }
        />
        <Kpi
          label="Questions asked"
          icon={<path d="M8 14.5c3.6 0 6.5-2.6 6.5-5.75S11.6 3 8 3 1.5 5.6 1.5 8.75c0 1.4.6 2.7 1.6 3.7L2.5 15l3-1.1c.8.4 1.6.6 2.5.6z" />}
          value={u?.questionsAsked}
          footer={u && <span>{u.activeTokens} active {u.activeTokens === 1 ? "token" : "tokens"}</span>}
        />
        <Kpi
          label="Answered"
          tone="success"
          icon={<path d="M3.5 8.5l3 3 6-7" />}
          value={u?.questionsAnswered}
          footer={u && <span>{answerRate === null ? "No questions yet" : `${answerRate}% answer rate`}</span>}
        />
        <Kpi
          label="Unable to answer"
          tone="warning"
          icon={<path d="M8 4.5v4.25M8 11.25v.25M8 1.5a6.5 6.5 0 110 13 6.5 6.5 0 010-13z" />}
          value={u?.questionsUnanswered}
          footer={u && <span>Not in the knowledge base</span>}
        />
      </div>
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
    </div>
  );
}

function Kpi({
  label,
  icon,
  value,
  footer,
  tone = "accent",
}: {
  label: string;
  icon: ReactNode;
  value: ReactNode | undefined;
  footer?: ReactNode;
  tone?: "accent" | "success" | "warning";
}) {
  const iconTone = { accent: "bg-accent/10 text-accent", success: "bg-success/10 text-success", warning: "bg-warning/10 text-warning" }[tone];
  const loading = value === null || value === undefined;
  return (
    <div className="rounded-xl border border-border bg-surface p-4 shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium tracking-wide text-muted uppercase">{label}</p>
        <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${iconTone}`}>
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            {icon}
          </svg>
        </span>
      </div>
      {loading ? (
        <div className="mt-2 h-8 w-16 animate-pulse rounded-md bg-surface-2" />
      ) : (
        <p className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums sm:text-[1.7rem]">{value}</p>
      )}
      <div className="mt-2 min-h-4 text-xs text-muted">{loading ? <div className="h-3 w-24 animate-pulse rounded bg-surface-2" /> : footer}</div>
    </div>
  );
}
