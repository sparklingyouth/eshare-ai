import { estimateFee, isFree, modes, origins, types, type Facility, type FacilityType, type Mode } from "./facility";
import { extractOrigin, straightDistance, type Coordinates } from "./places";
import { travelMinutes } from "./travel";

export type Criteria = {
  origin?: string;
  originCoordinates?: Coordinates;
  mode: Mode;
  maxMinutes?: number;
  maxDistance?: number;
  type?: FacilityType;
  people?: number;
  useHours?: number;
  maxHourlyFee?: number;
  totalBudget?: number;
  freePreference?: "prefer" | "only";
  cheapest?: boolean;
  amenities?: string[];
  preferredAmenities?: string[];
  date?: string;
  startTime?: string;
  timeWindow?: string;
  unverifiedRequirements?: string[];
};

export type Sort = "time" | "fee" | "capacity";

export const examples = [
  { label: "서울역 · 20명 · 4시간 회의실", query: "서울역에서 대중교통으로 20분 이내인 회의실을 찾아줘. 참석 인원은 20명이고, 회의는 4시간 진행할 예정이야. 무료인 곳 위주로 추천해 줘." },
  { label: "용산역 · 무료 체육시설", query: "용산역에서 도보 15분 이내인 무료 체육시설을 찾아줘." },
  { label: "시청역 · 30명 강의실", query: "시청역에서 도보 10분 이내인 30명 강의실을 찾아줘." },
];

export const useHoursError = "희망 이용시간을 0보다 큰 숫자로 입력해 주세요. 예: 4시간, 1.5시간";
const budgetError = "예산을 0원 이상의 금액으로 입력해 주세요. 예: 시간당 5,000원, 총 5만 원";

export function parseUseHours(value: string): number | undefined {
  const hours = Number(value);
  if (/^(?:\d+(?:\.\d+)?|\.\d+)$/u.test(value) && hours > 0 && Number.isSafeInteger(Math.ceil(hours))) {
    return hours;
  }
}

const hourlyPrefix = /(?:\d+\s*)?시간\s*당(?:\s*(?:최대|이용요금|요금))*\s*[:은는]?\s*/u;
const totalPrefix = /(?:총\s*(?:이용\s*예산|이용\s*요금|비용|예산|(?=[+-]?\s*[\d.,가-힣]*\s*(?:만|천)?\s*원))|예산)(?:\s*은|\s*이|\s*:)?\s*/u;

function readBudget(query: string, prefix: RegExp) {
  const label = prefix.exec(query);
  if (!label) return undefined;
  const amount = query.slice(label.index + label[0].length)
    .match(/^\s*(?:최대\s*)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(만|천)?\s*원/u);
  if (!amount) return NaN;
  const multiplier = amount[2] === "만" ? 10000 : amount[2] === "천" ? 1000 : 1;
  const won = Number(amount[1].replaceAll(",", "")) * multiplier;
  return Number.isSafeInteger(won) ? won : NaN;
}

