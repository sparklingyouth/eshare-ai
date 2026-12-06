import assert from "node:assert/strict";
import test from "node:test";
import { facilities } from "../lib/demo";
import { analyzeSearch, examples, parseQuery, parseUseHours, recommend } from "../lib/search";

test("서울역 예시의 다섯 조건을 추출하고 경계 인원을 포함한다", () => {
  const result = parseQuery("서울역에서 대중교통으로 20분 이내인 회의실을 찾아줘. 참석 인원은 20명이야.");
  assert.ok("criteria" in result);
  assert.deepEqual(result.criteria, {
    origin: "서울역", mode: "대중교통", maxMinutes: 20, type: "회의실", people: 20,
    useHours: undefined, maxHourlyFee: undefined, totalBudget: undefined, freePreference: undefined, cheapest: false,
  });
  const ids = (free: boolean, sort: "time" | "fee" | "capacity") =>
    recommend(facilities, result.criteria, free, sort).map(({ facility }) => facility.id);
  assert.deepEqual(ids(false, "time"), [1, 2, 3]);
  assert.deepEqual(ids(true, "time"), [1, 3]);
  assert.deepEqual(ids(false, "fee"), [1, 3, 2]);
  assert.deepEqual(ids(false, "capacity"), [2, 1, 3]);
});

test("도보·무료 검색과 서로 다른 출발지를 적용한다", () => {
  const result = parseQuery(examples[1].query);
  assert.ok("criteria" in result);
  assert.equal(result.criteria.freePreference, "only");
  assert.deepEqual(recommend(facilities, result.criteria, false, "time").map(({ minutes }) => minutes), [11]);
  const lecture = parseQuery(examples[2].query);
  assert.ok("criteria" in lecture);
  assert.deepEqual(recommend(facilities, lecture.criteria, false, "time").map(({ minutes }) => minutes), [9]);
});

test("대표 예시는 이동이 빠른 무료 시설부터 보여 주고 유료 대안도 포함한다", () => {
  const result = parseQuery(examples[0].query);
  assert.ok("criteria" in result);
  assert.equal(result.criteria.useHours, 4);
  assert.equal(result.criteria.freePreference, "prefer");
  const matches = recommend(facilities, result.criteria, false, "time");
  assert.deepEqual(matches.map(({ facility, totalFee }) => [facility.id, totalFee]), [[1, 0], [3, 0], [2, 60000]]);
  assert.deepEqual(recommend(facilities, result.criteria, true, "time").map(({ facility }) => facility.id), [1, 3]);
});

test("시간당 상한과 총예산을 동시에 적용하고 이용시간 변경 시 총액과 후보를 다시 계산한다", () => {
  const result = parseQuery("서울역 회의실 4시간, 시간당 최대 이용요금은 15,000원 이하, 총 5만 원 이하");
  assert.ok("criteria" in result);
  assert.equal(result.criteria.maxHourlyFee, 15000);
  assert.equal(result.criteria.totalBudget, 50000);
  const quotes = (useHours: number | undefined) => recommend(facilities, { ...result.criteria, useHours }, false, "fee")
    .map(({ facility, totalFee }) => [facility.id, totalFee]);
  assert.deepEqual(quotes(4), [[1, 0], [3, 0], [6, 20000]]);
  assert.deepEqual(quotes(3), [[1, 0], [3, 0], [6, 15000], [2, 45000]]);
  assert.deepEqual(quotes(5), [[3, 0], [6, 25000]]);
  assert.deepEqual(quotes(undefined), []);
});

test("요금 미상은 확인 대상으로 유지하고 무료만 또는 예산 상한에서는 제외한다", () => {
  const result = parseQuery("서울역에서 이용시간은 총 4시간, 최대한 저렴한 회의실");
  assert.ok("criteria" in result);
  assert.equal(result.criteria.cheapest, true);
  assert.deepEqual(recommend(facilities, result.criteria, false, "fee").map(({ facility, totalFee }) => [facility.id, totalFee]),
    [[1, 0], [3, 0], [6, 20000], [2, 60000], [9, 120000], [7, undefined]]);
  const strict = parseQuery("서울역 회의실 무료인 곳만 추천해 줘.");
  assert.ok("criteria" in strict);
  assert.deepEqual(recommend(facilities, strict.criteria, false, "capacity").map(({ facility }) => facility.id), [1, 3]);
  assert.deepEqual(recommend(facilities, { ...result.criteria, maxHourlyFee: 5000 }, false, "fee").map(({ facility }) => facility.id), [1, 3, 6]);
});

