"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { splitAnswer } from "@/lib/ask/renderCitations";

/** Mirrors the parts of AskResult (src/lib/ask/pipeline.ts) the widget shows. Kept local: no server imports in client code. */
type System1Result =
  | { model: "checkEligibility"; status: "decided"; eligible: boolean; reasons: string[]; rule: string }
  | { model: "checkEligibility"; status: "insufficient_input"; eligible: null; missing: string[]; invalid: string[] }
  | { model: "routePolicy"; status: "routed"; category: string; trackName: string; office: string }
  | { model: "routePolicy"; status: "unrouted" | "insufficient_input"; category: string | null };

type AskResult = {
  answer: string;
  grounded: boolean;
  notFound: boolean;
  citations: Array<{ documentName: string; pageNumber: number }>;
  sources?: Array<{ documentName: string; pageNumber: number; score: number; excerpt: string }>;
  system1?: System1Result[];
};

type ErrorKind = "unavailable" | "provider" | "search" | "invalid" | "network" | "timeout";

type Message =
  | { id: number; role: "user"; text: string }
  | { id: number; role: "assistant"; question: string; state: "pending" }
  | { id: number; role: "assistant"; question: string; state: "done"; result: AskResult }
  | { id: number; role: "assistant"; question: string; state: "error"; kind: ErrorKind; message: string };

const TIMEOUT_MS = 60_000;

const STARTERS = [
  "I'm a junior with a 3.2 GPA. Am I eligible for the merit scholarship?",
  "Which office handles housing policy questions?",
  "What does the student handbook say about academic integrity?",
];

const ERROR_COPY: Record<ErrorKind, { title: string; body: string }> = {
  unavailable: { title: "Assistant unavailable", body: "This assistant is no longer available on this site." },
  provider: { title: "Something went wrong", body: "The assistant is having trouble right now. Please try again." },
  search: { title: "Search is temporarily down", body: "We couldn't search the documents just now. Please try again." },
  invalid: { title: "Let's try that again", body: "Please rephrase your question." },
  network: { title: "Connection problem", body: "Couldn't reach the assistant. Check your connection and retry." },
  timeout: { title: "That took too long", body: "The assistant didn't respond in time. Please try again." },
};