export function parseQuery(input: string, { demo = false, regions = [], partial = false }: { demo?: boolean; regions?: string[]; partial?: boolean } = {}): { criteria: Criteria } | { error: string } {
  const query = input.trim();
  if (!query) return { error: "찾으려는 시설의 조건을 한 문장으로 입력해 주세요." };
  const place = extractOrigin(query);
  const region = regions.some((label) => label === place || label.replace(/(?:통합특별시|특별시|광역시|특별자치[시도]|도)$/u, "") === place);
  const origin = region ? undefined : place;
  if (demo && origin && !origins.some((value) => value === origin)) {
    return { error: "가상 데모에서는 서울역, 용산역, 시청역을 이용할 수 있습니다." };
  }
  const type = types.find((value) => query.includes(value));
  const mode = modes.find((value) => query.includes(value)) ?? (query.includes("걸어서") ? "도보" : "대중교통");
  const duration = query.match(/([+-]?[\d,.]+)\s*시간(?!\s*당)(?:\s*(\d+)\s*분)?/u);
  const hours = duration ? parseUseHours(duration[1]) : undefined;
  const extraMinutes = Number(duration?.[2] ?? 0);
  if ((duration && (hours === undefined || extraMinutes >= 60)) || (!duration && /(?:희망\s*)?이용\s*시간\s*[:은는]/u.test(query))) {
    return { error: useHoursError };
  }
  const useHours = hours === undefined ? undefined : hours + extraMinutes / 60;
  const travelQuery = (duration ? query.replace(duration[0], "") : query)
    .replace(/\d+\s*시\s*\d+\s*분/gu, "");
  const minutesMatch = travelQuery.match(/([+-]?[\d,.]+)\s*분(?![가-힣]*(?:이 참석|이 이용))/u);
  const peopleMatch = query.match(/([+-]?[\d,.]+)\s*(?:명|인)(?![가-힣]*용원)/u);
  const maxMinutes = minutesMatch ? Number(minutesMatch[1].replaceAll(",", "")) : undefined;
  const people = peopleMatch ? Number(peopleMatch[1].replaceAll(",", "")) : undefined;
  if ([maxMinutes, people].some((value) => value !== undefined && (!Number.isSafeInteger(value) || value <= 0))) {
    return { error: "이동시간과 인원은 1 이상의 정수로 입력해 주세요." };
  }
  if (maxMinutes !== undefined && !origin && !partial) {
    return { error: "이동시간 조건과 함께 출발 장소를 입력해 주세요. 예: 대전역에서 20분 이내" };
  }
  if (!type && !partial) return { error: "시설 유형을 알려 주세요. 회의실, 강의실, 강당, 다목적실, 전시실을 검색할 수 있어요." };
  const maxHourlyFee = readBudget(query, hourlyPrefix);
  const totalBudget = readBudget(query, totalPrefix);
  if (Number.isNaN(maxHourlyFee) || Number.isNaN(totalBudget)) return { error: budgetError };
  const preferFree = /무료[^.!?,。]*?(?:위주|우선|선호)/u.test(query);
  const onlyFree = /무료\s*(?:(?:인\s*)?(?:곳|시설)\s*)?만/u.test(query);
  const freePreference = onlyFree || (!preferFree && query.includes("무료")) ? "only" : preferFree ? "prefer" : undefined;
  const cheapest = /최대한\s*저렴|가장\s*저렴|최저가/u.test(query);
  return { criteria: { origin, mode, type, maxMinutes, people, useHours, maxHourlyFee, totalBudget, freePreference, cheapest } };
}

function quote(facility: Facility, criteria: Criteria) {
  return {
    facility,
    minutes: travelMinutes(facility, criteria.origin, criteria.mode),
    distance: straightDistance(criteria.originCoordinates, facility.coordinates),
    hourlyFee: estimateFee(facility, 1),
    totalFee: criteria.useHours === undefined ? undefined : estimateFee(facility, criteria.useHours),
  };
}

type Quote = ReturnType<typeof quote>;
type Limit = "maxMinutes" | "maxHourlyFee" | "totalBudget";
type CheckKey = Limit | "type" | "people" | "useHours" | "free" | "maxDistance" | "amenities" | "schedule" | "required";
type Failure = { detail: string; gap: number; required?: number };
type Check = { key: CheckKey; label: string; check: (entry: Quote) => Failure | undefined };

const won = (value: number) => `${value.toLocaleString("ko-KR")}원`;
const upperLimits = {
  maxMinutes: { label: "이동시간", actual: (entry: Quote) => entry.minutes, format: (value: number) => `${value}분`, unknown: "이동시간 확인 필요" },
  maxHourlyFee: { label: "1시간 이용요금 상한", actual: (entry: Quote) => entry.hourlyFee, format: won, unknown: "1시간 이용요금 확인 필요" },
  totalBudget: { label: "총 이용예산", actual: (entry: Quote) => entry.totalFee, format: won, unknown: "총 예상 이용요금 확인 필요" },
} satisfies Record<Limit, { label: string; actual: (entry: Quote) => number | undefined; format: (value: number) => string; unknown: string }>;

const limitKeys: Limit[] = ["maxMinutes", "maxHourlyFee", "totalBudget"];
const amenityText = (value: string) => value.toLowerCase().replace(/[^가-힣a-z0-9]/gu, "").replace(/빔프로젝터/gu, "프로젝터");
const hasAmenity = (facility: Facility, item: string) => facility.amenities.some((value) => amenityText(value).includes(amenityText(item)));

