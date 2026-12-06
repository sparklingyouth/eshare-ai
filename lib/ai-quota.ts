import { createHmac, randomUUID } from "node:crypto";
import type { AiUsage, UsageBlock } from "./conversation";

export const dailyLimit = 450;
export const personalLimit = 20;
export const minuteLimit = 5;
export const ipMinuteLimit = 20;
export type QuotaResult = "allowed" | "ip_limit" | UsageBlock;
export type QuotaDecision = { outcome: QuotaResult; usage: AiUsage };
export type Visitor = { id: string; ip?: string };
export interface QuotaStore {
  status(visitor: Visitor): Promise<AiUsage>;
  reserve(visitor: Visitor): Promise<QuotaDecision>;
  providerExhausted(): Promise<void>;
}

const pacific = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit",
});

export function pacificWindow(timestamp: number) {
  const day = pacific.format(timestamp);
  let before = Math.floor(timestamp / 1000);
  let after = before + 26 * 3600;
  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2);
    if (pacific.format(middle * 1000) === day) before = middle;
    else after = middle;
  }
  return { day, resetAt: after * 1000 };
}

// All day, personal and rolling-window reservations are made in one Redis script.
const quotaScript = [
  "local global = tonumber(redis.call('GET', KEYS[1]) or '0')",
  "local personal = tonumber(redis.call('GET', KEYS[2]) or '0')",
  "if redis.call('EXISTS', KEYS[5]) == 1 then return {'provider_limit', personal} end",
  "if global >= tonumber(ARGV[2]) then return {'daily_limit', personal} end",
  "if personal >= tonumber(ARGV[3]) then return {'personal_limit', personal} end",
  "local cutoff = tonumber(ARGV[6]) - 60000",
  "local first = redis.call('ZRANGEBYSCORE', KEYS[3], '(' .. cutoff, '+inf', 'WITHSCORES', 'LIMIT', 0, 1)",
  "local retry = (#first == 2 and tonumber(first[2]) or tonumber(ARGV[6])) + 60000",
  "local recent = redis.call('ZCOUNT', KEYS[3], '(' .. cutoff, '+inf')",
  "if recent >= tonumber(ARGV[4]) then return {'minute_limit', personal, retry} end",
  "if ARGV[1] == 'status' then return {'allowed', personal} end",
  "redis.call('ZREMRANGEBYSCORE', KEYS[3], '-inf', cutoff)",
  "if ARGV[8] == '1' then",
  "  redis.call('ZREMRANGEBYSCORE', KEYS[4], '-inf', cutoff)",
  "  if redis.call('ZCARD', KEYS[4]) >= tonumber(ARGV[5]) then return {'ip_limit', personal} end",
  "  redis.call('ZADD', KEYS[4], ARGV[6], ARGV[7])",
  "  redis.call('EXPIRE', KEYS[4], 65)",
  "end",
  "redis.call('ZADD', KEYS[3], ARGV[6], ARGV[7])",
  "redis.call('EXPIRE', KEYS[3], 65)",
  "redis.call('INCR', KEYS[1])",
  "redis.call('EXPIRE', KEYS[1], 172800)",
  "redis.call('INCR', KEYS[2])",
  "redis.call('EXPIRE', KEYS[2], 172800)",
  "if global + 1 >= tonumber(ARGV[2]) then return {'allowed', personal + 1, 'daily_limit'} end",
  "if personal + 1 >= tonumber(ARGV[3]) then return {'allowed', personal + 1, 'personal_limit'} end",
  "if recent + 1 >= tonumber(ARGV[4]) then return {'allowed', personal + 1, retry} end",
  "return {'allowed', personal + 1}",
].join("\n");

const outcomes = ["allowed", "minute_limit", "ip_limit", "personal_limit", "daily_limit", "provider_limit"];
const isBlock = (value: unknown): value is UsageBlock =>
  value === "personal_limit" || value === "daily_limit" || value === "provider_limit" || value === "minute_limit";

export function redisQuota(url: string, token: string, fetcher: typeof fetch = fetch, now = Date.now): QuotaStore {
  async function execute(command: (string | number)[]) {
    const response = await fetcher(url, {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(command), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) throw new Error("quota store unavailable");
    const payload = await response.json() as { result?: unknown; error?: unknown };
    if (payload.error || payload.result === undefined) throw new Error("quota store unavailable");
    return payload.result;
  }
  const root = "eshare:{gemini-free}:";
  async function read(visitor: Visitor, action: "status" | "reserve"): Promise<QuotaDecision> {
    const timestamp = now();
    const { day, resetAt } = pacificWindow(timestamp);
    const hash = (value: string) => createHmac("sha256", token).update(value).digest("hex");
    const user = hash("visitor:" + visitor.id);
    const ip = visitor.ip ? hash("ip:" + visitor.ip) : "disabled";
    const result = await execute(["EVAL", quotaScript, 5, root + "day:" + day, root + "visitor-day:" + day + ":" + user,
      root + "visitor-minute:" + user, root + "ip:" + ip, root + "exhausted:" + day,
      action, dailyLimit, personalLimit, minuteLimit, ipMinuteLimit, timestamp, randomUUID(), visitor.ip ? "1" : "0"]);
    if (!Array.isArray(result)) throw new Error("invalid quota response");
    const [outcome, count, after] = result;
    const retryAt = Number.isSafeInteger(after) && after > timestamp && after <= timestamp + 60_000 ? after as number : undefined;
    if (!outcomes.includes(outcome) || !Number.isInteger(count) || count < 0 || count > personalLimit ||
      (after !== undefined && (retryAt === undefined ? (!isBlock(after) || outcome !== "allowed") : outcome !== "allowed" && outcome !== "minute_limit")) ||
      (outcome === "minute_limit" && retryAt === undefined)) throw new Error("invalid quota response");
    const blocked = isBlock(outcome) ? outcome : isBlock(after) ? after : retryAt === undefined ? undefined : "minute_limit";
    return { outcome, usage: { remaining: personalLimit - count, limit: personalLimit, resetAt,
      ...(blocked ? { blocked } : {}), ...(retryAt === undefined ? {} : { retryAt }) } };
  }
  return {
    async status(visitor) { return (await read(visitor, "status")).usage; },
    reserve(visitor) { return read(visitor, "reserve"); },
    async providerExhausted() {
      await execute(["SET", root + "exhausted:" + pacific.format(now()), 1, "EX", 172800]);
    },
  };
}
