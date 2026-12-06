export type Coordinates = { latitude: number; longitude: number };
export type Place = { id: string; name: string; address: string; coordinates: Coordinates };
export type PlaceError = "invalid" | "unconfigured" | "auth" | "limited" | "timeout" | "network";
export type PlaceResponse = { places: Place[] } | { error: PlaceError };

export const placeMessages: Record<PlaceError, string> = {
  invalid: "장소명이나 도로명주소를 2~100자로 입력해 주세요.",
  unconfigured: "장소 검색 키가 설정되지 않았습니다. 시설 목록은 계속 이용할 수 있습니다.",
  auth: "카카오 장소 검색 인증에 실패했습니다. 서비스의 REST API 설정을 확인해 주세요.",
  limited: "장소 검색 사용량 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.",
  timeout: "장소 검색 응답이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.",
  network: "카카오 장소 검색에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.",
};

export function placeQuery(value: string) {
  const query = value.normalize("NFKC").trim().replace(/[ \t]+/gu, " ");
  if (query.length < 2 || query.length > 100 || !/^[\p{L}\p{N} .,'’()·&-]+$/u.test(query)) return undefined;
  return query;
}

export function extractOrigin(text: string) {
  const clause = text.split(/[!?。]|[.](?=\s|$)/u)[0].trim();
  const match = /^(?:(?:출발지|기준\s*위치)\s*[:：]\s*)?(.+?)(?:에서부터|에서|으로부터|(?:\s*기준으로|\s*근처|\s*주변|\s*인근))(?=\s|은|는|의|에|,|$)/u.exec(clause);
  if (match) return placeQuery(match[1].trim().replace(/^(?:저는|제가)\s+/u, ""));
  const station = /^([\p{L}\d ]+?역)(?=\s|,|$)/u.exec(clause);
  return station ? placeQuery(station[1]) : undefined;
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