function checksFor(criteria: Criteria, freeOnly: boolean): Check[] {
  const { type, people, useHours } = criteria;
  const checks: Check[] = [];
  if (type) {
    checks.push({ key: "type", label: `시설 유형 · ${type}`, check: ({ facility }) =>
      facility.type !== type ? { detail: `시설 유형 ${facility.type}`, gap: 1 } : undefined });
  }
  if (criteria.maxDistance !== undefined) {
    const limit = criteria.maxDistance;
    checks.push({ key: "maxDistance", label: `직선거리 · ${limit}km 이내`, check: ({ distance }) =>
      distance === undefined ? { detail: "출발지 또는 시설 좌표 확인 필요", gap: Infinity } :
      distance > limit ? { detail: `직선거리 약 ${distance.toFixed(2)}km`, gap: (distance - limit) / Math.max(1, limit) } : undefined });
  }
  if (criteria.amenities?.length) {
    const requested = criteria.amenities;
    checks.push({ key: "amenities", label: `부대시설 · ${requested.join(", ")}`, check: ({ facility }) => {
      const missing = requested.filter((item) => !hasAmenity(facility, item));
      return missing.length ? { detail: `부대시설 확인 필요 · ${missing.join(", ")}`, gap: missing.length } : undefined;
    } });
  }
  if (criteria.date || criteria.startTime || criteria.timeWindow) {
    checks.push({ key: "schedule", label: "희망 일정", check: () =>
      ({ detail: "희망 일정의 운영·예약 가능 여부 확인 필요", gap: Infinity }) });
  }
  if (criteria.unverifiedRequirements?.length) {
    checks.push({ key: "required", label: "추가 필수 조건", check: () =>
      ({ detail: `시설에 확인 필요 · ${criteria.unverifiedRequirements?.join(", ")}`, gap: Infinity }) });
  }
  for (const key of limitKeys) {
    const limit = criteria[key];
    if (limit === undefined) continue;
    const { label, actual, format, unknown } = upperLimits[key];
    checks.push({ key, label: `${label} · ${format(limit)} 이내`, check: (entry) => {
      const value = actual(entry);
      if (value === undefined) return { detail: unknown, gap: Infinity };
      if (value > limit) return {
        detail: `${label} ${format(value)} · 기준보다 ${format(value - limit)} 초과`,
        gap: (value - limit) / Math.max(1, limit),
        required: value,
      };
    } });
  }
  if (people !== undefined) {
    checks.push({ key: "people", label: `수용인원 · ${people}명 이상`, check: ({ facility }) =>
      facility.capacity === null ? { detail: "수용인원 확인 필요", gap: Infinity } :
      facility.capacity < people ? { detail: `수용인원 ${facility.capacity}명 · ${people - facility.capacity}명 부족`, gap: (people - facility.capacity) / people } : undefined });
  }
  if (useHours !== undefined) {
    checks.push({ key: "useHours", label: `희망 이용시간 · ${useHours}시간`, check: ({ facility }) => {
      const max = facility.maxUseHours;
      if (max !== undefined && max < useHours) return {
        detail: `최대 ${max}시간 이용 · 희망 이용시간 ${useHours}시간`, gap: (useHours - max) / useHours,
      };
    } });
  }
  if (freeOnly || criteria.freePreference === "only") {
    checks.push({ key: "free", label: "무료 시설만", check: ({ facility }) =>
      isFree(facility) ? undefined : {
        detail: facility.tariff?.kind === "paid" || facility.fee !== null ? "무료 조건 미충족 · 유료 시설" : "무료 여부 확인 필요",
        gap: facility.tariff?.kind === "paid" || facility.fee !== null ? 1 : Infinity,
      } });
  }
  return checks;
}

export function analyzeSearch(facilities: readonly Facility[], criteria: Criteria, freeOnly: boolean) {
  const checks = checksFor(criteria, freeOnly);
  const entries = facilities.map((facility) => {
    const entry = quote(facility, criteria);
    const failures = checks.flatMap(({ key, check }) => {
      const failure = check(entry);
      return failure ? [{ key, ...failure }] : [];
    });
    return { ...entry, failures };
  });
  const sameType = entries.filter(({ failures }) => !failures.some(({ key }) => key === "type"));
  let remaining = entries;
  const counts = checks.map(({ key, label }) => {
    remaining = remaining.filter(({ failures }) => !failures.some((failure) => failure.key === key));
    return {
      key, label, remaining: remaining.length,
      count: (key === "type" ? entries : sameType).filter(({ failures }) => !failures.some((failure) => failure.key === key)).length,
    };
  });
  const alternatives = sameType.filter(({ failures }) => failures.length > 0)
    .map((entry) => ({ ...entry, gap: entry.failures.reduce((sum, failure) => sum + failure.gap, 0) }))
    .sort((a, b) => a.failures.length - b.failures.length || a.gap - b.gap ||
      (a.minutes ?? a.distance ?? Infinity) - (b.minutes ?? b.distance ?? Infinity) || a.facility.id - b.facility.id);
  const relaxations = limitKeys.flatMap<{
    key: Limit; label: string; current: string; next?: number; nextLabel?: string; count: number;
  }>((key) => {
    const current = criteria[key];
    if (current === undefined) return [];
    const { label, format } = upperLimits[key];
    const amounts = alternatives.flatMap(({ failures }) => {
      const [failure] = failures;
      return failures.length === 1 && failure.key === key && failure.required !== undefined ? [failure.required] : [];
    });
    if (!amounts.length) return [{ key, label, current: format(current), next: undefined, nextLabel: undefined, count: 0 }];
    const next = Math.min(...amounts);
    return [{ key, label, current: format(current), next, nextLabel: format(next), count: amounts.filter((amount) => amount === next).length }];
  });
  return { counts, typeCount: sameType.length, alternatives: alternatives.slice(0, 3), relaxations };
}

