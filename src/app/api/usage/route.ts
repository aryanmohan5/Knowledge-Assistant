import { NextResponse } from "next/server";
import { withApi } from "@/lib/http/handler";
import { getUsageSummary } from "@/lib/services/usage";
import { requireTenant } from "@/lib/tenant/context";

/** Question counters plus document and active-token counts for the caller's organization. */
export const GET = withApi(async () => {
  const ctx = await requireTenant();
  return NextResponse.json(await getUsageSummary(ctx), { headers: { "Cache-Control": "no-store" } });
});
