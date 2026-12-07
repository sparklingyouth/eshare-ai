export type Coordinates = { latitude: number; longitude: number };
export type Place = { id: string; name: string; address: string; coordinates: Coordinates; source?: { label: string; url: string }; matchedAgency?: string };
export const originCategories = {
  rail: "주요 기차역",
  subway: "지하철역",
  government: "정부청사 및 중앙행정기관",
  cityHall: "시청 및 도청",
  terminal: "공항 및 버스터미널",
  public: "기타 주요 공공시설",
} as const;
export type OriginCategory = keyof typeof originCategories;
export type RegisteredOrigin = Place & { category: OriginCategory; aliases: string[] };
export const placeSearchKey = (value: string) => value.normalize("NFKC").toLocaleLowerCase("ko-KR").replace(/[\s()]/gu, "");
export type PlaceError = "invalid" | "timeout" | "network";
export type PlaceResponse = { places: Place[] } | { error: PlaceError };

export const placeMessages: Record<PlaceError, string> = {
  invalid: "장소명이나 주소를 2~100자로 입력해 주세요.",
  timeout: "장소 검색 응답이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.",
  network: "출발지 검색에 연결할 수 없습니다. 시설 목록은 계속 이용할 수 있습니다.",
};

export function placeQuery(value: string) {
  const query = value.normalize("NFKC").trim().replace(/[ \t]+/gu, " ");
  if (query.length < 2 || query.length > 100 || !/^[\p{L}\p{N} .,'’()·&-]+$/u.test(query)) return undefined;
  return query;
}

export function extractOrigin(text: string) {
  const clause = text.split(/[!?。]|[.](?=\s|$)/u)[0].trim();
  const match = /^(?:(?:출발지|기준\s*위치)\s*[:：]\s*)?(.+?)(?:에서부터|에서|으로부터|\s*기준(?:으로)?|\s*출발(?:해서)?|\s*근처|\s*주변|\s*인근)(?=\s|은|는|의|에|,|$)/u.exec(clause);
  if (match) {
    const name = match[1].trim().replace(/^(?:저는|제가)\s+/u, "");
    if (/^(?:(?:그|이|저)\s*중|(?:이전\s*)?(?:검색\s*)?(?:결과|목록|후보))$/u.test(name)) return undefined;
    return placeQuery(name);
  }
  const near = /^(.+?)(?:과|와)\s*가까/u.exec(clause);
  if (near) return placeQuery(near[1].trim());
  const station = /^([\p{L}\d ]+?역)(?=\s|,|$)/u.exec(clause);
  return station ? placeQuery(station[1]) : undefined;
}

export function addressRegion(address: string) {
  return address.split(" ")[0].replace(/^서울특별서$/u, "서울특별시");
}

export function validCoordinates(value?: Coordinates | null): value is Coordinates {
  return !!value && Number.isFinite(value.latitude) && Number.isFinite(value.longitude) &&
    value.latitude >= 33 && value.latitude <= 39 && value.longitude >= 124 && value.longitude <= 132;
}

export function straightDistance(from?: Coordinates, to?: Coordinates) {
  if (!validCoordinates(from) || !validCoordinates(to)) return undefined;
  const radians = Math.PI / 180;
  const a = Math.sin((to.latitude - from.latitude) * radians / 2) ** 2 +
    Math.cos(from.latitude * radians) * Math.cos(to.latitude * radians) *
    Math.sin((to.longitude - from.longitude) * radians / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
}
