"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowDownUp, Building2, Clock3, Info, MapPin, Search, Sparkles, Users, Wallet } from "lucide-react";
import { facilities as demoFacilities } from "../lib/demo";
import { isFree, mapPosition, type Facility } from "../lib/facility";
import { placeMessages, placeQuery, validCoordinates, type Place, type PlaceError, type PlaceResponse } from "../lib/places";
import { analyzeSearch, examples, parseQuery, parseUseHours, recommend, unverifiedTravel, useHoursError, type Criteria, type Sort } from "../lib/search";
import KakaoMapPanel from "./kakao-map";

const initialCriteria: Criteria = { origin: "서울역", mode: "대중교통" };
const formatWon = (fee: number) => `${fee.toLocaleString("ko-KR")}원`;

const publicExamples = [
  examples[0],
  { label: "경기도 · 4시간 강당", query: "경기도에서 100명이 이용할 4시간 강당을 총 10만 원 이하로 찾아줘." },
  { label: "부산 · 무료 다목적실", query: "부산에서 무료 다목적실을 찾아줘." },
];
const source = "https://www.data.go.kr/data/15013117/standard.do";
const regionOf = (facility: Facility) => facility.area.split(" ")[0];
const formatMinutes = (minutes: number) => minutes % 60 ? `${minutes}분` : `${minutes / 60}시간`;

function feeLabel(facility: Facility, hourlyFee: number | undefined) {
  if (isFree(facility)) return "무료";
  if (facility.tariff?.kind === "paid") return `기본 ${formatMinutes(facility.tariff.baseMinutes)} ${formatWon(facility.tariff.baseFee)}`;
  return hourlyFee === undefined ? "요금 확인 필요" : formatWon(hourlyFee);
}

function FacilityDetails({ facility, today }: { facility: Facility; today: string }) {
  const details = facility.publicDetails;
  if (!details) return null;
  const tariff = facility.tariff;
  const stale = details.date && Date.parse(today) - Date.parse(details.date) > 180 * 86400000;
  return <details className="facility-details">
    <summary>운영 및 신청 정보</summary>
    <dl>
      <div><dt>평일 운영</dt><dd>{details.weekday ?? "확인 필요"}</dd></div>
      <div><dt>주말 운영</dt><dd>{details.weekend ?? "확인 필요"}</dd></div>
      <div><dt>휴관일</dt><dd>{details.closed ?? "확인 필요"}</dd></div>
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
  </details>;
}

export default function FacilitySearch({ publicFacilities, today }: { publicFacilities: Facility[] | null; today: string }) {
  const [demo, setDemo] = useState(false);
  return <SearchScreen key={String(demo)} facilities={demo ? demoFacilities : publicFacilities ?? []}
    demo={demo} available={demo || publicFacilities !== null} today={today} toggle={() => setDemo(!demo)} />;
}

