"use client";

import { useState, type FormEvent } from "react";
import { splitAnswer } from "@/lib/ask/renderCitations";
import { PipelineInspector, type AskResponse } from "./PipelineInspector";
import { Badge, Banner, Button, Card, SectionHeader } from "./ui";

const EXAMPLES = [
  "I'm a sophomore with a 3.4 GPA. Am I eligible for the scholarship?",
  "Which policy covers a plagiarism complaint?",
  "What does the handbook say about leave?",
];

/** Sends a question through /api/ask with an assistant token, exactly as an embedded widget would. */
export function AskTester({
  token,
  onTokenChange,
  onAsked,
}: {
  token: string;
  onTokenChange: (t: string) => void;
  /** Called after every run (usage counters change). */
  onAsked: () => void;
}) {
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<AskResponse | null>(null);
  const [error, setError] = useState<{ message: string; stage?: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function onAsk(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);
    setPending(true);
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token.trim()}` },
        body: JSON.stringify({ question }),
      });
      const body = (await res.json().catch(() => ({}))) as Partial<AskResponse> & {
        message?: string;
        stage?: string;
        issues?: Array<{ message: string }>;
      };
      if (!res.ok) {
        setError({ message: body.issues?.[0]?.message ?? body.message ?? `Request failed (${res.status}).`, stage: body.stage });
      } else {
        setResult(body as AskResponse);
      }
    } catch {
      setError({ message: "Could not reach the server." });
    } finally {
      setPending(false);
      onAsked();
    }
  }

  const decided = result?.system1.filter((r) => r.status === "decided" || r.status === "routed") ?? [];

  return (
    <div className="space-y-6">
      <Card className="p-5 sm:p-6">
        <SectionHeader
          title="Pipeline tester"
          description={
            <>
              Calls <code className="rounded bg-surface-2 px-1 font-mono text-xs">POST /api/ask</code> with an assistant token, exactly as the embedded widget does. Every run counts toward usage.
            </>
          }
        />
        <form onSubmit={onAsk} className="mt-5 space-y-4">
          <label className="block">
            <span className="text-sm font-medium">Assistant token</span>
            <input
              value={token}
              onChange={(e) => onTokenChange(e.target.value)}
              required
              spellCheck={false}
              autoComplete="off"
              placeholder="ka_live_…"
              className="mt-1.5 block h-9 w-full rounded-lg border border-border bg-background px-3 font-mono text-sm outline-none focus:border-accent focus:ring-3 focus:ring-ring"
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium">Question</span>
            <textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
              }}
              required
              minLength={3}
              maxLength={2000}
              rows={3}
              placeholder="Ask something your documents can answer…"
              className="mt-1.5 block w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent focus:ring-3 focus:ring-ring"
            />
          </label>
          <div className="flex flex-wrap gap-1.5">
            <span className="mr-1 self-center text-xs text-muted">Try:</span>
            {EXAMPLES.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setQuestion(q)}
                className="rounded-full border border-border bg-surface-2/60 px-2.5 py-1 text-xs text-muted transition hover:border-accent/50 hover:text-foreground"
              >
                {q}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <Button type="submit" variant="primary" loading={pending} disabled={!token.trim() || question.trim().length < 3}>
              {pending ? "Running pipeline…" : "Ask"}
            </Button>
            <span className="hidden text-xs text-muted sm:inline">Ctrl/⌘ + Enter</span>
          </div>
        </form>

        {error && (
          <Banner kind="error" title="Request failed" onDismiss={() => setError(null)} className="mt-5">
            {error.message}
            {error.stage && (
              <>
                {" "}
                <Badge tone="danger" className="ml-1">
                  stage: {error.stage}
                </Badge>
              </>
            )}
          </Banner>
        )}
      </Card>

      {result && (
        <>
          <Card className="p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold tracking-tight">Answer</h2>
              <div className="flex flex-wrap gap-1.5">
                <Badge tone={result.grounded ? "success" : "danger"}>{result.grounded ? "Grounded" : "Not fully grounded"}</Badge>
                <Badge>{result.citations.length} citation{result.citations.length === 1 ? "" : "s"}</Badge>
              </div>
            </div>

            {result.notFound && (
              <Banner kind="warning" title="Not in the knowledge base" className="mt-4">
                The assistant found no relevant passages, so it answered with the explicit not-found reply instead of guessing.
              </Banner>
            )}
            {decided.length > 0 && (
              <Banner kind="info" title="Decided by System 1 rules" className="mt-4">
                {decided.map((r) => r.model).join(", ")} produced this decision deterministically; the LLM only phrased it.
              </Banner>
            )}

            <div className="mt-4 rounded-lg border border-border bg-background p-4 text-sm leading-relaxed whitespace-pre-wrap">
              {splitAnswer(result.answer).map((seg, i) =>
                seg.type === "text" ? (
                  <span key={i}>{seg.text}</span>
                ) : seg.type === "source" ? (
                  <span
                    key={i}
                    title={`${seg.documentName}, page ${seg.pageNumber}`}
                    className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-accent/25 bg-accent/10 px-1.5 py-px align-baseline text-xs font-medium whitespace-nowrap text-accent"
                  >
                    <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
                      <path d="M4.5 2.5h5l3 3v8a1 1 0 01-1 1h-7a1 1 0 01-1-1v-10a1 1 0 011-1z" />
                    </svg>
                    {seg.documentName} · p.{seg.pageNumber}
                  </span>
                ) : (
                  <span
                    key={i}
                    className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-accent-2/25 bg-accent-2/10 px-1.5 py-px align-baseline text-xs font-medium whitespace-nowrap text-accent-2"
                  >
                    ⚙ Rule: {seg.model}
                  </span>
                ),
              )}
            </div>

            {result.invalidCitations.length > 0 && (
              <p className="mt-3 text-xs text-danger">Removed fabricated citations: {result.invalidCitations.join(", ")}</p>
            )}
          </Card>

          <PipelineInspector result={result} />
        </>
      )}
    </div>
  );
}
