import { publicTypes, type FacilityType } from "./facility";
import { parseQuery, type Criteria } from "./search";
import { budgetBoundary } from "./budget";

export const queryLimit = 1000;
export type IntentPatch = Partial<Criteria> & {
  purpose?: string; region?: string; alternatives?: FacilityType[]; inferredType?: boolean;
  required?: string[]; preferred?: string[];
};

const purposes: { pattern: RegExp; label: string; types: FacilityType[] }[] = [
  { pattern: /직원\s*교육|직무\s*교육|사내\s*교육|워크숍|교육\s*연수|강연/u, label: "교육", types: ["강의실", "회의실", "다목적실"] },
  { pattern: /대규모\s*행사|기념식|발대식|시상식|공연/u, label: "행사", types: ["강당", "다목적실"] },
  { pattern: /작품\s*전시|전시회|작품\s*발표전/u, label: "전시", types: ["전시실"] },
  { pattern: /소규모\s*토론|토론|회의(?:를|를\s*열|를\s*진행|할)|간담회/u, label: "회의·토론", types: ["회의실"] },
];
const equipment = /빔\s*프로젝터|프로젝터|화상\s*회의\s*장비|마이크|스피커|화이트보드|칠판|와이파이|wi-?fi|주차장|엘리베이터|냉난방/giu;
const dayPattern = /\d{4}[-./]\d{1,2}[-./]\d{1,2}|(?:\d{4}년\s*)?\d{1,2}월\s*\d{1,2}일|(?:다음\s*주\s*)?[월화수목금토일]요일|모레|내일|오늘/u;
const startPattern = /(?:오전|오후)\s*\d{1,2}시(?:\s*\d{1,2}분)?|(?:[01]?\d|2[0-3]):[0-5]\d|\d{1,2}시(?=\s*(?:부터|시작|에))/u;
const windowPattern = /평일|주말|저녁|아침|오전|오후/u;
const distancePattern = /(\d+(?:\.\d+)?)\s*(km|킬로미터|m|미터)\s*(?:이내|이하|반경|안)/iu;
const facilityAliases: [RegExp, FacilityType][] = [[/세미나실/u, "회의실"], [/교육장|강의장/u, "강의실"], [/공연장/u, "강당"], [/갤러리|전시장/u, "전시실"]];

export function queryText(input: unknown) {
  return typeof input === "string" && input.length <= queryLimit && input.trim() ? input.trim() : undefined;
}

export function matchRegion(text: string, regions: string[]) {
  return regions.find((label) => /^[가-힣]+$/u.test(label) && [label,
    label.replace(/(?:통합특별시|특별시|광역시|특별자치[시도]|도)$/u, ""),
  ].some((term) => new RegExp("(?<![가-힣])" + term + "(?=에서|의|에|\\s|[,.!?]|$)", "u").test(text)));
}

