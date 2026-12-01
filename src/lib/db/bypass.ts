import { randomUUID } from "node:crypto";

const globalForBypass = globalThis as { __tenantBypassKey?: string };
const BYPASS_KEY = (globalForBypass.__tenantBypassKey ??= randomUUID());

export function systemBypass(reason: string) {
  return { tenantBypass: { key: BYPASS_KEY, reason } };
}

export function isValidBypass(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  return (value as { key?: string }).key === BYPASS_KEY;
}