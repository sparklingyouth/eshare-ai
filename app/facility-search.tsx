"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";
import { ArrowDownUp, Building2, Clock3, Info, MapPin, Search, Sparkles, Users, Wallet } from "lucide-react";
import { facilities as demoFacilities } from "../lib/demo";
import { aiMessages, analyzeIntent, mergeIntent, queryLimit, queryText, type AiFailure, type AiResult, type AiUsage, type AiUsageResponse, type IntentPatch } from "../lib/conversation";
import { feeQuote, isFree, mapPosition, publicTypes, type Facility, type FeeQuote } from "../lib/facility";
import { mapMarkers } from "../lib/map-model";
import { placeMessages, placeQuery, validCoordinates, type Place, type PlaceError, type PlaceResponse } from "../lib/places";
import { analyzeSearch, examples, parseUseHours, recommend, referenceFacilities, unverifiedBudget, useHoursError, type Criteria, type Sort } from "../lib/search";
const LeafletMapPanel = dynamic(() => import("./leaflet-map"), {
  ssr: false,
  loading: () => <div className="map leaflet-status" role="status">지도를 불러오는 중입니다.</div>,
});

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

export default function FacilitySearch({ publicFacilities, today, aiUnavailable }: {
  publicFacilities: Facility[] | null; today: string; aiUnavailable?: AiFailure;
}) {
  const [demo, setDemo] = useState(false);
  return <SearchScreen key={String(demo)} facilities={demo ? demoFacilities : publicFacilities ?? []}
    demo={demo} available={demo || publicFacilities !== null} today={today} aiUnavailable={aiUnavailable} toggle={() => setDemo(!demo)} />;
}

