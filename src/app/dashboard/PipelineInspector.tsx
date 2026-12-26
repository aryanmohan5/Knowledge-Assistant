"use client";

import type { ReactNode } from "react";
import { Badge, Card, type Tone } from "./ui";

type StageName = "token" | "retrieval" | "decomposer" | "system1" | "synthesizer" | "grounding";
type StageTrace = { stage: StageName; status: "ok" | "skipped" | "fallback"; ms: number; detail?: string };

/** Mirrors src/lib/ask/system1 result types (kept local so this client file imports no server code). */
type EligibilityResult =
  | { model: "checkEligibility"; status: "decided"; eligible: boolean; inputs: { gpa: number; year: number }; reasons: string[]; rule: string }
  | { model: "checkEligibility"; status: "insufficient_input"; eligible: null; missing: string[]; invalid: string[]; rule: string };
type PolicyResult =
  | { model: "routePolicy"; status: "routed"; category: string; track: string; trackName: string; office: string; matchedBy: "id" | "synonym" }
  | { model: "routePolicy"; status: "unrouted" | "insufficient_input"; category: string | null; track: "unrouted"; availableTracks: string[] };
type System1Result = EligibilityResult | PolicyResult;

/** Shape of the POST /api/ask response (see AskResult in src/lib/ask/pipeline.ts). */
export type AskResponse = {
  answer: string;
  grounded: boolean;
  notFound: boolean;
  citations: Array<{ documentName: string; pageNumber: number; knowledgeBaseId: string }>;
  invalidCitations: string[];
  decomposition: {
    source: "llm" | "llm_retry" | "fallback";
    error?: string;
    decomposition: { intent: string; parameters: Record<string, unknown>; confidence: number };
  };
  system1: System1Result[];
  sources: Array<{ documentName: string; pageNumber: number; score: number; excerpt: string; knowledgeBaseId: string }>;
  trace: StageTrace[];
};

const STATUS_TONE: Record<StageTrace["status"], Tone> = { ok: "success", skipped: "neutral", fallback: "warning" };
const KIND_TONE = { LLM: "violet", Deterministic: "accent", Vector: "neutral", Auth: "neutral" } as const;

