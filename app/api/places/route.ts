import { localPlaceProvider } from "../../../lib/place-provider";
import { placeQuery, type PlaceResponse } from "../../../lib/places";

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

function reply(body: PlaceResponse, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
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
  const query = await readQuery(request);
  if (!query) return reply({ error: "invalid" }, 400);
  try {
    return reply({ places: await localPlaceProvider.search(query) });
  } catch {
    return reply({ error: "network" }, 502);
  }
}
