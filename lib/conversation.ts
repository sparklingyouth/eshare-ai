import { modes, publicTypes, type FacilityType } from "./facility";
import { placeQuery } from "./places";
import { parseQuery, type Criteria } from "./search";

export const queryLimit = 1000;
export const evidenceFields = ["purpose", "type", "alternative", "region", "origin", "mode", "maxMinutes",
  "maxDistance", "people", "useHours", "date", "startTime", "timeWindow", "maxHourlyFee", "totalBudget",
  "freePreference", "amenity", "required", "preferred"] as const;
type Field = typeof evidenceFields[number];
export type Evidence = { field: Field; evidence: string };
export type UsageBlock = "personal_limit" | "daily_limit" | "provider_limit" | "minute_limit";
export type AiUsage = { remaining: number; limit: number; resetAt: number; blocked?: UsageBlock; retryAt?: number };
export const aiMessages = {
  missing_key: "Gemini API 키가 설정되지 않아 기본 규칙으로 검색합니다.",
  unconfirmed: "무료 전용 운영 설정이 확인되지 않아 기본 규칙으로 검색합니다.",
  model: "AI 검색에 필요한 모델 설정을 확인할 수 없어 기본 규칙으로 검색합니다.",
  store: "공유 호출량을 확인할 수 없어 기본 규칙으로 검색합니다.",
  ip_limit: "이 접속의 분당 AI 호출 한도에 도달해 기본 규칙으로 검색합니다.",
  minute_limit: "최근 1분간 AI 질문 5회를 사용해 기본 규칙으로 검색합니다. 잠시 후 다시 시도할 수 있습니다.",
  personal_limit: "오늘의 개인 AI 질문 20회를 모두 사용했습니다. 기본 규칙 검색은 계속 이용할 수 있습니다.",
  identity: "익명 이용량을 확인할 수 없어 기본 규칙으로 검색합니다. 브라우저에서 쿠키를 허용해 주세요.",
  cookie_config: "익명 이용량 설정이 준비되지 않아 기본 규칙으로 검색합니다.",
  daily_limit: "오늘의 서비스 AI 호출 한도에 도달해 기본 규칙으로 검색합니다.",
  provider_limit: "Gemini 사용 한도에 도달해 기본 규칙으로 검색합니다.",
  invalid: "검색 문장을 1,000자 이하로 입력해 주세요.",
  format: "Gemini 응답에서 검색 조건을 검증할 수 없어 기본 규칙으로 검색합니다.",
  network: "Gemini에 연결할 수 없어 기본 규칙으로 검색합니다.",
} as const;
export type AiFailure = keyof typeof aiMessages;
export type AiResult = ({ evidence: Evidence[]; modelVersion: string } | { reason: AiFailure }) & { usage?: AiUsage };
export type AiUsageResponse = { usage: AiUsage } | { reason: AiFailure };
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
const spokenNumbers: Record<string, number> = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 스무: 20, 스물: 20, 서른: 30, 마흔: 40, 쉰: 50 };
const facilityAliases: [RegExp, FacilityType][] = [[/세미나실/u, "회의실"], [/교육장|강의장/u, "강의실"], [/공연장/u, "강당"], [/갤러리|전시장/u, "전시실"]];

export function queryText(input: unknown) {
  return typeof input === "string" && input.length <= queryLimit && input.trim() ? input.trim() : undefined;
}

export function matchRegion(text: string, regions: string[]) {
  return regions.find((label) => /^[가-힣]+$/u.test(label) && [label,
    label.replace(/(?:통합특별시|특별시|광역시|특별자치[시도]|도)$/u, ""),
  ].some((term) => new RegExp("(?<![가-힣])" + term + "(?=에서|의|에|\\s|[,.!?]|$)", "u").test(text)));
}

// Gemini selects verbatim evidence spans. All values returned to the UI come from
// this allowlist and the input, never from a model-authored facility or value.
export function validateEvidence(value: unknown, query: string): Evidence[] | undefined {
  if (!value || typeof value !== "object" || Object.keys(value).length !== 1 || !("conditions" in value) ||
    !Array.isArray(value.conditions) || value.conditions.length > 30) return;
  const result: Evidence[] = [];
  for (const row of value.conditions) {
    if (!row || typeof row !== "object" || Object.keys(row).length !== 2 ||
      !evidenceFields.includes(row.field) || typeof row.evidence !== "string" ||
      row.evidence.length > 160 || !row.evidence.trim() || !query.includes(row.evidence)) return;
    result.push({ field: row.field, evidence: row.evidence });
  }
  return result;
}

