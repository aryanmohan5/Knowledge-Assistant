import { AssistantToken, KnowledgeBase, KnowledgeChunk, Organization, User } from "@/models";
import { tenantRepo } from "./repo";
import type { TenantContext } from "./types";

export type OrganizationUsage = {
  questionsAsked: number;
  questionsAnswered: number;
  questionsUnanswered: number;
};

/**
 * The caller's own Organization document. Every operation is pinned to
 * `{ _id: ctx.organizationId }`, so a tenant can read or update only itself.
 */
function ownOrganization(ctx: TenantContext) {
  const self = { _id: ctx.organizationId };
  return {
    async getUsage(): Promise<OrganizationUsage> {
      const org = await Organization.findOne(self, { usage: 1 }).lean().exec();
      const u = org?.usage;
      return {
        questionsAsked: u?.questionsAsked ?? 0,
        questionsAnswered: u?.questionsAnswered ?? 0,
        questionsUnanswered: u?.questionsUnanswered ?? 0,
      };
    },

    /** One atomic $inc: always `questionsAsked`, plus answered or unanswered. */
    async recordQuestion(outcome: { notFound: boolean }): Promise<void> {
      const bucket = outcome.notFound ? "usage.questionsUnanswered" : "usage.questionsAnswered";
      await Organization.updateOne(self, { $inc: { "usage.questionsAsked": 1, [bucket]: 1 } }).exec();
    },
  };
}

/** The entry point route handlers use for tenant data. */
export function repos(ctx: TenantContext) {
  return {
    organization: ownOrganization(ctx),
    users: tenantRepo(User, ctx),
    knowledgeBases: tenantRepo(KnowledgeBase, ctx),
    knowledgeChunks: tenantRepo(KnowledgeChunk, ctx),
    assistantTokens: tenantRepo(AssistantToken, ctx),
  };
}