/** Visual trace of the hybrid pipeline: each stage as a connected card with latency, status and its output. */
export function PipelineInspector({ result }: { result: AskResponse }) {
  const stage = (name: StageName) => result.trace.find((t) => t.stage === name);
  const total = result.trace.reduce((sum, t) => sum + t.ms, 0);
  // Retrieval and the Decomposer run concurrently, so wall time counts the slower of the two.
  const parallel = Math.max(stage("retrieval")?.ms ?? 0, stage("decomposer")?.ms ?? 0);
  const wall = total - (stage("retrieval")?.ms ?? 0) - (stage("decomposer")?.ms ?? 0) + parallel;

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight">Hybrid pipeline inspector</h2>
          <p className="mt-1 text-sm text-muted">LLMs interpret and phrase; deterministic code decides; every citation is verified.</p>
        </div>
        <Badge tone="accent" className="tabular-nums">
          ≈ {wall} ms end-to-end
        </Badge>
      </div>

      <ol className="mt-6">
        <Step n={1} title="Token" kind="Auth" trace={stage("token")}>
          Assistant token resolved to this organization; every later stage is scoped to it.
        </Step>

        <li className="relative pb-5 pl-10">
          <Rail />
          <p className="mb-2 flex items-center gap-2 text-xs font-medium tracking-wide text-muted uppercase">
            <span className="h-px flex-1 bg-border" /> run in parallel <span className="h-px flex-1 bg-border" />
          </p>
          <div className="grid gap-3 lg:grid-cols-2">
            <StepCard n={2} title="Vector retrieval" kind="Vector" trace={stage("retrieval")}>
              <Sources sources={result.sources} />
            </StepCard>
            <StepCard n={3} title="Decomposer LLM" kind="LLM" trace={stage("decomposer")}>
              <div className="mb-2 flex flex-wrap gap-1.5">
                <Badge tone={result.decomposition.source === "fallback" ? "warning" : "neutral"}>source: {result.decomposition.source}</Badge>
                <Badge tone="violet">intent: {result.decomposition.decomposition.intent}</Badge>
                <Badge className="tabular-nums">confidence {Number(result.decomposition.decomposition.confidence).toFixed(2)}</Badge>
              </div>
              <pre className="max-h-56 overflow-auto rounded-lg border border-border bg-background p-3 font-mono text-xs leading-relaxed">
                {JSON.stringify(result.decomposition.decomposition, null, 2)}
              </pre>
            </StepCard>
          </div>
        </li>

        <Step n={4} title="System 1 rules" kind="Deterministic" trace={stage("system1")}>
          {result.system1.length === 0 ? (
            <p className="text-muted">No rules apply to the &ldquo;{result.decomposition.decomposition.intent}&rdquo; intent; the answer comes from retrieval alone.</p>
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {result.system1.map((r, i) => (
                <DecisionCard key={i} result={r} />
              ))}
            </div>
          )}
        </Step>

        <Step n={5} title="Synthesizer LLM" kind="LLM" trace={stage("synthesizer")}>
          {stage("synthesizer")?.status === "skipped"
            ? "Skipped: no relevant context and no decision, so the deterministic not-found reply was used (nothing to hallucinate)."
            : "Wrote the answer from the System 1 output and the retrieved passages only, citing each claim."}
        </Step>

        <Step n={6} title="Grounding check" kind="Deterministic" trace={stage("grounding")} last>
          <div className="flex flex-wrap gap-1.5">
            <Badge tone={result.grounded ? "success" : "danger"}>{result.grounded ? "grounded" : "not fully grounded"}</Badge>
            <Badge>{result.citations.length} verified citation{result.citations.length === 1 ? "" : "s"}</Badge>
            {result.invalidCitations.length > 0 && <Badge tone="danger">{result.invalidCitations.length} removed</Badge>}
          </div>
          {result.invalidCitations.length > 0 && (
            <ul className="mt-2 space-y-1 font-mono text-xs text-danger">
              {result.invalidCitations.map((c) => (
                <li key={c} className="line-through">
                  {c}
                </li>
              ))}
            </ul>
          )}
        </Step>
      </ol>
    </Card>
  );
}

function Rail({ last = false }: { last?: boolean }) {
  return !last ? <span aria-hidden className="absolute top-0 bottom-0 left-[13px] w-px bg-border" /> : null;
}

function Step({
  n,
  title,
  kind,
  trace,
  last = false,
  children,
}: {
  n: number;
  title: string;
  kind: keyof typeof KIND_TONE;
  trace?: StageTrace;
  last?: boolean;
  children: ReactNode;
}) {
  return (
    <li className={`relative pl-10 ${last ? "" : "pb-5"}`}>
      <Rail last={last} />
      <StepCard n={n} title={title} kind={kind} trace={trace} withDot>
        {children}
      </StepCard>
    </li>
  );
}

