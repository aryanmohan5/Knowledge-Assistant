import { describe, expect, it } from "vitest";
import {
  createAssistantToken,
  hashAssistantToken,
  regenerateAssistantToken,
  resolveAssistantToken,
} from "@/lib/tenant/assistantToken";
import { AssistantToken, Organization } from "@/models";
import { kbInput, makeTenant } from "./helpers";

const ORIGIN = "https://customer.example.com";

describe("assistant tokens", () => {
  it("stores only the hash and returns the raw token once", async () => {
    const a = await makeTenant("org-a");
    const { token, rawToken } = await createAssistantToken(a.ctx, { name: "Website", allowedOrigins: [ORIGIN + "/path"] });

    expect(rawToken).toMatch(/^ka_live_[A-Za-z0-9_-]{43}$/);
    expect(token).not.toHaveProperty("tokenHash");
    expect(token.allowedOrigins).toEqual([ORIGIN]);

    const stored = await AssistantToken.findOne({ organizationId: a.org._id }).select("+tokenHash").lean();
    expect(stored?.tokenHash).toBe(hashAssistantToken(rawToken));
    expect(JSON.stringify(stored)).not.toContain(rawToken);

    const listed = await a.r.assistantTokens.find();
    expect(listed[0]).not.toHaveProperty("tokenHash");
  });

  it("resolves to the issuing tenant's context", async () => {
    const a = await makeTenant("org-a");
    await makeTenant("org-b");
    const { rawToken } = await createAssistantToken(a.ctx, { name: "Website", allowedOrigins: [ORIGIN] });

    const res = await resolveAssistantToken(rawToken, ORIGIN);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.ctx.organizationId.toString()).toBe(a.org._id.toString());
      expect(res.ctx.principal.type).toBe("assistantToken");
    }
  });

  it("rejects malformed, unknown, revoked, expired and wrong-origin tokens", async () => {
    const a = await makeTenant("org-a");
    const { token, rawToken } = await createAssistantToken(a.ctx, { name: "Website", allowedOrigins: [ORIGIN] });

    expect(await resolveAssistantToken("nope", ORIGIN)).toEqual({ ok: false, reason: "malformed" });
    expect(await resolveAssistantToken("ka_live_" + "A".repeat(43), ORIGIN)).toEqual({ ok: false, reason: "not_found" });
    expect(await resolveAssistantToken(rawToken, "https://evil.example.com")).toEqual({ ok: false, reason: "origin_not_allowed" });
    expect(await resolveAssistantToken(rawToken, null)).toEqual({ ok: false, reason: "origin_not_allowed" });

    await a.r.assistantTokens.updateById(token._id, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await resolveAssistantToken(rawToken, ORIGIN)).toEqual({ ok: false, reason: "expired" });

    await a.r.assistantTokens.updateById(token._id, { $set: { revokedAt: new Date() } });
    expect(await resolveAssistantToken(rawToken, ORIGIN)).toEqual({ ok: false, reason: "revoked" });
  });

  it("stops working when the organization is suspended", async () => {
    const a = await makeTenant("org-a");
    const { rawToken } = await createAssistantToken(a.ctx, { name: "Website", allowedOrigins: [ORIGIN] });
    await Organization.updateOne({ _id: a.org._id }, { $set: { status: "suspended" } });
    expect(await resolveAssistantToken(rawToken, ORIGIN)).toEqual({ ok: false, reason: "org_inactive" });
  });

  it("cannot be scoped to another tenant's knowledge base", async () => {
    const a = await makeTenant("org-a");
    const b = await makeTenant("org-b");
    const bKb = await b.r.knowledgeBases.create(kbInput(b.ctx, "b"));
    await expect(
      createAssistantToken(a.ctx, { name: "x", allowedOrigins: [ORIGIN], knowledgeBaseIds: [bKb._id.toString()] }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("requires at least one valid http(s) origin", async () => {
    const a = await makeTenant("org-a");
    await expect(createAssistantToken(a.ctx, { name: "x", allowedOrigins: [] })).rejects.toThrow();
    await expect(createAssistantToken(a.ctx, { name: "x", allowedOrigins: ["javascript:alert(1)"] })).rejects.toThrow();
  });
});

describe("assistant token regeneration", () => {
  it("issues a working replacement and revokes the old token", async () => {
    const a = await makeTenant("org-a");
    const kb = await a.r.knowledgeBases.create(kbInput(a.ctx, "a"));
    const old = await createAssistantToken(a.ctx, {
      name: "Website",
      allowedOrigins: [ORIGIN, "https://other.example.com"],
      knowledgeBaseIds: [kb._id.toString()],
    });

    const res = await regenerateAssistantToken(a.ctx, old.token._id.toString());

    expect(res.replacedTokenId).toBe(old.token._id.toString());
    expect(res.rawToken).toMatch(/^ka_live_[A-Za-z0-9_-]{43}$/);
    expect(res.rawToken).not.toBe(old.rawToken);
    expect(res.token).not.toHaveProperty("tokenHash");
    expect(res.token).toMatchObject({ name: "Website", allowedOrigins: [ORIGIN, "https://other.example.com"] });
    expect(res.token.knowledgeBaseIds.map(String)).toEqual([kb._id.toString()]);

    expect(await resolveAssistantToken(old.rawToken, ORIGIN)).toEqual({ ok: false, reason: "revoked" });
    const fresh = await resolveAssistantToken(res.rawToken, ORIGIN);
    expect(fresh.ok).toBe(true);
    if (fresh.ok) {
      expect(fresh.ctx.organizationId.toString()).toBe(a.org._id.toString());
      expect(fresh.ctx.principal.knowledgeBaseIds.map(String)).toEqual([kb._id.toString()]);
    }

    // Only hashes are stored; the replacement's hash differs from the old one.
    const stored = await AssistantToken.find({ organizationId: a.org._id }).select("+tokenHash").lean();
    expect(stored).toHaveLength(2);
    expect(stored.map((t) => t.tokenHash).sort()).toEqual([hashAssistantToken(old.rawToken), hashAssistantToken(res.rawToken)].sort());
    expect(JSON.stringify(stored)).not.toContain(res.rawToken);
  });

  it("keeps a future expiry", async () => {
    const a = await makeTenant("org-a");
    const expiresAt = new Date(Date.now() + 86_400_000);
    const old = await createAssistantToken(a.ctx, { name: "Website", allowedOrigins: [ORIGIN], expiresAt: expiresAt.toISOString() });
    const res = await regenerateAssistantToken(a.ctx, old.token._id);
    expect(res.token.expiresAt?.getTime()).toBe(expiresAt.getTime());
  });

  it("returns 404 for another tenant's token or an unknown id", async () => {
    const a = await makeTenant("org-a");
    const b = await makeTenant("org-b");
    const bToken = await createAssistantToken(b.ctx, { name: "B", allowedOrigins: [ORIGIN] });

    await expect(regenerateAssistantToken(a.ctx, bToken.token._id.toString())).rejects.toMatchObject({ status: 404 });
    await expect(regenerateAssistantToken(a.ctx, "not-an-id")).rejects.toMatchObject({ status: 404 });
    // B's token is untouched.
    expect((await resolveAssistantToken(bToken.rawToken, ORIGIN)).ok).toBe(true);
    expect(await AssistantToken.countDocuments({ organizationId: a.org._id })).toBe(0);
  });

  it("refuses revoked and expired tokens with 409", async () => {
    const a = await makeTenant("org-a");
    const revoked = await createAssistantToken(a.ctx, { name: "Revoked", allowedOrigins: [ORIGIN] });
    await a.r.assistantTokens.updateById(revoked.token._id, { $set: { revokedAt: new Date() } });
    const expired = await createAssistantToken(a.ctx, { name: "Expired", allowedOrigins: [ORIGIN] });
    await a.r.assistantTokens.updateById(expired.token._id, { $set: { expiresAt: new Date(Date.now() - 1000) } });

    await expect(regenerateAssistantToken(a.ctx, revoked.token._id)).rejects.toMatchObject({ status: 409 });
    await expect(regenerateAssistantToken(a.ctx, expired.token._id)).rejects.toMatchObject({ status: 409 });
    expect(await a.r.assistantTokens.count()).toBe(2);
  });

  it("fails closed when a restricted knowledge base no longer exists", async () => {
    const a = await makeTenant("org-a");
    const kb = await a.r.knowledgeBases.create(kbInput(a.ctx, "a"));
    const old = await createAssistantToken(a.ctx, { name: "Website", allowedOrigins: [ORIGIN], knowledgeBaseIds: [kb._id.toString()] });
    await a.r.knowledgeBases.deleteById(kb._id);

    await expect(regenerateAssistantToken(a.ctx, old.token._id)).rejects.toMatchObject({ status: 400 });
    // The old token stays live; nothing was widened to "all knowledge bases".
    expect((await resolveAssistantToken(old.rawToken, ORIGIN)).ok).toBe(true);
    expect(await a.r.assistantTokens.count()).toBe(1);
  });

  it("allows only one replacement when two regenerations race", async () => {
    const a = await makeTenant("org-a");
    const old = await createAssistantToken(a.ctx, { name: "Website", allowedOrigins: [ORIGIN] });
    const results = await Promise.allSettled([
      regenerateAssistantToken(a.ctx, old.token._id),
      regenerateAssistantToken(a.ctx, old.token._id),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled");
    expect(ok).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { status: 409 } });
    expect(await a.r.assistantTokens.count({ revokedAt: null })).toBe(1);
  });
});