async function ask(token: string, question: string): Promise<{ ok: true; result: AskResult } | { ok: false; kind: ErrorKind; message: string }> {
  try {
    const res = await fetch("/api/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ question }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.ok) return { ok: true, result: body as unknown as AskResult };

    const message = (body.issues as Array<{ message: string }> | undefined)?.[0]?.message ?? (body.message as string | undefined) ?? "";
    if (res.status === 401 || res.status === 403) return { ok: false, kind: "unavailable", message: message || ERROR_COPY.unavailable.body };
    if (res.status === 400) return { ok: false, kind: "invalid", message: message || ERROR_COPY.invalid.body };
    if (res.status === 503) return { ok: false, kind: "search", message: ERROR_COPY.search.body };
    return { ok: false, kind: "provider", message: ERROR_COPY.provider.body };
  } catch (err) {
    const timedOut = err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError");
    return timedOut ? { ok: false, kind: "timeout", message: ERROR_COPY.timeout.body } : { ok: false, kind: "network", message: ERROR_COPY.network.body };
  }
}

export function EmbedChat({ token, organizationName }: { token: string; organizationName: string }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [disabled, setDisabled] = useState(false);
  const nextId = useRef(1);
  const bottom = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const busy = messages.some((m) => m.role === "assistant" && m.state === "pending");
  const initial = organizationName.trim().charAt(0).toUpperCase() || "A";

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  // Auto-grow the composer up to its max height.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [draft]);

  async function run(question: string, replaceId?: number) {
    const id = replaceId ?? nextId.current++;
    setMessages((prev) => {
      const pending: Message = { id, role: "assistant", question, state: "pending" };
      return replaceId ? prev.map((m) => (m.id === replaceId ? pending : m)) : [...prev, pending];
    });

    const outcome = await ask(token, question);
    if (!outcome.ok && outcome.kind === "unavailable") setDisabled(true);
    setMessages((prev) =>
      prev.map((m): Message =>
        m.id !== id
          ? m
          : outcome.ok
            ? { id, role: "assistant", question, state: "done", result: outcome.result }
            : { id, role: "assistant", question, state: "error", kind: outcome.kind, message: outcome.message },
      ),
    );
  }

  function send(text: string) {
    const q = text.trim();
    if (q.length < 3 || busy || disabled) return;
    setDraft("");
    setMessages((prev) => [...prev, { id: nextId.current++, role: "user", text: q }]);
    void run(q);
  }

  function submit(e?: FormEvent) {
    e?.preventDefault();
    send(draft);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  }

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="shrink-0 border-b border-border bg-surface">
        <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-semibold text-accent-foreground shadow-sm" aria-hidden>
            {initial}
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-semibold tracking-tight">{organizationName} Assistant</h1>
            <p
              className="flex items-center gap-1.5 text-xs text-muted"
              title="Answers are generated only from this organization's documents and cite the page they came from."
            >
              <span className="relative flex h-2 w-2" aria-hidden>
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-40" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-success" />
              </span>
              Grounded in organization docs
            </p>
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto" aria-live="polite" aria-busy={busy}>
        <div className="mx-auto max-w-2xl space-y-4 px-4 py-5">
          {messages.length === 0 && (
            <div className="pt-2">
              <div className="rounded-2xl border border-border bg-surface p-4 shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
                <div className="flex items-center gap-2">
                  <span className="text-lg" aria-hidden>
                    👋
                  </span>
                  <p className="text-sm font-semibold">Hi! How can I help?</p>
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">
                  Ask about {organizationName}&apos;s policies, scholarships and services. Every answer links to the document and page it came from.
                </p>
              </div>
              <p className="mt-5 mb-2 px-1 text-xs font-medium tracking-wide text-muted uppercase">Try asking</p>
              <div className="flex flex-col gap-2">
                {STARTERS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => send(q)}
                    disabled={disabled}
                    className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-left text-sm transition hover:border-accent/50 hover:bg-accent/5 disabled:opacity-50"
                  >
                    <span>{q}</span>
                    <span className="text-muted transition group-hover:translate-x-0.5 group-hover:text-accent" aria-hidden>
                      →
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="flex justify-end">
                <p className="max-w-[85%] rounded-2xl rounded-br-md bg-accent px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap text-accent-foreground shadow-sm">
                  {m.text}
                </p>
              </div>
            ) : (
              <div key={m.id} className="flex items-start gap-2">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/12 text-[11px] font-semibold text-accent" aria-hidden>
                  {initial}
                </span>
                <div className="min-w-0 max-w-[88%] flex-1">
                  {m.state === "pending" && <Typing />}
                  {m.state === "done" && <Answer result={m.result} />}
                  {m.state === "error" && (
                    <ErrorCard kind={m.kind} message={m.message} onRetry={m.kind === "unavailable" || m.kind === "invalid" ? undefined : () => run(m.question, m.id)} busy={busy} />
                  )}
                </div>
              </div>
            ),
          )}
          <div ref={bottom} />
        </div>
      </div>

      <footer className="shrink-0 border-t border-border bg-surface">
        <div className="mx-auto max-w-2xl px-3 pt-3 pb-2">
          {disabled ? (
            <div role="alert" className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface-2 px-3 py-2.5 text-sm text-muted">
              <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
                <path d="M5 7V5a3 3 0 016 0v2M4 7h8a1 1 0 011 1v5a1 1 0 01-1 1H4a1 1 0 01-1-1V8a1 1 0 011-1z" />
              </svg>
              This assistant is no longer available.
            </div>
          ) : (
            <form onSubmit={submit} className="flex items-end gap-2 rounded-2xl border border-border bg-background p-1.5 pl-3 transition focus-within:border-accent focus-within:ring-3 focus-within:ring-ring">
              <label htmlFor="q" className="sr-only">
                Your question
              </label>
              <textarea
                id="q"
                ref={input}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={onKeyDown}
                rows={1}
                maxLength={2000}
                placeholder="Ask a question…"
                className="max-h-32 min-h-9 flex-1 resize-none bg-transparent py-2 text-sm outline-none placeholder:text-muted/80"
              />
              <button
                type="submit"
                aria-label="Send question"
                disabled={busy || draft.trim().length < 3}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground shadow-sm transition hover:brightness-110 disabled:opacity-40"
              >
                <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M8 13V3M3.5 7.5L8 3l4.5 4.5" />
                </svg>
              </button>
            </form>
          )}
          <p className="mt-1.5 text-center text-[11px] text-muted">Answers cite their sources · Powered by Knowledge Assistant</p>
        </div>
      </footer>
    </div>
  );
}

function Typing() {
  return (
    <div className="inline-flex items-center gap-2.5 rounded-2xl rounded-tl-md border border-border bg-surface px-3.5 py-2.5" role="status">
      <span className="flex items-center gap-1" aria-hidden>
        {[0, 150, 300].map((d) => (
          <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted" style={{ animationDelay: `${d}ms` }} />
        ))}
      </span>
      <span className="text-xs text-muted">Searching the documents…</span>
    </div>
  );
}

function ErrorCard({ kind, message, onRetry, busy }: { kind: ErrorKind; message: string; onRetry?: () => void; busy: boolean }) {
  const copy = ERROR_COPY[kind];
  const soft = kind === "invalid";
  return (
    <div role="alert" className={`rounded-2xl rounded-tl-md border px-3.5 py-2.5 text-sm ${soft ? "border-warning/30 bg-warning/8" : "border-danger/25 bg-danger/8"}`}>
      <p className={`font-medium ${soft ? "text-warning" : "text-danger"}`}>{copy.title}</p>
      <p className="mt-0.5 text-muted">{message || copy.body}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          disabled={busy}
          className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-medium shadow-xs transition hover:bg-surface-2 disabled:opacity-50"
        >
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
            <path d="M13 8a5 5 0 11-1.5-3.6M13 2.5v2.5h-2.5" />
          </svg>
          Retry
        </button>
      )}
    </div>
  );
}

