"use client";

import { signOut } from "next-auth/react";
import { useCallback, useEffect, useState } from "react";
import { AskTester } from "./AskTester";
import { DocumentsPanel } from "./DocumentsPanel";
import { TokensPanel } from "./TokensPanel";
import { Badge, Button, EmptyState, Tabs, type TabDef, type Tone } from "./ui";
import { UsageStrip } from "./UsageStrip";

type Role = "owner" | "admin" | "member";
type Props = {
  user: { email: string; role: Role };
  organization: { name: string; slug: string };
};

type TabKey = "documents" | "assistant" | "tester";
const HASH: Record<TabKey, string> = { documents: "#documents", assistant: "#assistant", tester: "#tester" };
const ROLE_TONE: Record<Role, Tone> = { owner: "violet", admin: "accent", member: "neutral" };

const icon = (d: string) => (
  <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

/** Dashboard shell: sticky header, usage KPIs and tabbed workspace. */
export function Dashboard({ user, organization }: Props) {
  const canManage = user.role === "owner" || user.role === "admin";
  const [tab, setTab] = useState<TabKey>("documents");
  const [askToken, setAskToken] = useState("");
  const [usageVersion, setUsageVersion] = useState(0);
  const [docCount, setDocCount] = useState<number | undefined>(undefined);
  const refreshUsage = useCallback(() => setUsageVersion((v) => v + 1), []);

  // The hash is only read after mount, so the server render (always "documents") matches the first client render.
  useEffect(() => {
    const fromHash = (Object.keys(HASH) as TabKey[]).find((k) => HASH[k] === window.location.hash);
    if (fromHash) setTab(fromHash);
  }, []);

  const selectTab = useCallback((k: TabKey) => {
    setTab(k);
    window.history.replaceState(null, "", HASH[k]);
  }, []);

  const loadIntoTester = useCallback(
    (raw: string) => {
      setAskToken(raw);
      selectTab("tester");
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [selectTab],
  );

  const tabs: TabDef<TabKey>[] = [
    { key: "documents", label: "Documents", count: docCount, icon: icon("M4.5 2.5h5l3 3v8a1 1 0 01-1 1h-7a1 1 0 01-1-1v-10a1 1 0 011-1zM9.5 2.5v3h3") },
    { key: "assistant", label: "Assistant & Embed", icon: icon("M5.5 5L2.5 8l3 3M10.5 5l3 3-3 3M9 3.5l-2 9") },
    { key: "tester", label: "Pipeline Tester", icon: icon("M2.5 4.5h3v3h-3zM10.5 8.5h3v3h-3zM5.5 6h2.5a1 1 0 011 1v2.5a1 1 0 001 1h.5") },
  ];

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-border bg-background/80 backdrop-blur-md supports-[backdrop-filter]:bg-background/70">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-sm font-semibold text-accent-foreground shadow-sm" aria-hidden>
              {organization.name.trim().charAt(0).toUpperCase() || "K"}
            </span>
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate font-semibold tracking-tight">{organization.name}</span>
              <code className="hidden shrink-0 rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-xs text-muted sm:inline">{organization.slug}</code>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2.5">
            <span className="hidden max-w-48 truncate text-sm text-muted md:inline" title={user.email}>
              {user.email}
            </span>
            <Badge tone={ROLE_TONE[user.role]} className="capitalize">
              {user.role}
            </Badge>
            <Button size="sm" variant="secondary" onClick={() => signOut({ callbackUrl: "/login" })}>
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Workspace</h1>
          <p className="mt-1 text-sm text-muted">Manage your knowledge base, embed the assistant and inspect every answer.</p>
        </div>

        <UsageStrip version={usageVersion} />

        <div className="border-b border-border">
          <Tabs tabs={tabs} active={tab} onChange={selectTab} />
        </div>

        <div role="tabpanel" id="panel-documents" aria-labelledby="tab-documents" hidden={tab !== "documents"}>
          <DocumentsPanel canDelete={canManage} onChanged={refreshUsage} onCountChange={setDocCount} />
        </div>

        <div role="tabpanel" id="panel-assistant" aria-labelledby="tab-assistant" hidden={tab !== "assistant"}>
          {canManage ? (
            <TokensPanel onChanged={refreshUsage} onLoadIntoTester={loadIntoTester} />
          ) : (
            <EmptyState
              title="Only owners and admins manage tokens"
              icon={icon("M5 7V5a3 3 0 016 0v2M4 7h8a1 1 0 011 1v5a1 1 0 01-1 1H4a1 1 0 01-1-1V8a1 1 0 011-1z")}
            >
              Ask an owner or admin for an assistant token. You can still paste one into the Pipeline Tester.
            </EmptyState>
          )}
        </div>

        <div role="tabpanel" id="panel-tester" aria-labelledby="tab-tester" hidden={tab !== "tester"}>
          <AskTester token={askToken} onTokenChange={setAskToken} onAsked={refreshUsage} />
        </div>
      </main>
    </div>
  );
}