function StepCard({
  n,
  title,
  kind,
  trace,
  withDot = false,
  children,
}: {
  n: number;
  title: string;
  kind: keyof typeof KIND_TONE;
  trace?: StageTrace;
  withDot?: boolean;
  children: ReactNode;
}) {
  const skipped = trace?.status === "skipped";
  return (
    <div className={`relative rounded-xl border bg-surface p-4 ${skipped ? "border-dashed border-border-strong" : "border-border"}`}>
      {withDot && (
        <span
          aria-hidden
          className={`absolute top-4 -left-10 flex h-7 w-7 items-center justify-center rounded-full border text-xs font-semibold tabular-nums ${
            skipped ? "border-border-strong bg-surface-2 text-muted" : "border-accent/40 bg-accent text-accent-foreground"
          }`}
        >
          {n}
        </span>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!withDot && (
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[11px] font-semibold text-accent-foreground tabular-nums">{n}</span>
        )}
        <h3 className="text-sm font-semibold">{title}</h3>
        <Badge tone={KIND_TONE[kind]}>{kind}</Badge>
        <span className="ml-auto flex items-center gap-1.5">
          {trace ? (
            <>
              <Badge tone={STATUS_TONE[trace.status]}>{trace.status}</Badge>
              <span className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-xs text-muted tabular-nums">{trace.ms} ms</span>
            </>
          ) : (
            <Badge>not run</Badge>
          )}
        </span>
      </div>
      {trace?.detail && <p className="mt-1.5 text-xs text-muted">{trace.detail}</p>}
      <div className="mt-3 text-sm">{children}</div>
    </div>
  );
}

function Sources({ sources }: { sources: AskResponse["sources"] }) {
  if (sources.length === 0) return <p className="text-muted">No chunks above the relevance threshold.</p>;
  return (
    <ul className="max-h-72 space-y-2 overflow-auto pr-1">
      {sources.map((s, i) => {
        const pct = Math.max(0, Math.min(100, Math.round(s.score * 100)));
        return (
          <li key={i} className="rounded-lg border border-border bg-background p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-xs font-medium" title={s.documentName}>
                {s.documentName} · p.{s.pageNumber}
              </span>
              <span className="font-mono text-xs text-muted tabular-nums">{s.score.toFixed(3)}</span>
            </div>
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-2" aria-hidden>
              <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-muted">{s.excerpt}…</p>
          </li>
        );
      })}
    </ul>
  );
}

function DecisionCard({ result }: { result: System1Result }) {
  if (result.model === "checkEligibility") {
    const tone: Tone = result.status === "decided" ? (result.eligible ? "success" : "danger") : "warning";
    const label = result.status === "decided" ? (result.eligible ? "Eligible" : "Not eligible") : "Needs more input";
    return (
      <div className={`rounded-lg border p-3 ${tone === "success" ? "border-success/30 bg-success/6" : tone === "danger" ? "border-danger/30 bg-danger/6" : "border-warning/30 bg-warning/6"}`}>
        <div className="flex items-center justify-between gap-2">
          <code className="font-mono text-xs font-semibold">checkEligibility</code>
          <Badge tone={tone}>{label}</Badge>
        </div>
        {result.status === "decided" && (
          <>
            <div className="mt-2 flex gap-1.5">
              <Badge className="tabular-nums">GPA {result.inputs.gpa}</Badge>
              <Badge className="tabular-nums">Year {result.inputs.year}</Badge>
            </div>
            {result.reasons.length > 0 && (
              <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs">
                {result.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            )}
          </>
        )}
        {result.status === "insufficient_input" && (
          <ul className="mt-2 space-y-0.5 text-xs">
            {result.missing.length > 0 && <li>Missing: {result.missing.join(", ")}</li>}
            {result.invalid.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-muted">Rule: {result.rule}</p>
      </div>
    );
  }
  if (result.status === "routed") {
    return (
      <div className="rounded-lg border border-accent/30 bg-accent/6 p-3">
        <div className="flex items-center justify-between gap-2">
          <code className="font-mono text-xs font-semibold">routePolicy</code>
          <Badge tone="accent">Routed</Badge>
        </div>
        <p className="mt-2 text-sm font-medium">{result.trackName}</p>
        <p className="mt-0.5 text-xs text-muted">
          Office: {result.office} · track <code className="font-mono">{result.track}</code>
        </p>
        <p className="mt-1 text-xs text-muted">
          Category &ldquo;{result.category}&rdquo; matched by {result.matchedBy}
        </p>
      </div>
    );
  }
  return (
    <div className="rounded-lg border border-warning/30 bg-warning/6 p-3">
      <div className="flex items-center justify-between gap-2">
        <code className="font-mono text-xs font-semibold">routePolicy</code>
        <Badge tone="warning">{result.status === "unrouted" ? "Unrouted" : "Needs a category"}</Badge>
      </div>
      {result.category && <p className="mt-2 text-xs">Category: {result.category}</p>}
      <p className="mt-1 text-xs text-muted">Available tracks: {result.availableTracks.join(", ")}</p>
    </div>
  );
}