function SearchScreen({ facilities, demo, available, today, aiUnavailable, toggle }: {
  facilities: Facility[]; demo: boolean; available: boolean; today: string; aiUnavailable?: AiFailure; toggle: () => void;
}) {
  const [input, setInput] = useState("");
  const [criteria, setCriteria] = useState<Criteria>();
  const [intent, setIntent] = useState<IntentPatch>({});
  const [followUp, setFollowUp] = useState("");
  const [turns, setTurns] = useState<string[]>([]);
  const [aiModelVersion, setAiModelVersion] = useState<string>();
  const [aiReason, setAiReason] = useState<AiFailure | undefined>(aiUnavailable);
  const [analyzing, setAnalyzing] = useState(false);
  const [usage, setUsage] = useState<AiUsage>();
  const [quotaError, setQuotaError] = useState<AiFailure>();
  const pendingAnalysis = useRef<AbortController>(null);
  const pendingQuota = useRef<AbortController>(null);
  const updateUsage = useCallback((next: AiUsage) => {
    setUsage((current) => {
      if (!current || next.resetAt > current.resetAt) return next;
      if (next.resetAt < current.resetAt) return current;
      const retained = current.blocked !== "minute_limit" || (current.retryAt ?? 0) > Date.now();
      const blocked = next.blocked ?? (retained ? current.blocked : undefined);
      return { ...next, remaining: Math.min(current.remaining, next.remaining), blocked,
        retryAt: blocked === "minute_limit" ? next.retryAt ?? current.retryAt : undefined };
    });
    setQuotaError(undefined);
  }, []);
  const refreshUsage = useCallback(async () => {
    if (demo || aiUnavailable || pendingQuota.current) return;
    const controller = new AbortController();
    pendingQuota.current = controller;
    try {
      const response = await fetch("/api/analyze", {
        cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(3500)]),
      });
      const result = await response.json() as AiUsageResponse;
      if (controller.signal.aborted) return;
      if ("usage" in result) updateUsage(result.usage);
      else setQuotaError(result.reason);
    } catch {
      if (!controller.signal.aborted) setQuotaError("store");
    } finally {
      if (pendingQuota.current === controller) pendingQuota.current = null;
    }
  }, [demo, aiUnavailable, updateUsage]);
  useEffect(() => {
    void refreshUsage();
    const onVisibility = () => { if (document.visibilityState === "visible") void refreshUsage(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => { document.removeEventListener("visibilitychange", onVisibility); pendingQuota.current?.abort(); pendingQuota.current = null; };
  }, [refreshUsage]);
  useEffect(() => {
    if (!usage) return;
    const refreshAt = Math.min(usage.resetAt, usage.retryAt ?? Infinity);
    const timer = setTimeout(() => { setUsage(undefined); void refreshUsage(); }, Math.max(100, refreshAt - Date.now() + 100));
    return () => clearTimeout(timer);
  }, [usage?.resetAt, refreshUsage, usage]);
  const blocked = aiUnavailable ?? quotaError ?? usage?.blocked;
  const canUseAi = !demo && !!usage && !blocked && usage.remaining > 0;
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
  useEffect(() => () => { pendingLookup.current?.abort(); pendingAnalysis.current?.abort(); }, []);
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
  const travelPending = useMemo(() => !demo && !invalidDuration ? referenceFacilities(scope, activeCriteria, free, sort) : [], [scope, activeCriteria, free, sort, demo, invalidDuration]);
  const needsScheduleCheck = Boolean(criteria?.date || criteria?.startTime || criteria?.timeWindow || criteria?.unverifiedRequirements?.length);
  const budgetPending = useMemo(() => !invalidDuration && !missingBudgetDuration ? unverifiedBudget(scope, activeCriteria, free) : [],
    [scope, activeCriteria, free, invalidDuration, missingBudgetDuration]);
  const diagnosis = useMemo(() => available && criteria && !matches.length && !invalidDuration && !missingBudgetDuration
    ? analyzeSearch(scope, activeCriteria, free)
    : undefined, [available, criteria, matches.length, invalidDuration, missingBudgetDuration, scope, activeCriteria, free]);
  const blockedConditions = diagnosis?.counts.filter(({ count }) => count === 0).map(({ label }) => label);
  const alternatives = diagnosis?.alternatives.filter(({ facility }) => !budgetPending.some((candidate) => candidate.facility.id === facility.id)) ?? [];
  const display = matches.length ? matches : travelPending;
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

  function applyIntent(next: IntentPatch, continuation: boolean, example = false) {
    if (!demo) {
      setQueryRegion(next.region ?? "");
      if ((!continuation && (next.region || example)) || (continuation && next.region !== intent.region)) setChosenRegion(undefined);
      if (next.origin) {
        if (!continuation || next.origin !== criteria?.origin) void lookupOrigin(next.origin);
      }
      else {
        pendingLookup.current?.abort();
        setLookup(undefined);
        setLocationInput("");
      }
    }
    setError("");
    setIntent(next);
    setCriteria({ ...next, mode: next.mode ?? "대중교통" });
    setAppliedChange("");
    setDuration(next.useHours?.toString() ?? "");
    if (!continuation) setFree(false);
    if (!continuation || next.cheapest !== intent.cheapest) setSort(next.cheapest ? "fee" : "time");
    setSelected(undefined);
    setLimit(12);
  }

  async function search(inputText: string, example = false, continuation = false, useAi = false) {
    if (pendingAnalysis.current) return;
    const query = queryText(inputText);
    if (!query) { setError("검색 문장을 1,000자 이하로 입력해 주세요."); return; }
    const basic = analyzeIntent(query, { demo, regions });
    if ("error" in basic) { setError(basic.error); return; }
    let patch = basic.patch;
    let reason = demo ? undefined : blocked;
    let modelVersion: string | undefined;
    if (useAi && canUseAi) {
      const controller = new AbortController();
      pendingAnalysis.current = controller;
      setAnalyzing(true);
      try {
        const response = await fetch("/api/analyze", {
          method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" }, body: query,
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(9000)]),
        });
        const analysis = await response.json() as AiResult;
        if (!controller.signal.aborted) {
          if (analysis.usage) updateUsage(analysis.usage);
          else if ("reason" in analysis && ["store", "identity", "cookie_config", "missing_key", "unconfirmed", "model"].includes(analysis.reason)) setQuotaError(analysis.reason);
        }
        if ("evidence" in analysis && analysis.modelVersion) {
          const result = analyzeIntent(query, { regions, evidence: analysis.evidence });
          if ("patch" in result) { patch = result.patch; modelVersion = analysis.modelVersion; }
          else reason = "format";
        } else reason = "reason" in analysis ? analysis.reason : "format";
      } catch {
        reason = "network";
        if (!controller.signal.aborted) setQuotaError("store");
      } finally {
        if (pendingAnalysis.current === controller) {
          pendingAnalysis.current = null;
          setAnalyzing(false);
        }
      }
      if (controller.signal.aborted) return;
    }
    if (!Object.keys(patch).length) { setError("변경할 조건을 알려 주세요. 예: 참석 인원을 30명으로 변경"); return; }
    const previous = continuation && criteria
      ? { ...intent, ...criteria, mode: intent.mode, useHours, origin: lookup?.query || criteria.origin, region }
      : {};
    if (continuation && patch.freePreference) setFree(false);
    const next = mergeIntent(previous, patch);
    if (!next.type) { setError("시설 유형이나 이용 목적을 알려 주세요. 예: 직원 교육 장소를 찾아줘."); return; }
    setAiModelVersion(modelVersion);
    setAiReason(reason);
    if ((next.maxMinutes !== undefined || next.maxDistance !== undefined) && !next.origin) {
      setError("이동시간이나 직선거리 조건과 함께 출발 장소를 입력해 주세요.");
      return;
    }
    applyIntent(next, continuation, example);
    setTurns((current) => continuation ? [...current.slice(-19), query] : [query]);
    setFollowUp("");
  }

  function resetSearch() {
    pendingAnalysis.current?.abort();
    pendingAnalysis.current = null;
    pendingLookup.current?.abort();
    setAnalyzing(false);
    setCriteria(undefined);
    setIntent({});
    setInput("");
    setFollowUp("");
    setTurns([]);
    setError("");
    setAiModelVersion(undefined);
    setAiReason(demo ? undefined : aiUnavailable);
    setLookup(undefined);
    setLocationInput("");
    setChosenRegion(undefined);
    setQueryRegion("");
    setDuration("");
    setFree(false);
    setSort("time");
    setSelected(undefined);
    setAppliedChange("");
    setLimit(12);
    document.getElementById("query")?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void search(input);
  }

  const conditions = criteria && [
    ["기준 위치", activeCriteria.origin ?? "미지정"],
    ["이동수단", intent.mode ?? "미지정"],
    ["이동시간", criteria.maxMinutes ? `${criteria.maxMinutes}분 이내` : "제한 없음"],
    ["시설 유형", criteria.type],
    ...(intent.purpose ? [["이용 목적", intent.purpose]] : []),
    ...(criteria.maxDistance !== undefined ? [["최대 직선거리", `${criteria.maxDistance}km`]] : []),
    ...(criteria.date || criteria.startTime || criteria.timeWindow ? [["희망 일정", [criteria.date, criteria.startTime, criteria.timeWindow].filter(Boolean).join(" · ")]] : []),
    ...(criteria.amenities?.length ? [["필수 부대시설", criteria.amenities.join(", ")]] : []),
    ...(criteria.unverifiedRequirements?.length ? [["추가 필수 조건", criteria.unverifiedRequirements.join(", ")]] : []),
    ...(intent.preferred?.length ? [["선호 조건", intent.preferred.filter((value) => value !== "무료 시설 우선" || criteria.freePreference === "prefer").join(" · ") || "선호 없음"]] : []),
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
              <textarea id="query" rows={2} maxLength={queryLimit} value={input}
                aria-invalid={Boolean(error)} aria-describedby={error ? "search-error" : "search-help"}
                placeholder={`예: ${suggestedExamples[0].query}`}
                onChange={(event) => { setInput(event.target.value); setError(""); }} />
              <div className="search-actions">
                <span id="search-help">{demo ? "서울역 · 용산역 · 시청역 기준" : "전국 시설 · 회의실, 강의실, 강당, 다목적실, 전시실"}</span>
                {!demo && <button type="button" className="primary" disabled={!canUseAi || analyzing}
                  onClick={() => void search(input, false, false, true)}><Search size={18} aria-hidden="true" /> {analyzing ? "조건 분석 중" : "AI 검색"}</button>}
                <button type="submit" className={demo ? "primary" : "source-switch"} disabled={analyzing}>{demo ? "시설 찾기" : "기본 규칙 검색"}</button>
              </div>
            </form>
            {!demo && <>
              <div className="ai-quota" role="status">
                <strong>{usage && !quotaError ? `오늘 남은 AI 질문 ${usage.remaining}/${usage.limit}회` : blocked ? "오늘 남은 AI 질문 확인 불가" : "오늘 남은 AI 질문 확인 중"}</strong>
                {blocked && <span>{aiMessages[blocked]}</span>}
                {quotaError && !aiUnavailable && <button type="button" className="source-switch" onClick={() => void refreshUsage()}>사용량 다시 확인</button>}
                <span>일일 한도는 미국 태평양 시간 자정에 초기화됩니다.
                  {usage && ` 다음 초기화 (한국 시간) ${new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(usage.resetAt)}`}</span>
              </div>
              <p className="ai-privacy">AI 검색에 제출한 문장은 Google Gemini로 전송됩니다. 개인정보와 비공개 업무정보는 입력하지 마세요.</p>
            </>}
            {error && <p className="error" id="search-error" role="alert">{error}</p>}
            <div className="examples">
              <span>예시 검색</span>
              {suggestedExamples.map(({ label, query }) => (
                <button key={label} type="button" disabled={analyzing} onClick={() => { setInput(query); void search(query, true); }}>{label}</button>
              ))}
            </div>
          </div>
        </section>
        <div className="shell workspace">
          <p className="reservation-note" role="status"><strong>{aiModelVersion ? "Gemini 3.5 Flash-Lite" : "기본 규칙 기반 검색"}</strong>
            {aiModelVersion && <> · 응답 모델 버전 {aiModelVersion}</>}
            {!demo && aiReason && ` · ${aiMessages[aiReason]}`}</p>
          <aside className="notice"><Info size={19} aria-hidden="true" /><span>
            {demo ? <><strong>데모 모드</strong> · 시설, 요금, 이동시간 및 위치는 가상입니다.</> : <>
              <strong>공공데이터 CSV</strong> · <a href={source} target="_blank" rel="noopener noreferrer">전국공공시설개방정보표준데이터</a>를 이용합니다. 공유누리 공식 실시간 정보는 제공하지 않습니다.
            </>}
          </span><button type="button" className="source-switch" onClick={toggle}>{demo ? "공공데이터 보기" : "가상 데모 보기"}</button></aside>
          {!available && <p className="reservation-note" role="status">공공데이터 파일을 불러올 수 없습니다. README의 CSV 변환 절차를 확인하거나 가상 데모를 선택해 주세요.</p>}
          {conditions && <section className="conditions" aria-labelledby="conditions-title">
            <h2 id="conditions-title"><Sparkles size={19} aria-hidden="true" /> 검색 조건 분석</h2>
            <dl>{conditions.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            {intent.inferredType && <label className="inferred-type">이용 목적에서 추론한 시설 유형
              <select value={criteria?.type} onChange={(event) => {
                const type = publicTypes.find((value) => value === event.target.value);
                if (type) applyIntent({ ...intent, ...criteria, mode: intent.mode, type, useHours, inferredType: false,
                  alternatives: (intent.alternatives ?? []).filter((value) => value !== type) }, true);
              }}>{publicTypes.map((type) => <option key={type}>{type}</option>)}</select>
            </label>}
            {!!intent.alternatives?.length && <div className="examples" aria-label="대체 시설 유형">
              {intent.alternatives.map((type) => <button key={type} type="button" onClick={() =>
                applyIntent({ ...intent, ...criteria, mode: intent.mode, type, useHours, inferredType: false,
                  alternatives: [criteria?.type, ...intent.alternatives!].filter((value): value is NonNullable<Criteria["type"]> => !!value && value !== type) }, true)}>
                {type}로 변경
              </button>)}
            </div>}
            <div className="conversation">
              <ol aria-label="이번 검색의 질문">{turns.map((turn, index) => <li key={index}>{turn}</li>)}</ol>
              <form onSubmit={(event) => { event.preventDefault(); void search(followUp, false, true); }}>
                <label htmlFor="follow-up">추가 질문</label>
                <input id="follow-up" maxLength={queryLimit} value={followUp} onChange={(event) => setFollowUp(event.target.value)} placeholder="예: 그중 무료인 곳만 보여줘" />
                {!demo && <button type="button" className="source-switch" disabled={!canUseAi || analyzing}
                  onClick={() => void search(followUp, false, true, true)}>AI로 조건 변경</button>}
                <button type="submit" className="source-switch" disabled={analyzing}>{demo ? "조건 변경" : "기본 규칙으로 변경"}</button>
                <button type="button" className="source-switch" onClick={resetSearch}>검색 초기화</button>
              </form>
            </div>
          </section>}
          {!demo && <section className="conditions location-lookup" aria-labelledby="location-title">
            <h2 id="location-title"><MapPin size={18} aria-hidden="true" /> 기준 출발지</h2>
            <form onSubmit={(event) => { event.preventDefault(); void lookupOrigin(locationInput, true); }}>
              <label htmlFor="location-input" className="sr-only">출발역 또는 지원 장소명</label>
              <input id="location-input" placeholder="예: 대전역, 부산역" value={locationInput} maxLength={100}
                aria-describedby="location-status" onChange={(event) => setLocationInput(event.target.value)} />
              <button type="submit" className="source-switch" disabled={lookup?.status === "loading"}>출발지 찾기</button>
            </form>
            <p id="location-status" role="status">{lookup?.status === "loading" ? "공개 좌표 목록에서 찾는 중입니다." :
              placeIssue ? placeMessages[placeIssue] : resolvedOrigin ? <>{resolvedOrigin.name} · {resolvedOrigin.address}{resolvedOrigin.source && <> · <a href={resolvedOrigin.source.url} target="_blank" rel="noopener noreferrer">{resolvedOrigin.source.label}</a></>}</> :
              placeOptions?.length === 0 ? "현재 지원하는 장소에 없습니다. 대전역처럼 가까운 역 이름으로 다시 검색하거나 시설 목록을 계속 이용해 주세요." :
              placeOptions?.length ? "검색된 장소 중 출발지를 선택해 주세요." :
              "전국 주요 역을 검색할 수 있습니다. 검색 문장에 역 이름을 포함하거나 여기에서 선택하세요."}</p>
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
                  <p role="status">{matches.length}개 시설{travelPending.length > 0 && ` · 조건 미검증 ${travelPending.length}곳`}{budgetPending.length > 0 && ` · 예산 확인 필요 ${budgetPending.length}곳`}</p>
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
                <h3>{budgetPending.length ? "모든 조건을 충족한다고 확인된 시설이 없어요" : "모든 조건을 충족하는 시설이 없어요"}</h3>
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
                {alternatives.length > 0 && <section>
                  <h4>참고용 대안</h4>
                  <p>미충족 조건이 적은 시설부터 표시합니다.</p>
                  <ul>{alternatives.map(({ facility, minutes, failures }) => (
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
              {!matches.length && travelPending.length > 0 && <div className="unverified-heading"><h3>{needsScheduleCheck ? "이용 조건 미검증 시설" : "이동시간 미검증 시설"}</h3>
                <p>{criteria?.maxMinutes !== undefined && "교통 경로를 확인할 수 없습니다. 표시된 거리는 직선거리입니다. "}
                  {needsScheduleCheck && "희망 일정이나 추가 필수 조건은 시설에 확인해 주세요."}</p></div>}
              <ol className="cards">
                {visible.map(({ facility, minutes, distance, hourlyFee }, index) => {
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
                      <div><dt><Clock3 size={15} aria-hidden="true" /> {distance === undefined ? "이동시간" : "직선거리"}</dt><dd>
                        {distance !== undefined ? `${activeCriteria.origin}에서 ${distance.toFixed(1)}km` : minutes !== undefined ? `약 ${minutes}분` : activeCriteria.origin ? "미검증" : "출발지 미지정"}</dd></div>
                      <div><dt><Wallet size={15} aria-hidden="true" /> {demo ? "시간당 이용요금" : "기본 이용요금"}</dt><dd>{feeLabel(facility, hourlyFee)}</dd></div>
                      <div><dt>희망 이용시간</dt><dd>{useHours === undefined ? "미지정" : `${useHours}시간`}</dd></div>
                      <div><dt>{fee.label}</dt><dd>{fee.value}</dd></div>
                    </dl>
                    <FeeSummary facility={facility} useHours={useHours} quote={quote} />
                    <p className="recommendation"><strong>{matches.length ? "추천 이유" : "후보 정보"}</strong> {[
                      facility.capacity !== null && `${facility.capacity}명 수용`,
                      minutes !== undefined && `${activeCriteria.origin}에서 ${activeCriteria.mode} 약 ${minutes}분`,
                      isFree(facility) && "무료 이용",
                      !matches.length && (needsScheduleCheck ? "이용 조건 미검증" : "이동시간 미검증"),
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
                  <p>등록된 요금 정보만으로는 예산 충족 여부를 확인할 수 없는 시설입니다.</p></div>
                <ul className="cards">{budgetPending.slice(0, limit).map(({ facility, hourlyFee, budgetChecks, travelUnverified }) => {
                  const quote = feeQuote(facility, useHours);
                  const fee = feeDisplay(quote);
                  return <li className="card" key={facility.id}>
                    <h3>{facility.name}</h3>
                    <p className="facility-source">{facility.area} · {budgetChecks.join(" · ")}{travelUnverified && " · 이동시간 미검증"}</p>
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
                {active ? <><strong>{active.facility.name}</strong><span>{active.facility.area}{active.minutes !== undefined && ` · ${activeCriteria.origin} 출발 약 ${active.minutes}분`}</span>
                  <span>{active.facility.capacity === null ? "수용인원 확인 필요" : `수용인원 ${active.facility.capacity}명`} · {activeFee?.label} {activeFee?.value}</span>
                  {!demo && validCoordinates(active.facility.coordinates) && <a href={`https://www.openstreetmap.org/?mlat=${active.facility.coordinates.latitude}&mlon=${active.facility.coordinates.longitude}#map=17/${active.facility.coordinates.latitude}/${active.facility.coordinates.longitude}`} target="_blank" rel="noopener noreferrer">OpenStreetMap에서 위치 확인 (새 창)</a>}
                  {!demo && resolvedOrigin && validCoordinates(active.facility.coordinates) && <a href={
                    "https://www.google.com/maps/dir/?" + new URLSearchParams({
                      api: "1", origin: `${resolvedOrigin.coordinates.latitude},${resolvedOrigin.coordinates.longitude}`,
                      destination: `${active.facility.coordinates.latitude},${active.facility.coordinates.longitude}`,
                      ...(intent.mode ? { travelmode: intent.mode === "대중교통" ? "transit" : intent.mode === "도보" ? "walking" : "driving" } : {}),
                    })
                  } target="_blank" rel="noopener noreferrer">외부 지도에서 길찾기 확인 (새 창)</a>}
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
