import type { Metadata } from "next";
import { getEmbedTarget, type EmbedFailure } from "@/lib/tenant/embed";
import { connectToDatabase } from "@/lib/db/connect";
import { EmbedChat } from "./EmbedChat";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Assistant",
  robots: { index: false, follow: false },
};

const REASONS: Record<EmbedFailure | "error", string> = {
  malformed: "This assistant link is not valid.",
  not_found: "This assistant link is not valid.",
  revoked: "This assistant has been turned off by its owner.",
  expired: "This assistant link has expired.",
  org_inactive: "This assistant is currently unavailable.",
  error: "The assistant could not be loaded. Please try again later.",
};

/** Public, account-free chat page meant to be embedded in an iframe. */
export default async function EmbedPage({ params }: { params: Promise<{ token: string }> }) {
  const token = decodeURIComponent((await params).token);

  let target: Awaited<ReturnType<typeof getEmbedTarget>> | { ok: false; reason: "error" };
  try {
    await connectToDatabase();
    target = await getEmbedTarget(token);
  } catch (err) {
    console.error("[embed] failed to load assistant", err);
    target = { ok: false, reason: "error" };
  }

  if (!target.ok) {
    return (
      <main className="flex h-dvh flex-col items-center justify-center bg-background p-6">
        <div role="alert" className="w-full max-w-xs rounded-2xl border border-border bg-surface p-6 text-center shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
          <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-warning/12 text-warning">
            <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
              <path d="M6.5 9V6.5a3.5 3.5 0 017 0V9M5.5 9h9a1 1 0 011 1v6a1 1 0 01-1 1h-9a1 1 0 01-1-1v-6a1 1 0 011-1z" />
            </svg>
          </div>
          <h1 className="text-base font-semibold tracking-tight">Assistant unavailable</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">{REASONS[target.reason]}</p>
        </div>
        <p className="mt-4 text-[11px] text-muted">Powered by Knowledge Assistant</p>
      </main>
    );
  }

  return <EmbedChat token={token} organizationName={target.organizationName} />;
}
