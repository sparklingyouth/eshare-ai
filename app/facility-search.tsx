"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";
import { ArrowDownUp, Building2, Info, MapPin, Search, Sparkles, Users, Wallet } from "lucide-react";
import { facilities as demoFacilities } from "../lib/demo";
import { analyzeIntent, mergeIntent, queryLimit, queryText, type IntentPatch } from "../lib/conversation";
import { budgetBoundary } from "../lib/budget";
import { feeQuote, isFree, mapPosition, publicTypes, type Facility, type FeeQuote } from "../lib/facility";
import { mapMarkers } from "../lib/map-model";
import { addressRegion, originCategories, placeMessages, placeQuery, placeSearchKey, validCoordinates, type Place, type PlaceError, type PlaceResponse, type RegisteredOrigin } from "../lib/places";
import { analyzeSearch, demoExamples, publicExamples, parseUseHours, recommend, referenceFacilities, unverifiedBudget, useHoursError, type Criteria, type Sort } from "../lib/search";
const LeafletMapPanel = dynamic(() => import("./leaflet-map"), {
  ssr: false,
  loading: () => <div className="map leaflet-status" role="status">지도를 불러오는 중입니다.</div>,
});

const formatWon = (fee: number) => `${fee.toLocaleString("ko-KR")}원`;

const source = "https://www.data.go.kr/data/15013117/standard.do";
const regionOf = (facility: Facility) => addressRegion(facility.area);
const formatMinutes = (minutes: number) => minutes % 60 ? `${minutes}분` : `${minutes / 60}시간`;

function feeLabel(facility: Facility, hourlyFee: number | undefined) {
  if (isFree(facility)) return "무료";
  if (facility.tariff?.kind === "paid") return `${formatMinutes(facility.tariff.baseMinutes)} ${formatWon(facility.tariff.baseFee)}`;
  return hourlyFee === undefined ? "요금 확인 필요" : formatWon(hourlyFee);
}

function feeDisplay(quote: FeeQuote) {
  switch (quote.status) {
    case "free": return { label: "총 이용요금", value: "무료" };
    case "calculated": return { label: "계산 가능한 예상 요금", value: formatWon(quote.amount) };
    case "reference": return { label: "참고용 추정 금액", value: formatWon(quote.amount) };
    case "unknown": return { label: "총 이용요금", value: quote.needsDuration ? "이용시간 입력 필요" : "요금 확인 필요" };
  }
}

function FeeSummary({ facility, useHours, quote }: { facility: Facility; useHours?: number; quote: FeeQuote }) {
  const tariff = facility.tariff;
  const base = tariff?.kind === "paid" ? `${formatMinutes(tariff.baseMinutes)} ${formatWon(tariff.baseFee)}` : null;
  let basis: string;
  if (quote.status === "free") basis = "시설 데이터에 무료로 등록되어 있습니다.";
  else if (quote.status === "reference" && base) {
    basis = `기본 ${base}을 희망 이용시간 ${useHours}시간에 비례 적용한 금액입니다.`;
  } else if (quote.status === "calculated" && tariff?.kind === "paid" && useHours !== undefined) {
    const overtime = useHours * 60 - tariff.baseMinutes;
    basis = overtime > 0 && tariff.extraMinutes !== undefined && tariff.extraFee !== undefined
      ? `기본 ${base} + 초과 ${formatMinutes(tariff.extraMinutes)}당 ${formatWon(tariff.extraFee)} × ${Math.round(overtime / tariff.extraMinutes)}회`
      : `희망 이용시간이 기본 이용시간 이내이므로 기본 이용요금 ${formatWon(tariff.baseFee)}을 적용했습니다.`;
  } else if (quote.status === "calculated" && facility.fee !== null) {
    basis = `시간당 ${formatWon(facility.fee)} × ${useHours}시간`;
  } else {
    basis = quote.status === "unknown" && quote.needsDuration
      ? "희망 이용시간을 입력하면 계산 가능한 요금을 확인할 수 있습니다."
      : "등록된 요금 조건만으로는 총액을 계산할 수 없습니다. 실제 이용요금은 시설에 확인해 주세요.";
  }
  return <div className="fee-basis">
    <p><strong>요금 계산 근거</strong> {basis}</p>
    {quote.status === "reference" && <p>초과요금 정보가 없어 실제 이용요금은 시설에 확인해야 합니다.</p>}
  </div>;
}

