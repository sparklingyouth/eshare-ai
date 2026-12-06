"use client";

import { useRef, useState, type FormEvent } from "react";
import { ArrowDownUp, Building2, Clock3, Info, MapPin, Search, Sparkles, Users, Wallet } from "lucide-react";
import { facilities } from "../lib/demo";
import { analyzeSearch, examples, parseQuery, parseUseHours, recommend, useHoursError, type Criteria, type Sort } from "../lib/search";

const initialCriteria: Criteria = { origin: "서울역", mode: "대중교통" };
const formatWon = (fee: number) => `${fee.toLocaleString("ko-KR")}원`;

export default function Home() {
  const [input, setInput] = useState("");
  const [criteria, setCriteria] = useState<Criteria>();
  const [error, setError] = useState("");
  const [free, setFree] = useState(false);
  const [sort, setSort] = useState<Sort>("time");
  const [duration, setDuration] = useState("");
  const [appliedChange, setAppliedChange] = useState("");
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const [selected, setSelected] = useState<number>();
  const useHours = parseUseHours(duration.trim());
  const invalidDuration = duration.trim() !== "" && useHours === undefined;
  const activeCriteria = { ...(criteria ?? initialCriteria), useHours };
  const missingBudgetDuration = activeCriteria.totalBudget !== undefined && useHours === undefined;
  const onlyFree = criteria?.freePreference === "only";
  const matches = invalidDuration ? [] : recommend(facilities, activeCriteria, free, sort);
  const diagnosis = criteria && !matches.length && !invalidDuration && !missingBudgetDuration
    ? analyzeSearch(facilities, activeCriteria, free)
    : undefined;
  const blockedConditions = diagnosis?.counts.filter(({ count }) => count === 0).map(({ label }) => label);
  const active = matches.find(({ facility }) => facility.id === selected) ?? matches[0];

  function search(query: string) {
    const result = parseQuery(query);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setError("");
    setCriteria(result.criteria);
    setAppliedChange("");
    setDuration(result.criteria.useHours?.toString() ?? "");
    setFree(false);
    setSort(result.criteria.cheapest ? "fee" : "time");
    setSelected(undefined);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    search(input);
  }

  const conditions = criteria && [
    ["기준 위치", criteria.origin ?? "미지정"],
    ["이동수단", criteria.origin ? criteria.mode : "미지정"],
    ["이동시간", criteria.maxMinutes ? `${criteria.maxMinutes}분 이내` : "제한 없음"],
    ["시설 유형", criteria.type],
    ["수용인원", criteria.people ? `${criteria.people}명 이상` : "제한 없음"],
    ["희망 이용시간", useHours === undefined ? "미지정" : `${useHours}시간`],
    ["시간당 최대 이용요금", criteria.maxHourlyFee === undefined ? "제한 없음" : formatWon(criteria.maxHourlyFee)],
    ["총 이용예산", criteria.totalBudget === undefined ? "제한 없음" : formatWon(criteria.totalBudget)],
    ["무료 선호", free || onlyFree ? "무료만" : criteria.freePreference === "prefer" ? "무료 우선" : "선호 없음"],
  ];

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
            <p>출발지와 이동시간, 필요한 시설을 평소 말하듯 입력해 보세요.</p>
            <form className="search-box" onSubmit={submit} role="search">
              <label htmlFor="query" className="sr-only">공공시설 검색 조건</label>
              <textarea id="query" rows={2} maxLength={240} value={input}
                aria-invalid={Boolean(error)} aria-describedby={error ? "search-error" : "search-help"}
                placeholder={`예: ${examples[0].query}`}
                onChange={(event) => { setInput(event.target.value); setError(""); }} />
              <div className="search-actions">
                <span id="search-help">서울역 · 용산역 · 시청역 기준</span>
                <button type="submit" className="primary"><Search size={18} aria-hidden="true" /> 시설 찾기</button>
              </div>
            </form>
            {error && <p className="error" id="search-error" role="alert">{error}</p>}
            <div className="examples">
              <span>예시 검색</span>
              {examples.map(({ label, query }) => (
                <button key={label} type="button" onClick={() => { setInput(query); search(query); }}>{label}</button>
              ))}
            </div>
          </div>
        </section>
        <div className="shell workspace">
          <aside className="notice"><Info size={19} aria-hidden="true" /><span><strong>데모 모드</strong> · 시설, 요금, 이동시간 및 지도 위치는 가상 데이터입니다. 행정안전부 공식 서비스가 아닌 공모전용 시제품입니다.</span></aside>
          {conditions && <section className="conditions" aria-labelledby="conditions-title">
            <h2 id="conditions-title"><Sparkles size={19} aria-hidden="true" /> 검색 조건 분석</h2>
            <dl>{conditions.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          </section>}
          <div className="usage">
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
                  <h2 id="results-title" ref={resultsHeading} tabIndex={-1}>{criteria ? "추천 시설" : "데모 시설 둘러보기"}</h2>
                  <p role="status">{matches.length}개 시설{!criteria && " · 서울역 출발 기준"}</p>
                  {appliedChange && <p role="status">{appliedChange}</p>}
                </div>
                <div className="filters">
                  <label className="free-filter"><input type="checkbox" checked={free || onlyFree}
                    disabled={onlyFree} onChange={(event) => setFree(event.target.checked)} /> 무료만</label>
                  <label className="sort"><ArrowDownUp size={15} aria-hidden="true" /><span className="sr-only">추천 시설 정렬</span>
                    <select value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
                      <option value="time">{activeCriteria.origin ? "이동시간순" : "기본순"}</option>
                      <option value="fee">{useHours === undefined ? "낮은 시간당 요금순" : "낮은 총 예상 요금순"}</option><option value="capacity">높은 수용인원순</option>
                    </select>
                  </label>
                </div>
              </div>
              <p className="reservation-note">예약 가능 여부는 이용 날짜와 시작 시간을 정한 뒤 시설에 확인해 주세요.</p>
              {diagnosis && <div className="empty diagnosis">
                <h3>모든 조건을 충족하는 시설이 없어요</h3>
                <p>{blockedConditions?.length
                  ? `충족하는 시설이 없는 조건 · ${blockedConditions.join(", ")}`
                  : "각 조건을 충족하는 시설은 있지만 모든 조건을 동시에 충족하는 시설은 없습니다."}</p>
                <p>같은 유형의 가상 시설 {diagnosis.typeCount}곳을 조회했습니다. 개별 건수는 해당 조건만, 누적 건수는 위에서부터 조건을 차례로 적용한 결과입니다.</p>
                <dl className="diagnosis-counts">
                  {diagnosis.counts.map(({ key, label, count, remaining }) => <div key={key}><dt>{label}</dt><dd>개별 {count}곳 · 누적 {remaining}곳</dd></div>)}
                </dl>
                {diagnosis.relaxations.length > 0 && <section>
                  <h4>조건을 하나씩 완화하면</h4>
                  <p>나머지 조건과 수용인원은 유지합니다.</p>
                  <ul>{diagnosis.relaxations.map(({ key, label, current, next, nextLabel, count }) => (
                    <li key={key}>
                      {next === undefined ? <p>{label}만 완화해도 추가 시설이 없습니다 (0곳).</p> : <>
                        <p>{label} {current} → {nextLabel} · {count}곳 추가</p>
                        <button type="button" onClick={() => {
                          setCriteria((current) => current && { ...current, [key]: next });
                          setAppliedChange(`${label} 상한을 ${nextLabel}(으)로 변경했습니다.`);
                          setSelected(undefined);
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
                      <p>{facility.capacity}명 수용{minutes !== undefined && ` · 약 ${minutes}분`} · {facility.fee === null ? "요금 확인 필요" : facility.fee === 0 ? "무료" : `시간당 ${formatWon(facility.fee)}`}</p>
                      <ul className="unmet" aria-label="충족하지 못한 조건">
                        {failures.map(({ key, detail }) => <li key={key}>{detail}</li>)}
                      </ul>
                    </li>
                  ))}</ul>
                </section>}
              </div>}
              {!criteria && matches.length === 0 && !invalidDuration && <div className="empty"><p>조건에 맞는 데모 시설이 없어요.</p></div>}
              <ol className="cards">
                {matches.map(({ facility, minutes, totalFee }, index) => (
                  <li key={facility.id} className={active?.facility.id === facility.id ? "card selected" : "card"}>
                    <div className="card-header">
                      <span className="marker-number" aria-hidden="true">{index + 1}</span>
                      <div><span className="category">{facility.type}</span><h3>{facility.name}</h3><p>{facility.area}</p></div>
                      <button type="button" className="locate" onClick={() => setSelected(facility.id)}
                        aria-pressed={active?.facility.id === facility.id} aria-label={`${facility.name} 지도에서 선택`}><MapPin size={18} aria-hidden="true" /></button>
                    </div>
                    <dl className="stats">
                      <div><dt><Users size={15} aria-hidden="true" /> 수용인원</dt><dd>{facility.capacity}명</dd></div>
                      <div><dt><Clock3 size={15} aria-hidden="true" /> 이동시간</dt><dd>{minutes === undefined ? "출발지 미지정" : `약 ${minutes}분`}</dd></div>
                      <div><dt><Wallet size={15} aria-hidden="true" /> 시간당 이용요금</dt><dd>{facility.fee === null ? "요금 확인 필요" : facility.fee === 0 ? "무료" : formatWon(facility.fee)}</dd></div>
                      <div><dt>희망 이용시간</dt><dd>{useHours === undefined ? "미지정" : `${useHours}시간`}</dd></div>
                      <div><dt>총 예상 이용요금</dt><dd>{facility.fee === null ? "요금 확인 필요" : totalFee === undefined ? "이용시간 입력 필요" : formatWon(totalFee)}</dd></div>
                    </dl>
                    <p className="recommendation"><strong>추천 이유</strong> {[
                      `${facility.capacity}명 수용`,
                      minutes !== undefined && `${activeCriteria.origin}에서 ${activeCriteria.mode} 약 ${minutes}분`,
                      facility.fee === 0 && "무료 이용",
                      criteria?.freePreference === "prefer" && facility.fee !== null && facility.fee > 0 && "유료 대안",
                      facility.maxUseHours !== undefined && `최대 ${facility.maxUseHours}시간 이용`,
                    ].filter(Boolean).join(" · ")}</p>
                    <ul className="amenities" aria-label="부대시설">{facility.amenities.map((item) => <li key={item}>{item}</li>)}</ul>
                  </li>
                ))}
              </ol>
            </section>
            <section className="map-panel" aria-labelledby="map-title">
              <div className="map-head"><h2 id="map-title"><MapPin size={20} aria-hidden="true" /> 시설 위치</h2><span>가상 위치도</span></div>
              <div className="map">
                <div className="map-grid" aria-hidden="true" />
                <span className="map-label jung" aria-hidden="true">중구</span>
                <span className="map-label yong" aria-hidden="true">용산구</span>
                {matches.map(({ facility }, index) => (
                  <button key={facility.id} type="button" className="pin" aria-label={facility.name}
                    aria-pressed={active?.facility.id === facility.id}
                    style={{ left: `${facility.position[0]}%`, top: `${facility.position[1]}%` }}
                    onClick={() => setSelected(facility.id)}>{index + 1}</button>
                ))}
              </div>
              <div className="map-caption" aria-live="polite">
                {active ? <><strong>{active.facility.name}</strong><span>{active.facility.area}{active.minutes !== undefined && ` · ${activeCriteria.origin} 출발 약 ${active.minutes}분`}</span></> : <span>표시할 시설이 없습니다.</span>}
              </div>
            </section>
          </div>
        </div>
      </main>
      <footer><div className="shell">공유누리 AI <span>공모전용 공공자원 검색 시제품</span></div></footer>
    </>
  );
}
