import { FakeListChatModel } from "@langchain/core/utils/testing";
import { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";
import { NOT_FOUND_MESSAGE } from "@/lib/ask/citations";
import { answerQuestion, defaultDeps, type AskDeps } from "@/lib/ask/pipeline";
import type { ChunkHit } from "@/lib/rag/vectorSearch";
import { getUsageSummary } from "@/lib/services/usage";
import { createAssistantToken } from "@/lib/tenant/assistantToken";
import { kbInput, makeTenant } from "./helpers";

const ORIGIN = "https://widget.example.com";

const fake = (...responses: string[]) => new FakeListChatModel({ responses });

const hit = (documentName: string, pageNumber: number, text: string, score = 0.9): ChunkHit => ({
  _id: new Types.ObjectId(),
  knowledgeBaseId: new Types.ObjectId(),
  documentName,
  pageNumber,
  chunkIndex: 0,
  text,
  score,
});

const GENERAL = '{"intent":"general_knowledge","parameters":{},"confidence":0.9}';

/** Synthesizer path: one relevant chunk, a properly cited answer. */
const answered = (overrides: Partial<AskDeps> = {}): AskDeps => ({
  ...defaultDeps,
  retrieve: async () => [hit("Handbook.pdf", 2, "Employees get 20 days of leave.")],
  decomposerModel: () => fake(GENERAL),
  synthesizerModel: () => fake("Employees get 20 days of leave [Handbook.pdf - Page 2]."),
  ...overrides,
});

/** Nothing relevant: the deterministic not-found reply, Synthesizer skipped. */
const unanswered = (overrides: Partial<AskDeps> = {}): AskDeps => ({
  ...defaultDeps,
  retrieve: async () => [hit("Handbook.pdf", 1, "Unrelated", 0.2)],
  decomposerModel: () => fake(GENERAL),
  synthesizerModel: () => fake("unused"),
  ...overrides,
});

async function setup(slug = "org-a") {
  const t = await makeTenant(slug);
  const { rawToken } = await createAssistantToken(t.ctx, { name: "Widget", allowedOrigins: [ORIGIN] });
  return { ...t, rawToken };
}

const ask = (token: string, deps: AskDeps, origin = ORIGIN) =>
  answerQuestion({ token, origin, question: "How many days of leave do employees get?" }, deps);

describe("organization usage counters", () => {
  it("starts at zero", async () => {
    const a = await setup();
    expect(await a.r.organization.getUsage()).toEqual({ questionsAsked: 0, questionsAnswered: 0, questionsUnanswered: 0 });
  });

  it("counts an answered question as asked + answered", async () => {
    const a = await setup();
    const res = await ask(a.rawToken, answered());
    expect(res.notFound).toBe(false);
    expect(await a.r.organization.getUsage()).toEqual({ questionsAsked: 1, questionsAnswered: 1, questionsUnanswered: 0 });
  });

  it("counts a not-found reply as asked + unanswered", async () => {
    const a = await setup();
    const res = await ask(a.rawToken, unanswered());
    expect(res.answer).toBe(NOT_FOUND_MESSAGE);
    expect(res.notFound).toBe(true);
    expect(await a.r.organization.getUsage()).toEqual({ questionsAsked: 1, questionsAnswered: 0, questionsUnanswered: 1 });
  });

  it("accumulates atomically across concurrent calls", async () => {
    const a = await setup();
    await Promise.all([
      ask(a.rawToken, answered()),
      ask(a.rawToken, answered()),
      ask(a.rawToken, unanswered()),
      ask(a.rawToken, unanswered()),
      ask(a.rawToken, unanswered()),
    ]);
    expect(await a.r.organization.getUsage()).toEqual({ questionsAsked: 5, questionsAnswered: 2, questionsUnanswered: 3 });
  });

  it("does not count calls that fail before completing", async () => {
    const a = await setup();
    await expect(ask(a.rawToken, answered(), "https://evil.example.com")).rejects.toMatchObject({ status: 403 });
    await expect(ask("ka_live_" + "A".repeat(43), answered())).rejects.toMatchObject({ status: 401 });
    const failing = { invoke: async () => { throw new Error("upstream 500"); } } as unknown as ReturnType<AskDeps["synthesizerModel"]>;
    await expect(ask(a.rawToken, answered({ synthesizerModel: () => failing }))).rejects.toMatchObject({ status: 502 });
    expect(await a.r.organization.getUsage()).toEqual({ questionsAsked: 0, questionsAnswered: 0, questionsUnanswered: 0 });
  });

  it("only increments the token's own organization", async () => {
    const a = await setup("org-a");
    const b = await setup("org-b");
    await ask(a.rawToken, answered());
    await ask(a.rawToken, unanswered());
    expect((await a.r.organization.getUsage()).questionsAsked).toBe(2);
    expect(await b.r.organization.getUsage()).toEqual({ questionsAsked: 0, questionsAnswered: 0, questionsUnanswered: 0 });
  });

  it("still returns the answer when recording usage fails", async () => {
    const a = await setup();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await ask(a.rawToken, answered({ recordUsage: async () => { throw new Error("db down"); } }));
    expect(res.answer).toContain("20 days of leave");
    expect(error).toHaveBeenCalledWith("[usage] failed to record question", expect.any(Error));
    error.mockRestore();
  });
});

describe("getUsageSummary", () => {
  it("reports counters, documents and active tokens for the caller's tenant only", async () => {
    const a = await setup("org-a"); // 1 active token from setup
    const b = await setup("org-b");

    await a.r.knowledgeBases.create(kbInput(a.ctx, "a1"));
    await a.r.knowledgeBases.create(kbInput(a.ctx, "a2"));
    await b.r.knowledgeBases.create(kbInput(b.ctx, "b1"));

    const revoked = await createAssistantToken(a.ctx, { name: "Old", allowedOrigins: [ORIGIN] });
    await a.r.assistantTokens.updateById(revoked.token._id, { $set: { revokedAt: new Date() } });
    const expired = await createAssistantToken(a.ctx, { name: "Expired", allowedOrigins: [ORIGIN] });
    await a.r.assistantTokens.updateById(expired.token._id, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    await createAssistantToken(a.ctx, {
      name: "Future",
      allowedOrigins: [ORIGIN],
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });

    await ask(a.rawToken, answered());
    await ask(a.rawToken, unanswered());

    expect(await getUsageSummary(a.ctx)).toEqual({
      questionsAsked: 2,
      questionsAnswered: 1,
      questionsUnanswered: 1,
      documents: 2,
      activeTokens: 2,
    });
    expect(await getUsageSummary(b.ctx)).toEqual({
      questionsAsked: 0,
      questionsAnswered: 0,
      questionsUnanswered: 0,
      documents: 1,
      activeTokens: 1,
    });
  });
});