function Answer({ result }: { result: AskResult }) {
  const [showSources, setShowSources] = useState(false);
  const segments = splitAnswer(result.answer);
  const notFound = result.notFound && result.citations.length === 0;
  const decisions = (result.system1 ?? []).filter((r) => r.status === "decided" || r.status === "routed");
  const sources = result.sources ?? [];

  return (
    <div className={`rounded-2xl rounded-tl-md border px-3.5 py-2.5 text-sm ${notFound ? "border-dashed border-border-strong bg-surface-2/50" : "border-border bg-surface"}`}>
      {notFound && (
        <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-muted uppercase">
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
            <circle cx="7" cy="7" r="4.5" />
            <path d="M10.5 10.5L14 14" strokeLinecap="round" />
          </svg>
          Not in the knowledge base
        </p>
      )}

      {decisions.length > 0 && (
        <div className="mb-2.5 rounded-xl border border-accent-2/25 bg-accent-2/8 p-2.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-accent-2 uppercase">
            <span aria-hidden>⚙</span> System 1 decision · fixed rules, not AI
          </p>
          <ul className="mt-1.5 space-y-1">
            {decisions.map((d, i) => (
              <li key={i} className="text-xs">
                <Decision result={d} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="leading-relaxed whitespace-pre-wrap">
        {segments.map((s, i) =>
          s.type === "text" ? (
            <span key={i}>{s.text}</span>
          ) : s.type === "source" ? (
            <span
              key={i}
              className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-accent/25 bg-accent/10 px-1.5 py-px align-baseline text-[11px] font-medium whitespace-nowrap text-accent"
              title={`${s.documentName}, page ${s.pageNumber}`}
            >
              <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
                <path d="M4.5 2.5h5l3 3v8a1 1 0 01-1 1h-7a1 1 0 01-1-1v-10a1 1 0 011-1z" />
              </svg>
              {s.documentName.replace(/\.pdf$/i, "")} · p.{s.pageNumber}
            </span>
          ) : (
            <span
              key={i}
              className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-accent-2/25 bg-accent-2/10 px-1.5 py-px align-baseline text-[11px] font-medium whitespace-nowrap text-accent-2"
              title={`Decided by the rules engine (${s.model})`}
            >
              ⚙ Rule
            </span>
          ),
        )}
      </p>

      {!result.grounded && !result.notFound && (
        <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-warning/10 px-2 py-1.5 text-xs text-warning">
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="currentColor" aria-hidden>
            <path d="M8 1.5L.75 14h14.5L8 1.5zM7.25 6h1.5v4h-1.5V6zm0 5.25h1.5v1.5h-1.5v-1.5z" />
          </svg>
          Some statements could not be verified against the documents.
        </p>
      )}

      {(sources.length > 0 || result.citations.length > 0) && (
        <div className="mt-2.5 border-t border-border pt-2">
          <button
            type="button"
            onClick={() => setShowSources((v) => !v)}
            aria-expanded={showSources}
            className="flex w-full items-center justify-between text-xs font-medium text-muted hover:text-foreground"
          >
            <span>
              Sources ({result.citations.length} cited{sources.length ? ` · ${sources.length} retrieved` : ""})
            </span>
            <svg viewBox="0 0 16 16" className={`h-3.5 w-3.5 transition-transform ${showSources ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
              <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          {showSources && (
            <ul className="mt-2 space-y-1.5">
              {(sources.length ? sources : result.citations.map((c) => ({ ...c, score: NaN, excerpt: "" }))).map((s, i) => {
                const cited = result.citations.some((c) => c.documentName === s.documentName && c.pageNumber === s.pageNumber);
                return (
                  <li key={i} className="rounded-lg border border-border bg-background p-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium" title={s.documentName}>
                        {s.documentName} · p.{s.pageNumber}
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {cited && <span className="rounded bg-success/12 px-1 text-[10px] font-medium text-success">cited</span>}
                        {Number.isFinite(s.score) && <span className="font-mono text-[11px] text-muted tabular-nums">{s.score.toFixed(2)}</span>}
                      </span>
                    </div>
                    {Number.isFinite(s.score) && (
                      <div className="mt-1 h-1 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                        <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(0, Math.min(100, Math.round(s.score * 100)))}%` }} />
                      </div>
                    )}
                    {s.excerpt && <p className="mt-1.5 line-clamp-3 text-[11px] leading-relaxed text-muted">{s.excerpt}…</p>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function Decision({ result }: { result: System1Result }): ReactNode {
  if (result.model === "checkEligibility" && result.status === "decided") {
    return (
      <span>
        <strong className={result.eligible ? "text-success" : "text-danger"}>{result.eligible ? "Eligible" : "Not eligible"}</strong>
        {result.reasons.length > 0 && <span className="text-muted"> · {result.reasons.join("; ")}</span>}
      </span>
    );
  }
  if (result.model === "routePolicy" && result.status === "routed") {
    return (
      <span>
        Routed to <strong>{result.trackName}</strong>
        <span className="text-muted"> · {result.office}</span>
      </span>
    );
  }
  return null;
}