function FacilityDetails({ facility, today }: { facility: Facility; today: string }) {
  const details = facility.publicDetails;
  if (!details) return null;
  const tariff = facility.tariff;
  const stale = details.date && Date.parse(today) - Date.parse(details.date) > 180 * 86400000;
  return <div className="facility-details">
    <strong>이용 안내</strong>
    <dl className="operating-hours">
      <div><dt>평일 운영시간</dt><dd>{details.weekday ?? "확인 필요"}</dd></div>
      <div><dt>주말 운영시간</dt><dd>{details.weekend ?? "확인 필요"}</dd></div>
      <div><dt>휴관일</dt><dd>{details.closed?.split("+").join(" · ") ?? "확인 필요"}</dd></div>
    </dl>
    <details>
    <summary>신청 및 관리기관 정보</summary>
    <dl>
      <div><dt>신청방법</dt><dd>{details.application ?? "확인 필요"}</dd></div>
      <div><dt>관리기관</dt><dd>{details.agency ?? "확인 필요"}</dd></div>
      <div><dt>안내 전화</dt><dd>{details.phone ?? "확인 필요"}</dd></div>
      <div><dt>홈페이지</dt><dd>{details.website
        ? <a href={details.website} target="_blank" rel="noopener noreferrer">시설 홈페이지 (새 창)</a> : "확인 필요"}</dd></div>
      <div><dt>데이터 기준일</dt><dd>{details.date ?? "확인 필요"}</dd></div>
      <div><dt>위도 · 경도</dt><dd>{facility.coordinates
        ? `${facility.coordinates.latitude.toFixed(5)}, ${facility.coordinates.longitude.toFixed(5)}` : "확인 필요"}</dd></div>
      {tariff?.kind === "paid" && <div><dt>초과요금</dt><dd>{tariff.extraMinutes === undefined || tariff.extraFee === undefined
        ? "확인 필요" : `${formatMinutes(tariff.extraMinutes)}당 ${formatWon(tariff.extraFee)}`}</dd></div>}
    </dl>
    {(stale || !details.date) && <p>방문 전 관리기관에 최신 이용 정보를 확인해 주세요.</p>}
    </details>
  </div>;
}

function OriginDirectory({ origins, onSelect }: { origins: RegisteredOrigin[]; onSelect: (place: RegisteredOrigin) => void }) {
  const [filter, setFilter] = useState("");
  const [expanded, setExpanded] = useState(false);
  const key = placeSearchKey(filter);
  const matched = key ? origins.filter(({ name, address, aliases }) =>
    [name, address, ...aliases].some((text) => placeSearchKey(text).includes(key))) : origins;
  return <div className="origin-directory">
    <div className="origin-directory-controls">
      <label htmlFor="origin-filter">목록에서 장소 찾기</label>
      <input id="origin-filter" type="search" value={filter} onChange={(event) => setFilter(event.target.value)} />
      {!key && <button type="button" className="source-switch" aria-expanded={expanded} aria-controls="origin-groups"
        onClick={() => setExpanded(!expanded)}>{expanded ? "주요 장소만 보기" : `전체 목록 펼치기 (${origins.length}곳)`}</button>}
    </div>
    {!matched.length && <p role="status">목록에서 일치하는 장소를 찾지 못했습니다.</p>}
    <div id="origin-groups">
      {Object.entries(originCategories).map(([category, label]) => {
        const group = matched.filter((place) => place.category === category);
        if (!group.length) return null;
        const visible = expanded || key ? group : group.slice(0, 3);
        return <section key={category} aria-label={label}>
          <h3>{label}</h3>
          <ul className="place-options">
            {visible.map((place) => <li key={place.id}><button type="button" onClick={() => onSelect(place)}>
              <strong>{place.name}</strong><span>{place.address}</span>
            </button></li>)}
          </ul>
        </section>;
      })}
    </div>
  </div>;
}

export default function FacilitySearch({ publicFacilities, today, origins }: {
  publicFacilities: Facility[] | null; today: string; origins: RegisteredOrigin[];
}) {
  const [demo, setDemo] = useState(false);
  return <SearchScreen key={String(demo)} facilities={demo ? demoFacilities : publicFacilities ?? []}
    demo={demo} available={demo || publicFacilities !== null} today={today} origins={origins} toggle={() => setDemo(!demo)} />;
}