export function recommend(
  facilities: readonly Facility[],
  criteria: Criteria,
  freeOnly: boolean,
  sort: Sort,
) {
  const onlyFree = freeOnly || criteria.freePreference === "only";
  const checks = checksFor(criteria, freeOnly);
  return facilities
    .map((facility) => quote(facility, criteria))
    .filter((entry) => checks.every(({ check }) => !check(entry)))
    .sort((a, b) => {
      const byTime = (a.minutes ?? a.distance ?? Infinity) - (b.minutes ?? b.distance ?? Infinity) || 0;
      const aFree = isFree(a.facility);
      const bFree = isFree(b.facility);
      if (aFree && bFree && (onlyFree || criteria.freePreference === "prefer" || sort === "fee")) return byTime;
      if (criteria.freePreference === "prefer" && aFree !== bFree) {
        return aFree ? -1 : 1;
      }
      if (sort === "time" && criteria.preferredAmenities?.length) {
        const items = criteria.preferredAmenities;
        const preferred = items.filter((item) => hasAmenity(b.facility, item)).length -
          items.filter((item) => hasAmenity(a.facility, item)).length;
        if (preferred) return preferred;
      }
      if (sort === "fee") {
        const aFee = (criteria.useHours === undefined ? a.hourlyFee : a.totalFee) ?? Infinity;
        const bFee = (criteria.useHours === undefined ? b.hourlyFee : b.totalFee) ?? Infinity;
        return aFee === bFee ? byTime : aFee - bFee;
      }
      if (sort === "capacity") return (b.facility.capacity ?? 0) - (a.facility.capacity ?? 0) || byTime;
      return byTime;
    });
}

export function unverifiedTravel(facilities: readonly Facility[], criteria: Criteria, freeOnly: boolean, sort: Sort) {
  if (criteria.maxMinutes === undefined) return [];
  return recommend(facilities, { ...criteria, maxMinutes: undefined }, freeOnly, sort)
    .filter(({ minutes }) => minutes === undefined);
}

export function referenceFacilities(facilities: readonly Facility[], criteria: Criteria, freeOnly: boolean, sort: Sort) {
  const { date, startTime, timeWindow, unverifiedRequirements } = criteria;
  if (!date && !startTime && !timeWindow && !unverifiedRequirements?.length) {
    return unverifiedTravel(facilities, criteria, freeOnly, sort);
  }
  const withoutSchedule = { ...criteria, date: undefined, startTime: undefined, timeWindow: undefined, unverifiedRequirements: undefined };
  return recommend(facilities, { ...withoutSchedule, maxMinutes: undefined }, freeOnly, sort).filter(({ minutes }) =>
    criteria.maxMinutes === undefined || minutes === undefined || minutes <= criteria.maxMinutes);
}

export function unverifiedBudget(facilities: readonly Facility[], criteria: Criteria, freeOnly: boolean) {
  if (criteria.maxHourlyFee === undefined && criteria.totalBudget === undefined) return [];
  const checks = checksFor(criteria, freeOnly);
  return facilities.flatMap((facility) => {
    const entry = quote(facility, criteria);
    const budgetChecks: string[] = [];
    let travelUnverified = false;
    for (const { key, check } of checks) {
      const failure = check(entry);
      if (!failure) continue;
      if (failure.required !== undefined) return [];
      if (key === "totalBudget" || key === "maxHourlyFee") budgetChecks.push(failure.detail);
      else if (key === "maxMinutes") travelUnverified = true;
      else return [];
    }
    return budgetChecks.length ? [{ ...entry, budgetChecks, travelUnverified }] : [];
  });
}