export function analyzeIntent(query: string, options: { demo?: boolean; regions?: string[] } = {}):
  { patch: IntentPatch } | { error: string } {
  const { demo, regions = [] } = options;
  if (!queryText(query)) return { error: "검색 문장을 1,000자 이하로 입력해 주세요." };
  const parsed = parseQuery(query, { demo, regions, partial: true });
  if ("error" in parsed) return parsed;
  const { cheapest, ...parsedFields } = parsed.criteria;
  const explicit = Object.fromEntries(Object.entries(parsedFields).filter(([, value]) => value !== undefined)) as IntentPatch;
  if (cheapest) explicit.cheapest = true;
  const types = publicTypes.filter((type) => query.includes(type));
  types.sort((left, right) => query.indexOf(left) - query.indexOf(right));
  if (types[0]) explicit.type = types[0];
  if (types.length > 1) explicit.alternatives = types.filter((type) => type !== explicit.type);
  const matchingPurpose = purposes.find(({ pattern }) => pattern.test(query));
  if (matchingPurpose) explicit.purpose = matchingPurpose.label;
  if (!explicit.type && matchingPurpose) {
    explicit.type = matchingPurpose.types[0];
    explicit.alternatives = matchingPurpose.types.slice(1);
    explicit.inferredType = true;
  } else if (explicit.type) {
    explicit.inferredType = false;
  } else {
    const alias = facilityAliases.find(([pattern]) => pattern.test(query));
    if (alias) {
      explicit.type = alias[1];
      explicit.inferredType = true;
    }
  }
  const region = matchRegion(query, regions);
  if (region) explicit.region = region;
  const date = query.match(dayPattern)?.[0];
  const start = query.match(startPattern)?.[0];
  const window = query.replace(start ?? "\0", "").match(windowPattern)?.[0];
  if (date) explicit.date = date;
  if (start) explicit.startTime = start;
  if (window) explicit.timeWindow = window;
  const distance = distancePattern.exec(query) ?? /반경\s*(\d+(?:\.\d+)?)\s*(km|킬로미터|m|미터)/iu.exec(query);
  if (distance && /직선\s*거리|직선|반경/u.test(query)) {
    const km = Number(distance[1]) / (/^(?:m|미터)$/iu.test(distance[2]) ? 1000 : 1);
    if (Number.isFinite(km) && km > 0) explicit.maxDistance = km;
  }
  const equipmentMatches = Array.from(query.matchAll(equipment));
  const optionalEquipment = equipmentMatches.filter((match) =>
    /^(?:이|가|은|는)?\s*(?:있으면|선호|위주|우선)/u.test(query.slice(match.index + match[0].length)))
    .map((match) => match[0].replace(/\s+/gu, ""));
  const ignoredEquipment = equipmentMatches.filter((match) =>
    /^(?:이|가|은|는)?\s*(?:필요\s*없|없이|제외)/u.test(query.slice(match.index + match[0].length)))
    .map((match) => match[0].replace(/\s+/gu, ""));
  const amenities = [...new Set(equipmentMatches.map((match) => match[0].replace(/\s+/gu, "")))]
    .filter((item) => !optionalEquipment.includes(item) && !ignoredEquipment.includes(item));
  if (amenities.length) explicit.amenities = amenities;
  if (optionalEquipment.length) explicit.preferredAmenities = [...new Set(optionalEquipment)];
  const required = [
    ...(explicit.freePreference === "only" ? ["무료 시설만"] : []),
    ...(explicit.totalBudget !== undefined ? [`총예산 ${budgetBoundary(explicit.totalBudget, explicit.totalBudgetExclusive)}`] : []),
    ...(explicit.maxHourlyFee !== undefined ? [`1시간 이용요금 ${budgetBoundary(explicit.maxHourlyFee, explicit.hourlyFeeExclusive)}`] : []),
    ...(explicit.maxDistance !== undefined ? [`직선거리 ${explicit.maxDistance}km 이내`] : []),
    ...(explicit.people !== undefined ? [`수용인원 ${explicit.people}명 이상`] : []),
    ...amenities,
  ];
  if (distance && explicit.maxDistance === undefined) {
    explicit.unverifiedRequirements = [distance[0]];
    required.push(distance[0]);
  }
  if (required.length) explicit.required = required;
  const preferred = [
    ...(explicit.freePreference === "prefer" ? ["무료 시설 우선"] : []),
    ...(explicit.cheapest ? ["저렴한 요금 우선"] : []),
    ...(/가까우면|가까운\s*곳|근처|주변|인근/u.test(query) ? ["출발지에 가까운 시설 우선"] : []),
    ...optionalEquipment.map((item) => item + " 선호"),
  ];
  if (preferred.length) explicit.preferred = [...new Set(preferred)];
  return { patch: explicit };
}

export function mergeIntent(previous: IntentPatch, patch: IntentPatch): IntentPatch {
  return {
    ...previous,
    ...(patch.type ? { alternatives: [] } : {}),
    ...(patch.totalBudget !== undefined ? { totalBudgetExclusive: patch.totalBudgetExclusive } : {}),
    ...(patch.maxHourlyFee !== undefined ? { hourlyFeeExclusive: patch.hourlyFeeExclusive } : {}),
    ...patch,
    ...(patch.amenities ? { amenities: [...new Set([...(previous.amenities ?? []), ...patch.amenities])] } : {}),
    ...(patch.preferredAmenities ? { preferredAmenities: [...new Set([...(previous.preferredAmenities ?? []), ...patch.preferredAmenities])] } : {}),
    ...(patch.preferred ? { preferred: [...new Set([...(previous.preferred ?? []), ...patch.preferred])] } : {}),
    ...(patch.unverifiedRequirements ? { unverifiedRequirements: [...new Set([...(previous.unverifiedRequirements ?? []), ...patch.unverifiedRequirements])] } : {}),
  };
}
