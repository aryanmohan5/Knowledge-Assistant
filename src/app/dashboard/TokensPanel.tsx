"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { apiError, Badge, Banner, Button, Card, ConfirmButton, CopyButton, EmptyState, formatDate, SectionHeader, timeAgo } from "./ui";

type TokenItem = {
  _id: string;
  name: string;
  tokenPrefix: string;
  allowedOrigins: string[];
  knowledgeBaseIds?: string[];
  revokedAt: string | null;
  expiresAt?: string;
  lastUsedAt?: string;
  createdAt: string;
};

type Issued = { rawToken: string; name: string; regenerated: boolean };

/** Create, list, regenerate and revoke assistant tokens (owner/admin), plus the one-time setup card. */
export function TokensPanel({
  onChanged,
  onLoadIntoTester,
}: {
  /** Called after create / regenerate / revoke (usage counters include active tokens). */
  onChanged: () => void;
  /** Puts a raw token into the Pipeline Tester and switches to it. */
  onLoadIntoTester: (rawToken: string) => void;
}) {
  const [items, setItems] = useState<TokenItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [creating, setCreating] = useState(false);
  const [origin, setOrigin] = useState("");
  const [name, setName] = useState("");
  const [origins, setOrigins] = useState("");
  const [showRevoked, setShowRevoked] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/assistant-tokens", { cache: "no-store" });
    if (!res.ok) return setError(await apiError(res));
    setItems(((await res.json()) as { items: TokenItem[] }).items);
  }, []);

  // window is only read after mount, so server and client render the same markup.
  useEffect(() => {
    setOrigin(window.location.origin);
    setOrigins(window.location.origin);
    void load();
  }, [load]);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const res = await fetch("/api/assistant-tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), allowedOrigins: origins.split(/[\s,]+/).filter(Boolean) }),
      });
      if (!res.ok) return setError(await apiError(res));
      const { rawToken } = (await res.json()) as { rawToken: string };
      setIssued({ rawToken, name: name.trim(), regenerated: false });
      setName("");
      await load();
      onChanged();
    } finally {
      setCreating(false);
    }
  }

  async function onRegenerate(t: TokenItem) {
    setError(null);
    const res = await fetch(`/api/assistant-tokens/${t._id}/regenerate`, { method: "POST" });
    if (!res.ok) return setError(await apiError(res));
    const { rawToken } = (await res.json()) as { rawToken: string };
    setIssued({ rawToken, name: t.name, regenerated: true });
    await load();
    onChanged();
  }

  async function onRevoke(t: TokenItem) {
    setError(null);
    const res = await fetch(`/api/assistant-tokens/${t._id}`, { method: "DELETE" });
    if (!res.ok) return setError(await apiError(res));
    await load();
    onChanged();
  }

  const now = Date.now();
  const isExpired = (t: TokenItem) => !!t.expiresAt && new Date(t.expiresAt).getTime() <= now;
  const active = items?.filter((t) => !t.revokedAt && !isExpired(t)) ?? [];
  const inactive = items?.filter((t) => t.revokedAt || isExpired(t)) ?? [];

  return (
    <div className="space-y-6">
      {issued && origin && (
        <SetupCard issued={issued} origin={origin} onDismiss={() => setIssued(null)} onLoadIntoTester={() => onLoadIntoTester(issued.rawToken)} />
      )}

      <Card className="p-5 sm:p-6">
        <SectionHeader
          title="Create an assistant token"
          description={
            <>
              A token lets a website embed your assistant and call <code className="rounded bg-surface-2 px-1 font-mono text-xs">/api/ask</code> from the origins you list.
            </>
          }
        />
        <form onSubmit={onCreate} className="mt-5 grid gap-4 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] sm:items-end">
          <label className="block">
            <span className="text-sm font-medium">Name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={100}
              placeholder="Website widget"
              className="mt-1.5 block h-9 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none focus:border-accent focus:ring-3 focus:ring-ring"
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium">Allowed origins</span>
            <input
              value={origins}
              onChange={(e) => setOrigins(e.target.value)}
              required
              placeholder="https://www.example.com"
              className="mt-1.5 block h-9 w-full rounded-lg border border-border bg-background px-3 font-mono text-sm outline-none focus:border-accent focus:ring-3 focus:ring-ring"
            />
          </label>
          <Button type="submit" variant="primary" loading={creating} disabled={!name.trim() || !origins.trim()}>
            Create token
          </Button>
        </form>
        <p className="mt-2 text-xs text-muted">
          Separate origins with spaces or commas. Keep this dashboard&apos;s origin to try the token in the Pipeline Tester.
        </p>
        {error && (
          <Banner kind="error" onDismiss={() => setError(null)} className="mt-4">
            {error}
          </Banner>
        )}
      </Card>

      <Card>
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 className="text-base font-semibold tracking-tight">Active tokens</h2>
          <Badge tone={active.length ? "success" : "neutral"}>{active.length} active</Badge>
        </div>

        {items === null ? (
          <div className="space-y-3 p-5">
            {[0, 1].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-md bg-surface-2" />
            ))}
          </div>
        ) : active.length === 0 ? (
          <div className="p-5">
            <EmptyState title="No active tokens">Create one above to embed the assistant on a website.</EmptyState>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {active.map((t) => (
              <li key={t._id} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{t.name}</span>
                    <code className="rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-xs text-muted">{t.tokenPrefix}…</code>
                    {t.knowledgeBaseIds && t.knowledgeBaseIds.length > 0 && <Badge tone="violet">{t.knowledgeBaseIds.length} KB restricted</Badge>}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {t.allowedOrigins.map((o) => (
                      <span key={o} className="rounded-md border border-border bg-background px-1.5 py-0.5 font-mono text-xs">
                        {o}
                      </span>
                    ))}
                  </div>
                  <p className="text-xs text-muted">
                    {t.lastUsedAt ? <>Last used {timeAgo(t.lastUsedAt)}</> : "Never used"} · Created {formatDate(t.createdAt)}
                    {t.expiresAt && <> · Expires {formatDate(t.expiresAt)}</>}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <ConfirmButton
                    label="Regenerate"
                    confirmLabel="Regenerate"
                    prompt="Old token stops working."
                    tone="accent"
                    variant="secondary"
                    onConfirm={() => onRegenerate(t)}
                  />
                  <ConfirmButton label="Revoke" confirmLabel="Revoke" prompt="Sites using it break." onConfirm={() => onRevoke(t)} />
                </div>
              </li>
            ))}
          </ul>
        )}

        {inactive.length > 0 && (
          <div className="border-t border-border px-5 py-3">
            <button type="button" onClick={() => setShowRevoked((v) => !v)} aria-expanded={showRevoked} className="text-xs font-medium text-muted hover:text-foreground">
              {showRevoked ? "Hide" : "Show"} revoked &amp; expired ({inactive.length})
            </button>
            {showRevoked && (
              <ul className="mt-2 space-y-1.5">
                {inactive.map((t) => (
                  <li key={t._id} className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span className="line-through">{t.name}</span>
                    <code className="font-mono">{t.tokenPrefix}…</code>
                    <Badge>{t.revokedAt ? `Revoked ${formatDate(t.revokedAt)}` : `Expired ${formatDate(t.expiresAt)}`}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

function SetupCard({
  issued,
  origin,
  onDismiss,
  onLoadIntoTester,
}: {
  issued: Issued;
  origin: string;
  onDismiss: () => void;
  onLoadIntoTester: () => void;
}) {
  const url = `${origin}/embed/${issued.rawToken}`;
  const title = issued.name.replace(/"/g, "&quot;") || "Knowledge assistant";
  const snippet = `<iframe\n  src="${url}"\n  title="${title}"\n  width="400"\n  height="600"\n  style="border:0;border-radius:12px"\n  allow="clipboard-write"\n  referrerpolicy="no-referrer"\n></iframe>`;

  return (
    <section aria-label="New token setup" className="overflow-hidden rounded-xl border border-accent/40 bg-surface shadow-[0_0_0_4px_var(--ring)]">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-accent/20 bg-accent/8 px-5 py-4">
        <div>
          <p className="text-base font-semibold tracking-tight">
            {issued.regenerated ? "Token regenerated" : "Token created"}: {issued.name}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 text-sm text-warning">
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="currentColor" aria-hidden>
              <path d="M8 1.5L.75 14h14.5L8 1.5zM7.25 6h1.5v4h-1.5V6zm0 5.25h1.5v1.5h-1.5v-1.5z" />
            </svg>
            Copy it now. This token won&apos;t be shown again.
            {issued.regenerated && " The previous token has been revoked."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="primary" onClick={onLoadIntoTester}>
            Load into Pipeline Tester →
          </Button>
          <Button variant="ghost" onClick={onDismiss} aria-label="Dismiss setup card">
            Done
          </Button>
        </div>
      </div>

      <div className="space-y-5 p-5">
        <SetupRow step={1} label="Assistant token" action={<CopyButton value={issued.rawToken} />}>
          <code className="block overflow-x-auto rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs whitespace-nowrap">{issued.rawToken}</code>
        </SetupRow>
        <SetupRow
          step={2}
          label="Assistant URL"
          action={
            <div className="flex gap-1.5">
              <CopyButton value={url} />
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium shadow-xs hover:bg-surface-2"
              >
                Open preview ↗
              </a>
            </div>
          }
        >
          <code className="block overflow-x-auto rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs whitespace-nowrap">{url}</code>
        </SetupRow>
        <SetupRow step={3} label="Embed snippet" action={<CopyButton value={snippet} />}>
          <pre className="overflow-x-auto rounded-lg border border-border bg-background px-3 py-2.5 font-mono text-xs leading-relaxed">{snippet}</pre>
          <p className="mt-1.5 text-xs text-muted">Paste into any page served from one of the token&apos;s allowed origins.</p>
        </SetupRow>
      </div>
    </section>
  );
}

function SetupRow({ step, label, action, children }: { step: number; label: string; action: ReactNode; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-medium">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent/12 text-[11px] font-semibold text-accent">{step}</span>
          {label}
        </p>
        {action}
      </div>
      {children}
    </div>
  );
}
