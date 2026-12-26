import "server-only";
import { repos, type OrganizationUsage } from "@/lib/tenant/repos";
import type { TenantContext } from "@/lib/tenant/types";

export type UsageSummary = OrganizationUsage & {
  /** Knowledge-base documents in the organization (any status). */
  documents: number;
  /** Assistant tokens that are neither revoked nor expired. */
  activeTokens: number;
};

/** Dashboard counters for the caller's own organization. */
export async function getUsageSummary(ctx: TenantContext): Promise<UsageSummary> {
  const r = repos(ctx);
  const now = new Date();
  const [usage, documents, activeTokens] = await Promise.all([
    r.organization.getUsage(),
    r.knowledgeBases.count(),
    r.assistantTokens.count({ revokedAt: null, $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] }),
  ]);
  return { ...usage, documents, activeTokens };
}
