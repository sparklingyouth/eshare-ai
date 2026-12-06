import { isIP } from "node:net";
import { createPlaceLookup } from "../../../lib/kakao-local";
import { placeQuery, type PlaceResponse } from "../../../lib/places";

export const maxDuration = 10;
const visitors = new Map<string, number>();
let visitorWindow = 0;
let minuteWindow = 0;
let dayWindow = 0;
let minuteCalls = 0;
let dayCalls = 0;

function takeUpstream() {
  const now = Date.now();
  const minute = Math.floor(now / 60_000);
  const day = Math.floor((now + 9 * 3_600_000) / 86_400_000);
  if (minuteWindow !== minute) { minuteWindow = minute; minuteCalls = 0; }
  if (dayWindow !== day) { dayWindow = day; dayCalls = 0; }
  if (minuteCalls >= 40 || dayCalls >= 800) return false;
  minuteCalls++;
  dayCalls++;
  return true;
}

function takeVisitor(request: Request) {
  const minute = Math.floor(Date.now() / 60_000);
  if (minute !== visitorWindow) {
    visitorWindow = minute;
    visitors.clear();
  }
  const forwarded = process.env.VERCEL === "1" ? request.headers.get("x-vercel-forwarded-for") : null;
  const visitor = forwarded && isIP(forwarded) ? forwarded : "shared";
  const count = visitors.get(visitor) ?? 0;
  if (count >= 8 || (count === 0 && visitors.size >= 512)) return false;
  visitors.set(visitor, count + 1);
  return true;
}

async function readQuery(request: Request) {
  if (!request.body || Number(request.headers.get("content-length")) > 512) return undefined;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return placeQuery(text + decoder.decode());
      bytes += value.length;
      if (bytes > 512) {
        void reader.cancel().catch(() => {});
        return undefined;
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    return undefined;
  } finally {
    reader.releaseLock();
  }
}

const lookup = createPlaceLookup({ takeUpstream });

function reply(body: PlaceResponse, status = 200) {
  return Response.json(body, { status, headers: {
    "Cache-Control": "no-store",
    ...(status === 429 ? { "Retry-After": "60" } : {}),
  } });
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  // Next can normalize request.url to localhost even when the browser used 127.0.0.1.
  const host = request.headers.get("host") ?? url.host;
  const protocol = process.env.VERCEL === "1" ? "https:" : url.protocol;
  const origin = protocol + "//" + host.toLowerCase();
  const site = request.headers.get("sec-fetch-site");
  if (request.headers.get("origin") !== origin || (site && site !== "same-origin")) return reply({ error: "invalid" }, 403);
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "text/plain") return reply({ error: "invalid" }, 415);
  if (!takeVisitor(request)) return reply({ error: "limited" }, 429);
  const query = await readQuery(request);
  if (!query) return reply({ error: "invalid" }, 400);
  const result = await lookup(query, process.env.KAKAO_REST_API_KEY);
  if ("places" in result) return reply(result);
  const status = { invalid: 400, unconfigured: 503, auth: 502, limited: 429, timeout: 504, network: 502 };
  return reply(result, status[result.error]);
}