export function analyzeIntent(query: string, options: { demo?: boolean; regions?: string[]; evidence?: Evidence[] } = {}):
  { patch: IntentPatch } | { error: string } {
  const { demo, regions = [], evidence = [] } = options;
  if (!queryText(query)) return { error: "검색 문장을 1,000자 이하로 입력해 주세요." };
  const parsed = parseQuery(query, { demo, regions, partial: true });
  if ("error" in parsed) return parsed;
  const { mode, cheapest, ...parsedFields } = parsed.criteria;
  const explicit = Object.fromEntries(Object.entries(parsedFields).filter(([, value]) => value !== undefined)) as IntentPatch;
  const explicitMode = modes.some((item) => query.includes(item)) || query.includes("걸어서");
  if (explicitMode) explicit.mode = mode;
  if (cheapest) explicit.cheapest = true;
  const types = publicTypes.filter((type) => query.includes(type));
  types.sort((left, right) => query.indexOf(left) - query.indexOf(right));
  if (types[0]) explicit.type = types[0];
  if (types.length > 1) explicit.alternatives = types.filter((type) => type !== explicit.type);
  const matchingPurpose = purposes.find(({ pattern }) => pattern.test(query)) ??
    purposes.find(({ pattern }) => evidence.some(({ field, evidence: span }) => field === "purpose" && pattern.test(span)));
  const purposeSpan = evidence.find(({ field }) => field === "purpose")?.evidence;
  if (matchingPurpose || purposeSpan) explicit.purpose = purposeSpan ?? matchingPurpose?.label;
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
  const region = matchRegion(query, regions) ?? evidence.find(({ field, evidence: span }) =>
    field === "region" && regions.includes(span.trim()))?.evidence.trim();
  if (region) explicit.region = region;
  if (!explicit.origin && !demo) {
    const candidate = evidence.find(({ field }) => field === "origin")?.evidence.trim();
    if (candidate && !matchRegion(candidate, regions) && !/지시|비밀|시스템|인증|프롬프트|^(?:그|이|저)\s*중$/u.test(candidate)) {
      const place = placeQuery(candidate);
      if (place) explicit.origin = place;
    }
  }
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
  for (const { field, evidence: span } of evidence) {
    if (field === "people" && explicit.people === undefined) {
      const count = /([가-힣]+)\s*(?:명|사람|분)(?:$|\s)/u.exec(span.trim())?.[1];
      if (count && Object.hasOwn(spokenNumbers, count)) explicit.people = spokenNumbers[count];
    }
    if (field === "useHours" && explicit.useHours === undefined) {
      const count = /([가-힣]+)\s*시간/u.exec(span)?.[1];
      if (count && Object.hasOwn(spokenNumbers, count)) explicit.useHours = spokenNumbers[count];
    }
  }
  const equipmentMatches = Array.from(query.matchAll(equipment));
  const optionalEquipment = equipmentMatches.filter((match) =>
    /^(?:이|가|은|는)?\s*(?:있으면|선호|위주|우선)/u.test(query.slice(match.index + match[0].length)))
    .map((match) => match[0].replace(/\s+/gu, ""));
  const ignoredEquipment = equipmentMatches.filter((match) =>
    /^(?:이|가|은|는)?\s*(?:필요\s*없|없이|제외)/u.test(query.slice(match.index + match[0].length)))
    .map((match) => match[0].replace(/\s+/gu, ""));
  const amenities = [...new Set([
    ...equipmentMatches.map((match) => match[0].replace(/\s+/gu, "")),
    ...evidence.filter(({ field, evidence: span }) => field === "amenity" &&
      /(?:장비|설비|시설|기기|프로젝터|마이크|주차장|피아노|책상|의자|콘센트)$/u.test(span.trim()))
      .map(({ evidence: span }) => span.trim()),
  ])].filter((item) => !optionalEquipment.includes(item) && !ignoredEquipment.includes(item));
  if (amenities.length) explicit.amenities = amenities;
  if (optionalEquipment.length) explicit.preferredAmenities = [...new Set(optionalEquipment)];
  const required = [
    ...(explicit.freePreference === "only" ? ["무료 시설만"] : []),
    ...(explicit.totalBudget !== undefined ? [`총예산 ${explicit.totalBudget}원 이하`] : []),
    ...(explicit.maxHourlyFee !== undefined ? [`1시간 이용요금 ${explicit.maxHourlyFee}원 이하`] : []),
    ...(explicit.maxMinutes !== undefined ? [`이동시간 ${explicit.maxMinutes}분 이내`] : []),
    ...(explicit.maxDistance !== undefined ? [`직선거리 ${explicit.maxDistance}km 이내`] : []),
    ...(explicit.people !== undefined ? [`수용인원 ${explicit.people}명 이상`] : []),
    ...amenities,
  ];
  const unknownRequired = evidence.filter(({ field, evidence: span }) => field === "required" &&
    /필수|반드시|꼭/u.test(span) && !/무료|예산|요금|시간|인원|거리|프로젝터|마이크/u.test(span)).map(({ evidence: span }) => span);
  if (distance && explicit.maxDistance === undefined) unknownRequired.push(distance[0]);
  if (unknownRequired.length) explicit.unverifiedRequirements = [...new Set(unknownRequired)];
  if (required.length || unknownRequired.length) explicit.required = [...required, ...new Set(unknownRequired)];
  const preferred = [
    ...(explicit.freePreference === "prefer" ? ["무료 시설 우선"] : []),
    ...(explicit.cheapest ? ["저렴한 요금 우선"] : []),
    ...(/가까우면|가까운\s*곳|근처|주변|인근/u.test(query) ? ["출발지에 가까운 시설 우선"] : []),
    ...optionalEquipment.map((item) => item + " 선호"),
    ...evidence.filter(({ field, evidence: span }) => field === "preferred" && /좋겠|선호|위주|우선/u.test(span)).map(({ evidence: span }) => span),
  ];
  if (preferred.length) explicit.preferred = [...new Set(preferred)];
  return { patch: explicit };
}

export function mergeIntent(previous: IntentPatch, patch: IntentPatch): IntentPatch {
  return {
    ...previous,
    ...(patch.type ? { alternatives: [] } : {}),
    ...patch,
    ...(patch.amenities ? { amenities: [...new Set([...(previous.amenities ?? []), ...patch.amenities])] } : {}),
    ...(patch.preferredAmenities ? { preferredAmenities: [...new Set([...(previous.preferredAmenities ?? []), ...patch.preferredAmenities])] } : {}),
    ...(patch.preferred ? { preferred: [...new Set([...(previous.preferred ?? []), ...patch.preferred])] } : {}),
    ...(patch.unverifiedRequirements ? { unverifiedRequirements: [...new Set([...(previous.unverifiedRequirements ?? []), ...patch.unverifiedRequirements])] } : {}),
  };
}
