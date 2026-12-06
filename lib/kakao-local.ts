import { placeQuery, validCoordinates, type Place, type PlaceResponse } from "./places";

const base = "https://dapi.kakao.com/v2/local/search/";
const looksLikeAddress = /(?:로|길|동|읍|면|리|가)\s+(?:산\s*)?\d+(?:-\d+)?(?:\s|$)/u;
type SearchKind = "address" | "keyword";

function normalizedPlaces(data: unknown, kind: SearchKind): Place[] | undefined {
  if (!data || typeof data !== "object" || !("documents" in data) || !Array.isArray(data.documents)) return;
  const seen = new Set<string>();
  return data.documents.flatMap((value: unknown) => {
    if (!value || typeof value !== "object") return [];
    const row = value as Record<string, unknown>;
    if (typeof row.x !== "string" || typeof row.y !== "string" || !row.x.trim() || !row.y.trim()) return [];
    const coordinates = { latitude: Number(row.y), longitude: Number(row.x) };
    if (!validCoordinates(coordinates)) return [];
    const name = kind === "address" ? row.address_name : row.place_name;
    const address = row.road_address_name || row.address_name;
    if (typeof name !== "string" || !name.trim()) return [];
    const id = kind + ":" + (typeof row.id === "string" && row.id ? row.id : JSON.stringify([name, address, row.x, row.y]));
    if (seen.has(id)) return [];
    seen.add(id);
    return [{ id, name: name.slice(0, 160), address: typeof address === "string" ? address.slice(0, 180) : "", coordinates }];
  }).slice(0, 8);
}

export function createPlaceLookup({
  fetcher = fetch, timeout = 4500, takeUpstream = () => true,
}: { fetcher?: typeof fetch; timeout?: number; takeUpstream?: () => boolean } = {}) {
  const inFlight = new Map<string, Promise<PlaceResponse>>();

  async function request(query: string, key: string): Promise<PlaceResponse> {
    const first = looksLikeAddress.test(query) ? "address" : "keyword";
    const endpoints: SearchKind[] = [first, first === "address" ? "keyword" : "address"];
    const signal = AbortSignal.timeout(timeout);
    try {
      for (const kind of endpoints) {
        if (!takeUpstream()) return { error: "limited" };
        const url = new URL(kind + ".json", base);
        url.searchParams.set("query", query);
        url.searchParams.set("size", "8");
        const response = await fetcher(url, {
          headers: { Authorization: "KakaoAK " + key }, signal, cache: "no-store", redirect: "error",
        });
        if (response.status === 401 || response.status === 403) return { error: "auth" };
        if (response.status === 429) return { error: "limited" };
        if (!response.ok) return { error: "network" };
        const places = normalizedPlaces(await response.json(), kind);
        if (!places) return { error: "network" };
        if (places.length) return { places };
      }
      return { places: [] };
    } catch {
      return { error: signal.aborted ? "timeout" : "network" };
    }
  }

  return async (value: string, key?: string): Promise<PlaceResponse> => {
    const query = placeQuery(value);
    if (!query) return { error: "invalid" };
    if (!key?.trim()) return { error: "unconfigured" };
    const existing = inFlight.get(query);
    if (existing) return existing;
    if (inFlight.size >= 12) return { error: "limited" };
    const pending = request(query, key.trim());
    inFlight.set(query, pending);
    try {
      return await pending;
    } finally {
      inFlight.delete(query);
    }
  };
}