test("이용시간과 요금의 단위를 구분하고 잘못된 값을 안내한다", () => {
  const result = parseQuery("서울역에서 20분 이내 회의실. 오후 2시 30분부터 1시간 30분, 1시간당 5천 원");
  assert.ok("criteria" in result);
  assert.equal(result.criteria.useHours, 1.5);
  assert.equal(result.criteria.maxMinutes, 20);
  assert.equal(result.criteria.maxHourlyFee, 5000);
  for (const input of ["회의실 0시간", "회의실 -4시간", "회의실 1..5시간", "회의실 1시간 75분", "회의실 이용시간은 음수", "회의실 시간당 -1원", "회의실 총 -5만 원", "회의실 총예산은 미정", "회의실 시간당 50,00원"]) {
    assert.ok("error" in parseQuery(input), input);
  }
  assert.equal(parseUseHours("1.5"), 1.5);
  assert.equal(parseUseHours("1e2"), undefined);
});

test("지원하지 않는 입력과 잘못된 숫자를 안내한다", () => {
  for (const input of [" ", "회의실 10분 이내", "회의실 0명", "회의실 2.5명", "서울역 맛집"]) {
    assert.ok("error" in parseQuery(input), input);
  }
  assert.ok("error" in parseQuery("부산역에서 회의실", { demo: true }));
});

test("조건을 만족하는 시설이 없으면 빈 목록을 반환한다", () => {
  const result = parseQuery("서울역에서 1분 이내인 100명 회의실");
  assert.ok("criteria" in result);
  assert.deepEqual(recommend(facilities, result.criteria, false, "time"), []);
});

test("서울역 30분·50인 검색은 명시하지 않은 필터 없이 분석하고 정규 결과를 비워 둔다", () => {
  const result = parseQuery("서울역에서 30분 이내인 50인 회의실을 찾아줘.");
  assert.ok("criteria" in result);
  const { criteria } = result;
  assert.equal(criteria.mode, "대중교통");
  assert.equal(criteria.maxMinutes, 30);
  assert.equal(criteria.people, 50);
  for (const key of ["useHours", "maxHourlyFee", "totalBudget", "freePreference"] as const) {
    assert.equal(criteria[key], undefined);
  }
  assert.deepEqual(recommend(facilities, criteria, false, "time"), []);
  const original = analyzeSearch(facilities.filter(({ id }) => id <= 7), criteria, false);
  assert.deepEqual(original.counts.map(({ count }) => count), [5, 5, 0]);
  assert.equal(original.relaxations[0].count, 0);

  const diagnosis = analyzeSearch(facilities, criteria, false);
  assert.deepEqual(diagnosis.counts.map(({ key, count, remaining }) => [key, count, remaining]), [
    ["type", 7, 7], ["maxMinutes", 6, 6], ["people", 1, 0],
  ]);
  assert.deepEqual(diagnosis.alternatives.map(({ facility }) => facility.id), [8, 9, 2]);
  assert.match(diagnosis.alternatives[0].failures[0].detail, /2명 부족/);
  assert.match(diagnosis.alternatives[1].failures[0].detail, /4분 초과/);
  const [change] = diagnosis.relaxations;
  assert.equal(change.next, 34);
  assert.equal(change.count, 1);
  assert.equal(criteria.maxMinutes, 30);
  assert.deepEqual(recommend(facilities, { ...criteria, [change.key]: change.next }, false, "time").map(({ facility }) => facility.id), [9]);
});

test("예산 완화 건수는 최소 상한에서 다른 조건까지 만족하는 시설만 센다", () => {
  const result = parseQuery("서울역 회의실 50인, 40분 이내, 4시간 이용, 총 10만 원 이하");
  assert.ok("criteria" in result);
  const { criteria } = result;
  const diagnosis = analyzeSearch(facilities, criteria, false);
  assert.deepEqual(diagnosis.relaxations.map(({ key, next, count }) => [key, next, count]), [
    ["maxMinutes", undefined, 0], ["totalBudget", 120000, 1],
  ]);
  assert.deepEqual(recommend(facilities, { ...criteria, totalBudget: 120000 }, false, "time").map(({ facility }) => facility.id), [9]);
  const multiple = analyzeSearch(facilities, { ...criteria, maxMinutes: 30 }, false);
  assert.deepEqual(multiple.relaxations.map(({ count }) => count), [0, 0]);
  const largeRoom = analyzeSearch(facilities.filter(({ id }) => id === 9), { ...criteria, maxMinutes: 30 }, false);
  assert.deepEqual(largeRoom.alternatives[0].failures.map(({ key }) => key), ["maxMinutes", "totalBudget"]);
});

test("무료 제한과 알 수 없는 요금을 원인에 반영하고 예산 완화로 합격 처리하지 않는다", () => {
  const result = parseQuery("서울역 회의실 16인, 2시간 이용, 시간당 0원, 총 0원");
  assert.ok("criteria" in result);
  const diagnosis = analyzeSearch(facilities.filter(({ id }) => id === 7), result.criteria, true);
  assert.deepEqual(diagnosis.alternatives[0].failures.map(({ key }) => key), ["maxHourlyFee", "totalBudget", "free"]);
  assert.deepEqual(diagnosis.relaxations.map(({ count }) => count), [0, 0]);
});