function SearchScreen({ facilities, demo, available, today, toggle }: {
  facilities: Facility[]; demo: boolean; available: boolean; today: string; toggle: () => void;
}) {
  const [input, setInput] = useState("");
  const [criteria, setCriteria] = useState<Criteria>();
  const [error, setError] = useState("");
  const [free, setFree] = useState(false);
  const [sort, setSort] = useState<Sort>("time");
  const [duration, setDuration] = useState("");
  const [appliedChange, setAppliedChange] = useState("");
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const [selected, setSelected] = useState<number>();
  const [selection, setSelection] = useState(0);
  const [locationInput, setLocationInput] = useState("");
  const [lookup, setLookup] = useState<{ query: string; status: "loading" | "done"; result?: PlaceResponse; chosen?: Place }>();
  const pendingLookup = useRef<AbortController>(null);
  useEffect(() => () => pendingLookup.current?.abort(), []);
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
    ...(criteria ?? (demo ? initialCriteria : { mode: "대중교통" })),
    ...(!demo && lookup ? { origin: resolvedOrigin?.name ?? lookup.query, originCoordinates: resolvedOrigin?.coordinates } : {}),
    useHours,
  }), [criteria, demo, useHours, lookup, resolvedOrigin]);
  const missingBudgetDuration = activeCriteria.totalBudget !== undefined && useHours === undefined;
  const onlyFree = criteria?.freePreference === "only";
  const matches = useMemo(() => invalidDuration ? [] : recommend(scope, activeCriteria, free, sort), [scope, activeCriteria, free, sort, invalidDuration]);
  const travelPending = useMemo(() => !demo && !invalidDuration ? unverifiedTravel(scope, activeCriteria, free, sort) : [], [scope, activeCriteria, free, sort, demo, invalidDuration]);
  const diagnosis = useMemo(() => available && criteria && !matches.length && !invalidDuration && !missingBudgetDuration
    ? analyzeSearch(scope, activeCriteria, free)
    : undefined, [available, criteria, matches.length, invalidDuration, missingBudgetDuration, scope, activeCriteria, free]);
  const blockedConditions = diagnosis?.counts.filter(({ count }) => count === 0).map(({ label }) => label);
  const display = matches.length ? matches : travelPending;
  const visible = useMemo(() => display.slice(0, limit), [display, limit]);
  const mapFacilities = useMemo(() => visible.map(({ facility }) => facility), [visible]);
  const active = visible.find(({ facility }) => facility.id === selected) ?? visible[0];
  const mapEntries = visible.slice(0, 24).map((entry, index) => ({ entry, index }));
  const activeIndex = visible.findIndex(({ facility }) => facility.id === active?.facility.id);
  if (activeIndex >= 24 && active) mapEntries.push({ entry: active, index: activeIndex });
  const suggestedExamples = demo ? examples : publicExamples;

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
    setSelected(undefined);
    try {
      const response = await fetch("/api/places", {
        method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" }, body: query,
        signal: AbortSignal.any([controller.signal, timeout]), cache: "no-store",
      });
      const result = await response.json() as PlaceResponse;
      if (controller.signal.aborted) return;
      const places = "places" in result ? result.places.filter((place) => validCoordinates(place.coordinates)) : undefined;
      setLookup({ query, status: "done", result: places ? { places } : result, chosen: places?.length === 1 ? places[0] : undefined });
    } catch {
      if (!controller.signal.aborted) setLookup({ query, status: "done", result: { error: timeout.aborted ? "timeout" : "network" } });
    }
  }

  function search(query: string, example = false) {
    const result = parseQuery(query, { demo, regions });
    if ("error" in result) {
      setError(result.error);
      return;
    }
    if (!demo) {
      const requestedRegion = regions.find((label) => {
        const terms = [label, /(?:특별시|광역시|특별자치[시도]|도)$/u.test(label) ? label.replace(/(?:통합특별시|특별시|광역시|특별자치[시도]|도)$/u, "") : label];
        return terms.some((term) => new RegExp(`(?<![가-힣])${term}(?=에서|의|에|\\s|[,.]|$)`, "u").test(query));
      });
      setQueryRegion(requestedRegion ?? "");
      if (requestedRegion || example) setChosenRegion(undefined);
      if (result.criteria.origin) void lookupOrigin(result.criteria.origin);
      else {
        pendingLookup.current?.abort();
        setLookup(undefined);
        setLocationInput("");
      }
    }
    setError("");
    setCriteria(result.criteria);
    setAppliedChange("");
    setDuration(result.criteria.useHours?.toString() ?? "");
    setFree(false);
    setSort(result.criteria.cheapest ? "fee" : "time");
    setSelected(undefined);
    setLimit(12);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    search(input);
  }

  const conditions = criteria && [
    ["기준 위치", activeCriteria.origin ?? "미지정"],
    ["이동수단", activeCriteria.origin ? criteria.mode : "미지정"],
    ["이동시간", criteria.maxMinutes ? `${criteria.maxMinutes}분 이내` : "제한 없음"],
    ["시설 유형", criteria.type],
    ["수용인원", criteria.people ? `${criteria.people}명 이상` : "제한 없음"],
    ["희망 이용시간", useHours === undefined ? "미지정" : `${useHours}시간`],
    ["1시간 이용요금 상한", criteria.maxHourlyFee === undefined ? "제한 없음" : formatWon(criteria.maxHourlyFee)],
    ["총 이용예산", criteria.totalBudget === undefined ? "제한 없음" : formatWon(criteria.totalBudget)],
    ["무료 선호", free || onlyFree ? "무료만" : criteria.freePreference === "prefer" ? "무료 우선" : "선호 없음"],
  ];
  const placeOptions = lookup?.result && "places" in lookup.result ? lookup.result.places : undefined;
  const placeIssue: PlaceError | undefined = lookup?.result && "error" in lookup.result ? lookup.result.error : undefined;

  return (
    <>
      <header className="site-header">
        <div className="shell flex items-center justify-between gap-3">
          <a className="brand" href="/"><span className="brand-icon"><Building2 size={21} aria-hidden="true" /></span>공유누리 <span>AI</span></a>
          <span className="demo-badge">공모전 시제품</span>
        </div>
      </header>
      <main>
        <section className="hero" aria-labelledby="hero-title">
          <div className="shell hero-inner">
            <span className="hero-label"><Sparkles size={16} aria-hidden="true" /> 자연어 공공시설 검색</span>
            <h1 id="hero-title">말하면 찾아주는<br /><strong>나만의 공공자원</strong></h1>
            <p>필요한 시설과 이용 인원, 예산을 평소 말하듯 입력해 보세요.</p>
            <form className="search-box" onSubmit={submit} role="search">
              <label htmlFor="query" className="sr-only">공공시설 검색 조건</label>
              <textarea id="query" rows={2} maxLength={240} value={input}
                aria-invalid={Boolean(error)} aria-describedby={error ? "search-error" : "search-help"}
                placeholder={`예: ${suggestedExamples[0].query}`}
                onChange={(event) => { setInput(event.target.value); setError(""); }} />
              <div className="search-actions">
                <span id="search-help">{demo ? "서울역 · 용산역 · 시청역 기준" : "전국 시설 · 회의실, 강의실, 강당, 다목적실, 전시실"}</span>
                <button type="submit" className="primary"><Search size={18} aria-hidden="true" /> 시설 찾기</button>
              </div>
            </form>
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
            {demo ? <><strong>데모 모드</strong> · 시설, 요금, 이동시간 및 위치는 가상입니다.</> : <>
              <strong>공공데이터 CSV</strong> · <a href={source} target="_blank" rel="noopener noreferrer">전국공공시설개방정보표준데이터</a>를 이용합니다. 공유누리 공식 실시간 정보는 제공하지 않습니다.
            </>}
          </span><button type="button" className="source-switch" onClick={toggle}>{demo ? "공공데이터 보기" : "가상 데모 보기"}</button></aside>
          {!available && <p className="reservation-note" role="status">공공데이터 파일을 불러올 수 없습니다. README의 CSV 변환 절차를 확인하거나 가상 데모를 선택해 주세요.</p>}
          {conditions && <section className="conditions" aria-labelledby="conditions-title">
            <h2 id="conditions-title"><Sparkles size={19} aria-hidden="true" /> 검색 조건 분석</h2>
            <dl>{conditions.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          </section>}
          {!demo && <section className="conditions location-lookup" aria-labelledby="location-title">
            <h2 id="location-title"><MapPin size={18} aria-hidden="true" /> 기준 출발지</h2>
            <form onSubmit={(event) => { event.preventDefault(); void lookupOrigin(locationInput, true); }}>
              <label htmlFor="location-input" className="sr-only">출발 장소명 또는 도로명주소</label>
              <input id="location-input" placeholder="장소명 또는 도로명주소" value={locationInput} maxLength={100}
                aria-describedby="location-status" onChange={(event) => setLocationInput(event.target.value)} />
              <button type="submit" className="source-switch" disabled={lookup?.status === "loading"}>출발지 찾기</button>
            </form>
            <p id="location-status" role="status">{lookup?.status === "loading" ? "카카오에서 장소를 찾는 중입니다." :
              placeIssue ? placeMessages[placeIssue] : resolvedOrigin ? `${resolvedOrigin.name} · ${resolvedOrigin.address}` :
              placeOptions?.length === 0 ? "일치하는 장소가 없습니다. 지역을 포함한 장소명이나 도로명주소로 다시 검색해 주세요." :
              placeOptions?.length ? "검색된 장소 중 출발지를 선택해 주세요." :
              "검색 문장에 출발지를 포함하거나, 여기에서 주소나 시설 이름을 찾아 선택할 수 있습니다."}</p>
            {lookup && placeOptions && placeOptions.length > 1 && <ul className="place-options" aria-label="검색된 출발지">
              {placeOptions.map((place) => <li key={place.id}><button type="button"
                aria-pressed={resolvedOrigin?.id === place.id} onClick={() => { setLookup({ ...lookup, chosen: place }); setSelected(undefined); setLimit(12); }}>
                <strong>{place.name}</strong><span>{place.address}</span>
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
              {invalidDuration ? useHoursError : missingBudgetDuration ? "총 예산을 비교하려면 이용시간을 입력해 주세요." : "이용시간을 바꾸면 총 예상 이용요금과 추천 결과가 갱신됩니다."}
            </p>
          </div>
          <div className="results-layout">
            <section aria-labelledby="results-title">
              <div className="section-heading">
                <div>
                  <h2 id="results-title" ref={resultsHeading} tabIndex={-1}>{criteria ? (!demo && activeCriteria.origin && !resolvedOrigin ? "시설 검색 결과" : "추천 시설") : demo ? "데모 시설 둘러보기" : "전국 공공시설 둘러보기"}</h2>
                  <p role="status">{matches.length}개 시설{travelPending.length > 0 && ` · 이동시간 미검증 ${travelPending.length}곳`}</p>
                  {appliedChange && <p role="status">{appliedChange}</p>}
                </div>
                <div className="filters">
                  <label className="free-filter"><input type="checkbox" checked={free || onlyFree}
                    disabled={onlyFree} onChange={(event) => setFree(event.target.checked)} /> 무료만</label>
                  <label className="sort"><ArrowDownUp size={15} aria-hidden="true" /><span className="sr-only">추천 시설 정렬</span>
                    <select value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
                      <option value="time">{demo && activeCriteria.origin ? "이동시간순" : resolvedOrigin ? "직선거리순" : "기본순"}</option>
                      <option value="fee">{useHours === undefined ? "낮은 1시간 이용요금순" : "낮은 총 예상 요금순"}</option><option value="capacity">높은 수용인원순</option>
                    </select>
                  </label>
                </div>
              </div>
              <p className="reservation-note">예약 가능 여부는 이용 날짜와 시작 시간을 정한 뒤 시설에 확인해 주세요.</p>
              {diagnosis && <div className="empty diagnosis">
                <h3>모든 조건을 충족하는 시설이 없어요</h3>
                <p>{!demo && activeCriteria.maxMinutes !== undefined ? "교통 경로 API가 연결되지 않아 이동시간 조건을 확인할 수 없습니다." : blockedConditions?.length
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
                      {next === undefined ? <p>{!demo && key === "maxMinutes" ? "이동시간 완화 효과는 경로 데이터가 있어야 계산할 수 있습니다." : `${label}만 완화했을 때 확인되는 추가 시설은 0곳입니다.`}</p> : <>
                        <p>{label} {current} → {nextLabel} · {count}곳 추가</p>
                        <button type="button" onClick={() => {
                          setCriteria((current) => current && { ...current, [key]: next });
                          setAppliedChange(`${label} 상한을 ${nextLabel}(으)로 변경했습니다.`);
                          setSelected(undefined);
                          setLimit(12);
                          resultsHeading.current?.focus();
                        }}>{label} {nextLabel} 적용</button>
                      </>}
                    </li>
                  ))}</ul>
                </section>}
                {diagnosis.alternatives.length > 0 && <section>
                  <h4>참고용 대안</h4>
                  <p>미충족 조건이 적은 시설부터 표시합니다.</p>
                  <ul>{diagnosis.alternatives.map(({ facility, minutes, failures }) => (
                    <li key={facility.id}>
                      <strong>{facility.name}</strong>
                      <p>{facility.capacity === null ? "수용인원 확인 필요" : `${facility.capacity}명 수용`}{minutes !== undefined && ` · 약 ${minutes}분`} · {isFree(facility) ? "무료" : facility.tariff?.kind === "paid" ? "유료" : facility.fee === null ? "요금 확인 필요" : `시간당 ${formatWon(facility.fee)}`}</p>
                      <ul className="unmet" aria-label="충족하지 못한 조건">
                        {failures.map(({ key, detail }) => <li key={key}>{detail}</li>)}
                      </ul>
                    </li>
                  ))}</ul>
                </section>}
              </div>}
              {available && !criteria && matches.length === 0 && !invalidDuration && <div className="empty"><p>조건에 맞는 시설이 없어요.</p></div>}
              {!matches.length && travelPending.length > 0 && <div className="unverified-heading"><h3>이동시간 미검증 시설</h3><p>나머지 검색 조건을 충족한 후보입니다. 직선거리와 실제 이동 경로·소요시간은 다를 수 있습니다.</p></div>}
              <ol className="cards">
                {visible.map(({ facility, minutes, distance, hourlyFee, totalFee }, index) => (
                  <li key={facility.id} className={active?.facility.id === facility.id ? "card selected" : "card"}>
                    <div className="card-header">
                      <span className="marker-number" aria-hidden="true">{index + 1}</span>
                      <div><span className="category">{facility.type}</span><h3>{facility.name}</h3><p>{facility.area}</p></div>
                      {(demo ? mapPosition(facility) : validCoordinates(facility.coordinates)) && <button type="button" className="locate" onClick={() => selectFacility(facility.id)}
                        aria-pressed={active?.facility.id === facility.id} aria-label={`${facility.name} 위치도에서 선택`}><MapPin size={18} aria-hidden="true" /></button>}
                    </div>
                    <dl className="stats">
                      <div><dt><Users size={15} aria-hidden="true" /> 수용인원</dt><dd>{facility.capacity === null ? "확인 필요" : `${facility.capacity}명`}</dd></div>
                      <div><dt><Clock3 size={15} aria-hidden="true" /> {distance === undefined ? "이동시간" : "직선거리"}</dt><dd>
                        {distance !== undefined ? `${activeCriteria.origin}에서 ${distance.toFixed(1)}km` : minutes !== undefined ? `약 ${minutes}분` : activeCriteria.origin ? "미검증" : "출발지 미지정"}</dd></div>
                      <div><dt><Wallet size={15} aria-hidden="true" /> {demo ? "시간당 이용요금" : "이용요금 기준"}</dt><dd>{feeLabel(facility, hourlyFee)}</dd></div>
                      <div><dt>희망 이용시간</dt><dd>{useHours === undefined ? "미지정" : `${useHours}시간`}</dd></div>
                      <div><dt>총 예상 이용요금</dt><dd>{totalFee !== undefined ? formatWon(totalFee) :
                        isFree(facility) ? "무료" : useHours === undefined && (facility.tariff?.kind === "paid" || facility.fee !== null) ? "이용시간 입력 필요" : "요금 확인 필요"}</dd></div>
                    </dl>
                    <p className="recommendation"><strong>{matches.length ? "추천 이유" : "후보 정보"}</strong> {[
                      facility.capacity !== null && `${facility.capacity}명 수용`,
                      minutes !== undefined && `${activeCriteria.origin}에서 ${activeCriteria.mode} 약 ${minutes}분`,
                      isFree(facility) && "무료 이용",
                      !matches.length && "이동시간 미검증",
                      criteria?.freePreference === "prefer" && (facility.tariff?.kind === "paid" || (facility.fee ?? 0) > 0) && "유료 대안",
                      facility.maxUseHours !== undefined && `최대 ${facility.maxUseHours}시간 이용`,
                    ].filter(Boolean).join(" · ") || `${facility.type} 유형 일치`}</p>
                    <ul className="amenities" aria-label="부대시설">{[...new Set(facility.amenities)].map((item) => <li key={item}>{item}</li>)}</ul>
                    {!demo && <p className="facility-source">공공데이터포털 · 기준일 {facility.publicDetails?.date ?? "확인 필요"}{!validCoordinates(facility.coordinates) && " · 좌표 확인 필요"}</p>}
                    <FacilityDetails facility={facility} today={today} />
                  </li>
                ))}
              </ol>
              {visible.length < display.length && <button type="button" className="source-switch more-results" onClick={() => setLimit(limit + 12)}>시설 더 보기</button>}
            </section>
            <section className="map-panel" aria-labelledby="map-title">
              <div className="map-head"><h2 id="map-title"><MapPin size={20} aria-hidden="true" /> 시설 위치</h2><span>{demo ? "가상 위치도" : "카카오 지도"}</span></div>
              {!demo ? <KakaoMapPanel facilities={mapFacilities} origin={resolvedOrigin} selected={selected}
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
                {active ? <><strong>{active.facility.name}</strong><span>{active.facility.area}{active.minutes !== undefined && ` · ${activeCriteria.origin} 출발 약 ${active.minutes}분`}</span>
                  <span>{active.facility.capacity === null ? "수용인원 확인 필요" : `수용인원 ${active.facility.capacity}명`} · {active.totalFee === undefined ? feeLabel(active.facility, active.hourlyFee) : `총 예상 요금 ${formatWon(active.totalFee)}`}</span>
                  {!demo && validCoordinates(active.facility.coordinates) && <a href={`https://map.kakao.com/link/map/${encodeURIComponent(active.facility.name)},${active.facility.coordinates.latitude},${active.facility.coordinates.longitude}`} target="_blank" rel="noopener noreferrer">카카오맵에서 위치 확인 (새 창)</a>}
                </> : <span>{resolvedOrigin ? `출발지 · ${resolvedOrigin.name}` : "표시할 시설이 없습니다."}</span>}
              </div>
            </section>
          </div>
        </div>
      </main>
      <footer><div className="shell">공유누리 AI <span>공모전용 공공자원 검색 시제품</span></div></footer>
    </>
  );
}
