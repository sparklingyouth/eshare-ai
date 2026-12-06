import { isIP } from "node:net";
import { redisQuota } from "../../../lib/ai-quota";
import { aiVisitor } from "../../../lib/ai-visitor";
import { geminiSettings, requestGemini } from "../../../lib/gemini";
import { queryText, type AiResult, type AiUsageResponse } from "../../../lib/conversation";

function reply(result: AiResult | AiUsageResponse, status = 200, cookie?: string) {
  const headers = new Headers({ "Cache-Control": "private, no-store", Vary: "Cookie" });
  if (cookie) headers.set("Set-Cookie", cookie);
  return Response.json(result, { status, headers });
}

const secureCookie = (request: Request) => process.env.VERCEL === "1" || new URL(request.url).protocol === "https:";

export async function GET(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return reply({ reason: "invalid" }, 403);
  const settings = geminiSettings();
  if ("reason" in settings) return reply(settings);
  const visitor = aiVisitor(request, settings.cookieSecret, secureCookie(request));
  try {
    const usage = await redisQuota(settings.redisUrl, settings.redisToken).status(visitor);
    return reply({ usage }, 200, visitor.cookie);
  } catch {
    return reply({ reason: "store" }, 503, visitor.cookie);
  }
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  const protocol = process.env.VERCEL === "1" ? "https:" : url.protocol;
  const origin = protocol + "//" + (request.headers.get("host") ?? url.host).toLowerCase();
  const site = request.headers.get("sec-fetch-site");
  if (request.headers.get("origin") !== origin || (site && site !== "same-origin")) return reply({ reason: "invalid" }, 403);
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "text/plain") return reply({ reason: "invalid" }, 415);
  if (!request.body || Number(request.headers.get("content-length")) > 4000) return reply({ reason: "invalid" }, 400);
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) { text += decoder.decode(); break; }
      bytes += value.length;
      if (bytes > 4000) {
        void reader.cancel().catch(() => {});
        return reply({ reason: "invalid" }, 400);
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    return reply({ reason: "invalid" }, 400);
  } finally {
    reader.releaseLock();
  }
  const query = queryText(text);
  if (!query) return reply({ reason: "invalid" }, 400);
  const settings = geminiSettings();
  if ("reason" in settings) return reply(settings);
  const visitor = aiVisitor(request, settings.cookieSecret, secureCookie(request));
  if (visitor.cookie) return reply({ reason: "identity" }, 200, visitor.cookie);
  const forwarded = process.env.VERCEL === "1" ? request.headers.get("x-vercel-forwarded-for") : null;
  const result = await requestGemini(query, { id: visitor.id, ip: forwarded && isIP(forwarded) ? forwarded : undefined });
  return reply(result, "reason" in result && ["ip_limit", "minute_limit", "personal_limit", "daily_limit", "provider_limit"].includes(result.reason) ? 429 : 200);
}
