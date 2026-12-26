import { NextResponse } from "next/server";
import { withApi } from "@/lib/http/handler";
import { regenerateAssistantToken } from "@/lib/tenant/assistantToken";
import { requireRole, requireTenant } from "@/lib/tenant/context";

type Params = { params: Promise<{ id: string }> };

/**
 * Revokes the token and issues a replacement with the same name, origins and
 * knowledge-base restriction. The new raw token appears only in this response.
 */
export const POST = withApi<Params>(async (_req, { params }) => {
  const ctx = await requireTenant();
  requireRole(ctx, ["owner", "admin"]);
  const { token, rawToken, replacedTokenId } = await regenerateAssistantToken(ctx, (await params).id);
  return NextResponse.json({ token, rawToken, replacedTokenId }, { status: 201, headers: { "Cache-Control": "no-store" } });
});