function SearchScreen({ facilities, demo, available, today, origins, toggle }: {
  facilities: Facility[]; demo: boolean; available: boolean; today: string; origins: RegisteredOrigin[]; toggle: () => void;
}) {
  const [input, setInput] = useState("");
  const [criteria, setCriteria] = useState<Criteria>();
  const [intent, setIntent] = useState<IntentPatch>({});
  const [followUp, setFollowUp] = useState("");
  const [turns, setTurns] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [free, setFree] = useState(false);
  const [sort, setSort] = useState<Sort>("recommended");
  const [duration, setDuration] = useState("");
  const [appliedChange, setAppliedChange] = useState("");
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const [selected, setSelected] = useState<number>();
  const [selection, setSelection] = useState(0);
  const [locationInput, setLocationInput] = useState("");
  const [lookup, setLookup] = useState<{ query: string; status: "loading" | "done"; result?: PlaceResponse; chosen?: Place }>();
  const [showOrigins, setShowOrigins] = useState(false);
  const pendingLookup = useRef<AbortController>(null);
  useEffect(() => () => { pendingLookup.current?.abort(); }, []);
  const selectFacility = useCallback((id: number) => {
    setSelected(id);
    setSelection((version) => version + 1);
  }, []);
  const [chosenRegion, setChosenRegion] = useState<string>();
  const [queryRegion, setQueryRegion] = useState("");
  const region = chosenRegion ?? queryRegion;
  const [limit, setLimit] = useState(12);
  const regions = useMemo(() => [...new Set(facilities.map(regionOf).filter((label) => /^[가-힣]+$/u.test(label)))].sort((a, b) => a.localeCompare(b, "ko")), [facilities]);
  const scope = useMemo(() => region ? facilities.filter((facility) => regionOf(facility) === region) : facilities, [facilities, region]);
  const useHours = parseUseHours(duration.trim());
  const invalidDuration = duration.trim() !== "" && useHours === undefined;
  const resolvedOrigin = demo ? undefined : lookup?.chosen;
  const activeCriteria = useMemo<Criteria>(() => ({
    ...criteria,
    ...(!demo && lookup ? { origin: resolvedOrigin?.name ?? lookup.query, originCoordinates: resolvedOrigin?.coordinates } : {}),
    useHours,
  }), [criteria, demo, useHours, lookup, resolvedOrigin]);
  const missingBudgetDuration = activeCriteria.totalBudget !== undefined && useHours === undefined;
  const onlyFree = criteria?.freePreference === "only";
  const matches = useMemo(() => invalidDuration ? [] : recommend(scope, activeCriteria, free, sort), [scope, activeCriteria, free, sort, invalidDuration]);
  const referencePending = useMemo(() => !demo && !invalidDuration ? referenceFacilities(scope, activeCriteria, free, sort) : [], [scope, activeCriteria, free, sort, demo, invalidDuration]);
  const budgetPending = useMemo(() => !invalidDuration ? unverifiedBudget(scope, activeCriteria, free) : [],
    [scope, activeCriteria, free, invalidDuration]);
  const diagnosis = useMemo(() => available && criteria && !matches.length && !invalidDuration && !missingBudgetDuration
    ? analyzeSearch(scope, activeCriteria, free)
    : undefined, [available, criteria, matches.length, invalidDuration, missingBudgetDuration, scope, activeCriteria, free]);
  const blockedConditions = diagnosis?.counts.filter(({ count }) => count === 0).map(({ label }) => label);
  const alternatives = diagnosis?.alternatives.filter(({ facility }) => !budgetPending.some((candidate) => candidate.facility.id === facility.id)) ?? [];
  const display = matches.length ? matches : referencePending;
  const visible = useMemo(() => display.slice(0, limit), [display, limit]);
  const mapFacilities = useMemo(() => mapMarkers(visible.map(({ facility }) => {
    const fee = feeDisplay(feeQuote(facility, useHours));
    return {
      id: facility.id, name: facility.name, address: facility.area, coordinates: facility.coordinates,
      details: facility.capacity === null ? "수용인원 확인 필요" : `수용인원 ${facility.capacity}명`,
      fee: `${fee.label} · ${fee.value}`,
    };
  })), [visible, useHours]);
  const active = visible.find(({ facility }) => facility.id === selected) ?? visible[0];
  const activeFee = active && feeDisplay(feeQuote(active.facility, useHours));
  const mapEntries = visible.slice(0, 24).map((entry, index) => ({ entry, index }));
  const activeIndex = visible.findIndex(({ facility }) => facility.id === active?.facility.id);
  if (activeIndex >= 24 && active) mapEntries.push({ entry: active, index: activeIndex });
  const suggestedExamples = demo ? demoExamples : publicExamples;

  function clearOrigin() {
    pendingLookup.current?.abort();
    setLookup(undefined);
    setLocationInput("");
    setCriteria((current) => current && { ...current, origin: undefined, originCoordinates: undefined });
    setIntent((current) => ({ ...current, origin: undefined, originCoordinates: undefined }));
    setSort((current) => current === "distance" ? "recommended" : current);
    setSelected(undefined);
    setLimit(12);
  }

  async function lookupOrigin(value: string, retry = false) {
    const query = placeQuery(value);
    if (!query) {
      pendingLookup.current?.abort();
      setLookup({ query: value.trim(), status: "done", result: { error: "invalid" } });
      return;
    }
    if (lookup?.query === query && (lookup.status === "loading" ||
      (!retry && lookup.result && "places" in lookup.result && lookup.result.places.length > 0))) return;
    pendingLookup.current?.abort();
    const controller = new AbortController();
    pendingLookup.current = controller;
    const timeout = AbortSignal.timeout(6500);
    setLocationInput(query);
    setLookup({ query, status: "loading" });
    setSort((current) => current === "distance" ? "recommended" : current);
    setSelected(undefined);
    try {
      const response = await fetch("/api/places", {
        method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" }, body: query,
        signal: AbortSignal.any([controller.signal, timeout]), cache: "no-store",
      });
      const result = await response.json() as PlaceResponse;
      if (controller.signal.aborted) return;
      const places = "places" in result ? result.places.filter((place) => validCoordinates(place.coordinates)) : undefined;
      const chosen = places?.length === 1 && !places[0].matchedAgency ? places[0] : undefined;
      setLookup({ query, status: "done", result: places ? { places } : result, chosen });
    } catch {
      if (!controller.signal.aborted) setLookup({ query, status: "done", result: { error: timeout.aborted ? "timeout" : "network" } });
    }
  }

  function applyIntent(next: IntentPatch, continuation: boolean, example = false) {
    if (!demo) {
      setQueryRegion(next.region ?? "");
      if ((!continuation && (next.region || example)) || (continuation && next.region !== intent.region)) setChosenRegion(undefined);
      if (next.origin) {
        if (!continuation || next.origin !== (lookup?.query ?? criteria?.origin)) void lookupOrigin(next.origin);
      }
      else {
        pendingLookup.current?.abort();
        setLookup(undefined);
        setLocationInput("");
        setSort((current) => current === "distance" ? "recommended" : current);
      }
    }
    setError("");
    setIntent(next);
    setCriteria(next);
    setAppliedChange("");
    setDuration(next.useHours?.toString() ?? "");
    if (!continuation) setFree(false);
    if (!continuation || next.cheapest !== intent.cheapest) setSort(next.cheapest ? "fee" : "recommended");
    setSelected(undefined);
    setLimit(12);
  }

  function search(inputText: string, example = false, continuation = false) {
    const query = queryText(inputText);
    if (!query) { setError("검색 문장을 1,000자 이하로 입력해 주세요."); return; }
    const basic = analyzeIntent(query, { demo, regions });
    if ("error" in basic) { setError(basic.error); return; }
    const { patch } = basic;
    if (!Object.keys(patch).length) { setError("변경할 조건을 알려 주세요. 예: 참석 인원을 30명으로 변경"); return; }
    const previous = continuation && criteria
      ? { ...intent, ...criteria, useHours, origin: lookup?.query || criteria.origin, region }
      : {};
    if (continuation && patch.freePreference) setFree(false);
    const next = mergeIntent(previous, patch);
    if (!next.type && next.totalBudget === undefined && next.maxHourlyFee === undefined) {
      setError("시설 유형이나 이용 목적을 알려 주세요. 예: 직원 교육 장소를 찾아줘."); return;
    }
    if (next.maxDistance !== undefined && !next.origin) {
      setError("직선거리 조건과 함께 출발 장소를 입력해 주세요.");
      return;
    }
    applyIntent(next, continuation, example);
    setTurns((current) => continuation ? [...current.slice(-19), query] : [query]);
    setFollowUp("");
  }

  function resetSearch() {
    pendingLookup.current?.abort();
    setCriteria(undefined);
    setIntent({});
    setInput("");
    setFollowUp("");
    setTurns([]);
    setError("");
    setLookup(undefined);
    setLocationInput("");
    setShowOrigins(false);
    setChosenRegion(undefined);
    setQueryRegion("");
    setDuration("");
    setFree(false);
    setSort("recommended");
    setSelected(undefined);
    setAppliedChange("");
    setLimit(12);
    document.getElementById("query")?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    search(input);
  }

  const conditions = criteria && [
    ["기준 출발지", resolvedOrigin?.name ?? (activeCriteria.origin && !demo ? activeCriteria.origin + " (좌표 미확정)" : activeCriteria.origin) ?? "미지정"],
    ...(!demo ? [["검색 지역", region || "전국"]] : []),
    ["시설 유형", criteria.type ?? "전체 시설"],
    ...(intent.purpose ? [["이용 목적", intent.purpose]] : []),
    ...(criteria.maxDistance !== undefined ? [["최대 직선거리", `${criteria.maxDistance}km`]] : []),
    ...(criteria.date || criteria.startTime || criteria.timeWindow ? [["희망 일정", [criteria.date, criteria.startTime, criteria.timeWindow].filter(Boolean).join(" · ")]] : []),
    ...(criteria.amenities?.length ? [["필수 부대시설", criteria.amenities.join(", ")]] : []),
    ...(criteria.unverifiedRequirements?.length ? [["추가 필수 조건", criteria.unverifiedRequirements.join(", ")]] : []),
    ...(intent.preferred?.length ? [["선호 조건", intent.preferred.filter((value) => value !== "무료 시설 우선" || criteria.freePreference === "prefer").join(" · ") || "선호 없음"]] : []),
    ["수용인원", criteria.people ? `${criteria.people}명 이상` : "제한 없음"],
    ["희망 이용시간", useHours === undefined ? "미지정" : `${useHours}시간`],
    ["1시간 이용요금 상한", criteria.maxHourlyFee === undefined ? "제한 없음" : budgetBoundary(criteria.maxHourlyFee, criteria.hourlyFeeExclusive)],
    ["총 이용예산", criteria.totalBudget === undefined ? "제한 없음" : budgetBoundary(criteria.totalBudget, criteria.totalBudgetExclusive)],
    ["무료 선호", free || onlyFree ? "무료만" : criteria.freePreference === "prefer" ? "무료 우선" : "선호 없음"],
  ];
  const placeOptions = lookup?.result && "places" in lookup.result ? lookup.result.places : undefined;
  const placeIssue: PlaceError | undefined = lookup?.result && "error" in lookup.result ? lookup.result.error : undefined;

  return (
    <>
      <header className="site-header">
        <div className="shell flex items-center justify-between gap-3">
          <a className="brand" href="/" aria-label="공유누리 메이트 홈"><span className="brand-icon"><Building2 size={21} aria-hidden="true" /></span>공유누리 <span lang="en">Mate</span></a>
          <span className="demo-badge">공모전 시제품</span>
        </div>
      </header>
      <main>
        <section className="hero" aria-labelledby="hero-title">
          <div className="shell hero-inner">
            <span className="hero-label"><Sparkles size={16} aria-hidden="true" /> 맞춤형 공공자원 검색 도우미</span>
            <h1 id="hero-title">말하면 찾아주는<br /><strong>나만의 공공자원</strong></h1>
            <p>위치부터 인원, 이용시간, 예산까지 원하는 조건에 맞는 공공시설을 찾아드립니다.</p>
            <form className="search-box" onSubmit={submit} role="search">
              <label htmlFor="query" className="sr-only">공공시설 검색 조건</label>
              <textarea id="query" rows={2} maxLength={queryLimit} value={input}
                aria-invalid={Boolean(error)} aria-describedby={error ? "search-error origin-help" : "search-help origin-help"}
                placeholder={`예: ${suggestedExamples[0].query}`}
                onChange={(event) => { setInput(event.target.value); setError(""); }} />
              <div className="search-actions">
                <span id="search-help">{demo ? "서울역 · 용산역 · 시청역 기준" : "전국 시설 · 회의실, 강의실, 강당, 다목적실, 전시실"}</span>
                <button type="submit" className="primary"><Search size={18} aria-hidden="true" /> 시설 찾기</button>
              </div>
            </form>
            <p id="origin-help" className="origin-help">{demo ? "가상 데모에서는 시설과 요금을 비교할 수 있습니다." : "출발지를 기준으로 검색하려면 서울역에서, 부산역에서와 같이 입력해 주세요. 지원 출발지 목록에서 검색 가능한 장소를 확인할 수 있습니다. 등록된 출발지 좌표에서 가까운 시설을 직선거리 기준으로 추천합니다."}</p>
            {error && <p className="error" id="search-error" role="alert">{error}</p>}
            <div className="examples">
              <span>예시 검색</span>
              {suggestedExamples.map(({ label, query }) => (
                <button key={label} type="button" onClick={() => { setInput(query); search(query, true); }}>{label}</button>
              ))}
            </div>
          </div>
        </section>
        <div className="shell workspace">
          <aside className="notice"><Info size={19} aria-hidden="true" /><span>
            {demo ? <><strong>데모 모드</strong> · 시설, 요금과 위치는 가상입니다.</> : <>
              <strong>공유누리 메이트 추천 데이터</strong> · 공공데이터포털의 <a href={source} target="_blank" rel="noopener noreferrer">전국공공시설개방정보표준데이터</a>를 활용합니다.
            </>}
          </span><button type="button" className="source-switch" onClick={toggle}>{demo ? "공공데이터 보기" : "가상 데모 보기"}</button></aside>
          {!available && <p className="reservation-note" role="status">공공시설 정보를 불러오지 못했습니다. 잠시 후 새로고침하거나 가상 데모를 둘러보세요.</p>}
          {conditions && <section className="conditions" aria-labelledby="conditions-title">
            <h2 id="conditions-title"><Sparkles size={19} aria-hidden="true" /> 검색 조건 분석</h2>
            <dl>{conditions.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            {intent.inferredType && <label className="inferred-type">이용 목적에서 추론한 시설 유형
              <select value={criteria?.type} onChange={(event) => {
                const type = publicTypes.find((value) => value === event.target.value);
                if (type) applyIntent({ ...intent, ...criteria, type, useHours, inferredType: false,
                  alternatives: (intent.alternatives ?? []).filter((value) => value !== type) }, true);
              }}>{publicTypes.map((type) => <option key={type}>{type}</option>)}</select>
            </label>}
            {!!intent.alternatives?.length && <div className="examples" aria-label="대체 시설 유형">
              {intent.alternatives.map((type) => <button key={type} type="button" onClick={() =>
                applyIntent({ ...intent, ...criteria, type, useHours, inferredType: false,
                  alternatives: [criteria?.type, ...intent.alternatives!].filter((value): value is NonNullable<Criteria["type"]> => !!value && value !== type) }, true)}>
                {type}로 변경
              </button>)}
            </div>}
            <div className="conversation">
              <ol aria-label="이번 검색의 질문">{turns.map((turn, index) => <li key={index}>{turn}</li>)}</ol>
              <form onSubmit={(event) => { event.preventDefault(); search(followUp, false, true); }}>
                <label htmlFor="follow-up">추가 질문</label>
                <input id="follow-up" maxLength={queryLimit} value={followUp} onChange={(event) => setFollowUp(event.target.value)} placeholder="예: 5만원 이내로 변경해 줘" />
                <button type="submit" className="source-switch">조건 변경</button>
                <button type="button" className="source-switch" onClick={resetSearch}>검색 초기화</button>
              </form>
            </div>
          </section>}
          {!demo && <section className="conditions location-lookup" aria-labelledby="location-title">
            <h2 id="location-title"><MapPin size={18} aria-hidden="true" /> 기준 출발지</h2>
            <form onSubmit={(event) => { event.preventDefault(); void lookupOrigin(locationInput, true); }}>
              <label htmlFor="location-input" className="sr-only">출발 장소명 또는 주소</label>
              <input id="location-input" placeholder="예: 행정안전부, 부산시청, 서울역" value={locationInput} maxLength={100}
                aria-describedby="location-status" onChange={(event) => setLocationInput(event.target.value)} />
              <button type="submit" className="source-switch" disabled={lookup?.status === "loading"}>출발지 찾기</button>
              <button type="button" className="source-switch" aria-expanded={showOrigins} aria-controls="supported-origins"
                onClick={() => setShowOrigins(!showOrigins)}>{showOrigins ? "지원 출발지 목록 닫기" : "지원 출발지 목록 보기"}</button>
              {lookup && <button type="button" className="source-switch" onClick={clearOrigin}>출발지 초기화</button>}
            </form>
            <p id="location-status" role="status">{lookup?.status === "loading" ? "등록 장소와 공개 시설에서 찾는 중입니다." :
              placeIssue ? placeMessages[placeIssue] : resolvedOrigin ? <>{resolvedOrigin.name} · {resolvedOrigin.address}{resolvedOrigin.source && <> · <a href={resolvedOrigin.source.url} target="_blank" rel="noopener noreferrer">{resolvedOrigin.source.label}</a></>}</> :
              placeOptions?.length === 0 ? "현재 지원하지 않는 출발지입니다. 지원 출발지 목록에서 다른 장소를 선택하거나 지역명으로 검색해 주세요." :
              placeOptions?.length ? "주소를 확인하고 출발지를 선택해 주세요. 검색 결과는 최대 20곳입니다." :
              "장소명이나 공개 시설 주소를 검색하거나 지원 출발지 목록에서 선택해 주세요."}</p>
            <div id="supported-origins" hidden={!showOrigins}>{showOrigins && <OriginDirectory origins={origins} onSelect={(place) => {
              pendingLookup.current?.abort();
              setLookup({ query: place.name, status: "done", chosen: place });
              setLocationInput(place.name);
              setSelected(undefined);
              setLimit(12);
              setShowOrigins(false);
              document.getElementById("location-input")?.focus();
            }} />}</div>
            {lookup && placeOptions && (placeOptions.length > 1 || placeOptions[0]?.matchedAgency) && <ul className="place-options" aria-label="검색된 출발지">
              {placeOptions.map((place) => <li key={place.id}><button type="button"
                aria-pressed={resolvedOrigin?.id === place.id} onClick={() => { setLookup({ ...lookup, chosen: place }); setSelected(undefined); setLimit(12); }}>
                <strong>{place.name}</strong><span>{place.address}</span>
                {place.matchedAgency && <span>{place.matchedAgency} 관리 개방시설</span>}
              </button></li>)}
            </ul>}
          </section>}
          <div className="usage">
            {!demo && <label>검색 지역 <select value={region} onChange={(event) => { setChosenRegion(event.target.value); setLimit(12); setSelected(undefined); }}>
              <option value="">전국</option>{regions.map((label) => <option key={label}>{label}</option>)}
            </select></label>}
            <label htmlFor="use-hours">희망 이용시간</label>
            <input id="use-hours" type="text" inputMode="decimal" placeholder="예: 4" value={duration}
              aria-invalid={invalidDuration} aria-describedby="duration-help"
              onChange={(event) => setDuration(event.target.value)} />
            <span>시간</span>
            <p id="duration-help" role={invalidDuration ? "alert" : undefined}>
              {invalidDuration ? useHoursError : missingBudgetDuration ? "유료 시설의 총요금을 예산과 비교하려면 이용시간을 입력해 주세요." : "이용시간을 바꾸면 총 예상 이용요금과 추천 결과가 갱신됩니다."}
            </p>
          </div>
          <div className="results-layout">
            <section aria-labelledby="results-title">
              <div className="section-heading">
                <div>
                  <h2 id="results-title" ref={resultsHeading} tabIndex={-1}>{criteria ? (!demo && activeCriteria.origin && !resolvedOrigin ? "시설 검색 결과" : "추천 시설") : demo ? "데모 시설 둘러보기" : "전국 공공시설 둘러보기"}</h2>
                  <p role="status">{matches.length}개 시설{referencePending.length > 0 && ` · 조건 미검증 ${referencePending.length}곳`}{budgetPending.length > 0 && ` · 예산 확인 필요 ${budgetPending.length}곳`}</p>
                  {appliedChange && <p role="status">{appliedChange}</p>}
                </div>
                <div className="filters">
                  <label className="free-filter"><input type="checkbox" checked={free || onlyFree}
                    disabled={onlyFree} onChange={(event) => setFree(event.target.checked)} /> 무료만</label>
                  <label className="sort"><ArrowDownUp size={15} aria-hidden="true" /><span className="sr-only">추천 시설 정렬</span>
                    <select value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
                      <option value="recommended">{resolvedOrigin ? "추천순" : "기본순"}</option>
                      {resolvedOrigin && <option value="distance">직선거리순</option>}
                      <option value="fee">{useHours === undefined ? "낮은 1시간 이용요금순" : "낮은 총 예상 요금순"}</option><option value="capacity">높은 수용인원순</option>
                    </select>
                  </label>
                </div>
              </div>
              <p className="reservation-note">예약 가능 여부는 이용 날짜와 시작 시간을 정한 뒤 시설에 확인해 주세요.</p>
              {diagnosis && <div className="empty diagnosis">
                <h3>{budgetPending.length ? "모든 조건을 충족한다고 확인된 시설이 없어요" : "모든 조건을 충족하는 시설이 없어요"}</h3>
                <p>{blockedConditions?.length
                  ? `충족하는 시설이 없는 조건 · ${blockedConditions.join(", ")}`
                  : "각 조건을 충족하는 시설은 있지만 모든 조건을 동시에 충족하는 시설은 없습니다."}</p>
                <p>같은 유형의 시설 {diagnosis.typeCount}곳을 조회했습니다. 개별 건수는 해당 조건만, 누적 건수는 위에서부터 조건을 차례로 적용한 결과입니다.</p>
                <dl className="diagnosis-counts">
                  {diagnosis.counts.map(({ key, label, count, remaining }) => <div key={key}><dt>{label}</dt><dd>개별 {count}곳 · 누적 {remaining}곳</dd></div>)}
                </dl>
                {diagnosis.relaxations.length > 0 && <section>
                  <h4>조건을 하나씩 완화하면</h4>
                  <p>나머지 조건과 수용인원은 유지합니다.</p>
                  <ul>{diagnosis.relaxations.map(({ key, label, current, next, nextLabel, count }) => (
                    <li key={key}>
                      {next === undefined ? <p>{`${label}만 완화했을 때 확인되는 추가 시설은 0곳입니다.`}</p> : <>
                        <p>{label} {current} → {nextLabel} · {count}곳 추가</p>
                        <button type="button" onClick={() => {
                          setCriteria((current) => current && {
                            ...current, [key]: next, [key === "totalBudget" ? "totalBudgetExclusive" : "hourlyFeeExclusive"]: false,
                          });
                          setAppliedChange(`${label} 상한을 ${nextLabel}(으)로 변경했습니다.`);
                          setSelected(undefined);
                          setLimit(12);
                          resultsHeading.current?.focus();
                        }}>{label} {nextLabel} 적용</button>
                      </>}
                    </li>
                  ))}</ul>
                </section>}
                {alternatives.length > 0 && <section>
                  <h4>참고용 대안</h4>
                  <p>미충족 조건이 적은 시설부터 표시합니다.</p>
                  <ul>{alternatives.map(({ facility, failures }) => (
                    <li key={facility.id}>
                      <strong>{facility.name}</strong>
                      <p>{facility.capacity === null ? "수용인원 확인 필요" : `${facility.capacity}명 수용`} · {isFree(facility) ? "무료" : facility.tariff?.kind === "paid" ? "유료" : facility.fee === null ? "요금 확인 필요" : `시간당 ${formatWon(facility.fee)}`}</p>
                      <ul className="unmet" aria-label="충족하지 못한 조건">
                        {failures.map(({ key, detail }) => <li key={key}>{detail}</li>)}
                      </ul>
                    </li>
                  ))}</ul>
                </section>}
              </div>}
              {available && !criteria && matches.length === 0 && !invalidDuration && <div className="empty"><p>조건에 맞는 시설이 없어요.</p></div>}
              {!matches.length && referencePending.length > 0 && <div className="unverified-heading"><h3>이용 조건 미검증 시설</h3>
                <p>희망 일정이나 추가 필수 조건은 시설에 확인해 주세요.</p></div>}
              <ol className="cards">
                {visible.map(({ facility, distance, hourlyFee }, index) => {
                  const quote = feeQuote(facility, useHours);
                  const fee = feeDisplay(quote);
                  return (
                  <li key={facility.id} className={active?.facility.id === facility.id ? "card selected" : "card"}>
                    <div className="card-header">
                      <span className="marker-number" aria-hidden="true">{index + 1}</span>
                      <div><span className="category">{facility.type}</span><h3>{facility.name}</h3><p>{facility.area}</p></div>
                      {(demo ? mapPosition(facility) : validCoordinates(facility.coordinates)) && <button type="button" className="locate" onClick={() => selectFacility(facility.id)}
                        aria-pressed={active?.facility.id === facility.id} aria-label={`${facility.name} 위치도에서 선택`}><MapPin size={18} aria-hidden="true" /></button>}
                    </div>
                    <dl className="stats">
                      <div><dt><Users size={15} aria-hidden="true" /> 수용인원</dt><dd>{facility.capacity === null ? "확인 필요" : `${facility.capacity}명`}</dd></div>
                      {!demo && <div><dt><MapPin size={15} aria-hidden="true" /> 직선거리</dt><dd>
                        {distance !== undefined ? distance.toFixed(1) + "km" : resolvedOrigin ? "시설 좌표 확인 필요" : "출발지 미설정"}</dd></div>}
                      <div><dt><Wallet size={15} aria-hidden="true" /> {demo ? "시간당 이용요금" : "기본 이용요금"}</dt><dd>{feeLabel(facility, hourlyFee)}</dd></div>
                      <div><dt>희망 이용시간</dt><dd>{useHours === undefined ? "미지정" : `${useHours}시간`}</dd></div>
                      <div><dt>{fee.label}</dt><dd>{fee.value}</dd></div>
                    </dl>
                    <FeeSummary facility={facility} useHours={useHours} quote={quote} />
                    <p className="recommendation"><strong>{matches.length ? "추천 이유" : "후보 정보"}</strong> {[
                      facility.capacity !== null && `${facility.capacity}명 수용`,
                      isFree(facility) && "무료 이용",
                      !matches.length && "이용 조건 미검증",
                      criteria?.freePreference === "prefer" && (facility.tariff?.kind === "paid" || (facility.fee ?? 0) > 0) && "유료 대안",
                      facility.maxUseHours !== undefined && `최대 ${facility.maxUseHours}시간 이용`,
                    ].filter(Boolean).join(" · ") || `${facility.type} 유형 일치`}</p>
                    <ul className="amenities" aria-label="부대시설">{[...new Set(facility.amenities)].map((item) => <li key={item}>{item}</li>)}</ul>
                    {!demo && <p className="facility-source">공공데이터포털 · 기준일 {facility.publicDetails?.date ?? "확인 필요"}{!validCoordinates(facility.coordinates) && " · 좌표 확인 필요"}</p>}
                    <FacilityDetails facility={facility} today={today} />
                  </li>
                ); })}
              </ol>
              {budgetPending.length > 0 && <section className="budget-pending" aria-labelledby="budget-pending-title">
                <div className="unverified-heading"><h3 id="budget-pending-title">예산 확인 필요 시설</h3>
                  <p>이용시간이 없거나 등록 요금이 불완전한 시설입니다. 참고용 추정 금액은 예산 충족 판정에 사용하지 않습니다.</p></div>
                <ul className="cards">{budgetPending.slice(0, limit).map(({ facility, hourlyFee, budgetChecks }) => {
                  const quote = feeQuote(facility, useHours);
                  const fee = feeDisplay(quote);
                  return <li className="card" key={facility.id}>
                    <h3>{facility.name}</h3>
                    <p className="facility-source">{facility.area} · {budgetChecks.join(" · ")}</p>
                    <dl className="stats">
                      <div><dt>기본 이용요금</dt><dd>{feeLabel(facility, hourlyFee)}</dd></div>
                      <div><dt>{fee.label}</dt><dd>{fee.value}</dd></div>
                    </dl>
                    <FeeSummary facility={facility} useHours={useHours} quote={quote} />
                    <FacilityDetails facility={facility} today={today} />
                  </li>;
                })}</ul>
              </section>}
              {(visible.length < display.length || budgetPending.length > limit) && <button type="button" className="source-switch more-results" onClick={() => setLimit(limit + 12)}>시설 더 보기</button>}
            </section>
            <section className="map-panel" aria-labelledby="map-title">
              <div className="map-head"><h2 id="map-title"><MapPin size={20} aria-hidden="true" /> 시설 위치</h2><span>{demo ? "가상 위치도" : "OpenStreetMap"}</span></div>
              {!demo ? <LeafletMapPanel facilities={mapFacilities} origin={resolvedOrigin} selected={selected}
                selection={selection} onSelect={selectFacility} /> : <div className="map">
                {demo && <><div className="map-grid" aria-hidden="true" />
                  <span className="map-label jung" aria-hidden="true">중구</span>
                  <span className="map-label yong" aria-hidden="true">용산구</span></>}
                {mapEntries.flatMap(({ entry: { facility }, index }) => {
                  const position = mapPosition(facility);
                  return position ? [<button key={facility.id} type="button" className="pin" aria-label={facility.name}
                    aria-pressed={active?.facility.id === facility.id}
                    style={{ left: `${position[0]}%`, top: `${position[1]}%` }}
                    onClick={() => selectFacility(facility.id)}>{index + 1}</button>] : [];
                })}
              </div>}
              <div className="map-caption" aria-live="polite">
                {active ? <><strong>{active.facility.name}</strong><span>{active.facility.area}{active.distance !== undefined && (" · 직선거리 " + active.distance.toFixed(1) + "km")}</span>
                  <span>{active.facility.capacity === null ? "수용인원 확인 필요" : `수용인원 ${active.facility.capacity}명`} · {activeFee?.label} {activeFee?.value}</span>
                  {!demo && validCoordinates(active.facility.coordinates) && <a href={`https://www.openstreetmap.org/?mlat=${active.facility.coordinates.latitude}&mlon=${active.facility.coordinates.longitude}#map=17/${active.facility.coordinates.latitude}/${active.facility.coordinates.longitude}`} target="_blank" rel="noopener noreferrer">OpenStreetMap에서 위치 확인 (새 창)</a>}
                </> : <span>{resolvedOrigin ? `출발지 · ${resolvedOrigin.name}` : "표시할 시설이 없습니다."}</span>}
              </div>
            </section>
          </div>
        </div>
      </main>
      <footer><div className="shell">
        공유누리 메이트 <span lang="en">eShare Mate</span><span>당신에게 꼭 맞는 공공자원 검색 파트너</span>
        <p className="mt-2 text-sm font-normal">본 서비스는 공유누리의 검색 편의성 개선을 위해 공개 공공데이터를 활용하여 개발한 공모전 시제품으로, 공유누리 공식 서비스와는 별개입니다.</p>
      </div></footer>
    </>
  );
}
