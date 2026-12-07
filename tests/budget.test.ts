import assert from "node:assert/strict";
import test from "node:test";
import { analyzeIntent, mergeIntent } from "../lib/conversation";
import { isFree, type Facility } from "../lib/facility";
import { addressRegion } from "../lib/places";
import { stationProvider } from "../lib/place-provider";
import { loadPublicFacilities } from "../lib/public-provider";
import { analyzeSearch, recommend, unverifiedBudget } from "../lib/search";

const snapshot = loadPublicFacilities();
assert.ok(snapshot);
const regions = [...new Set(snapshot.map(({ area }) => addressRegion(area)))];

function parse(query: string) {
  const result = analyzeIntent(query, { regions });
  assert.ok("patch" in result, query);
  return result.patch;
}

test("한국어 금액과 예산 상한 표현을 파싱한다", () => {
  for (const [text, amount] of [
    ["10만원", 100000], ["10만 원", 100000], ["100,000원", 100000], ["100000원", 100000],
    ["5만원", 50000], ["5만 5천원", 55000], ["1만 5천 원", 15000], ["2.5만원", 25000], ["십만원", 100000],
  ] as const) assert.equal(parse(text + " 이내로 찾아줘").totalBudget, amount, text);
  for (const query of ["10만원 이내", "10만원 이하", "10만원까지", "최대 10만원", "예산은 10만원이야",
    "10만원을 넘지 않는 곳", "총비용 10만원 이하", "총 10만원 이하"]) {
    const patch = parse(query);
    assert.equal(patch.totalBudget, 100000, query);
    assert.equal(patch.totalBudgetExclusive, undefined, query);
  }
  assert.equal(parse("5만 5천원 미만").totalBudgetExclusive, true);
  assert.equal(parse("시간당 2만원 미만").hourlyFeeExclusive, true);
  for (const query of ["-10만원 이내", "50,00원 이하", "총예산은 미정", "0.00001만원 이하"]) {
    assert.ok("error" in analyzeIntent(query), query);
  }
});

test("미만은 같은 금액을 제외하며 적용 가능한 완화 금액과 추가 질문의 연산자를 구분한다", () => {
  const equal: Facility = { id: 1, name: "비교용", area: "서울", type: "회의실", capacity: 30, fee: 55000, amenities: [] };
  const strict = parse("1시간 이용하고 5만 5천원 미만");
  assert.deepEqual(recommend([equal], strict, false, "recommended"), []);
  assert.deepEqual(recommend([equal], parse("1시간 이용하고 5만 5천원 이하"), false, "recommended").map(({ totalFee }) => totalFee), [55000]);
  assert.deepEqual(recommend([equal], parse("시간당 5만 5천원 미만"), false, "recommended"), []);
  assert.equal(analyzeSearch([equal], strict, false).relaxations[0].nextLabel, "55,000원 이하");
  const original = parse("서울역에서 가까운 20명 회의실을 4시간 이용하고 싶어. 시간당 2만원 이하, 10만원 미만.");
  const updated = mergeIntent(original, parse("5만원 이내로 변경해 줘"));
  assert.equal(updated.totalBudget, 50000);
  assert.equal(updated.totalBudgetExclusive, undefined);
  assert.equal(updated.maxHourlyFee, 20000);
  assert.equal(updated.origin, "서울역");
  assert.equal(updated.type, "회의실");
  assert.equal(updated.people, 20);
  assert.equal(updated.useHours, 4);
});

test("요청한 예산 검색 문장을 실제 데이터의 요금으로 검증한다", async () => {
  for (const [query, maximum, hours] of [
    ["서울역에서 가까운 20명 회의실을 4시간 이용하고 싶어. 10만원 이내로 찾아줘.", 100000, 4],
    ["부산에서 30명이 이용할 강의실을 5만원 이하로 찾아줘.", 50000, undefined],
    ["서울에서 시간당 2만원 이하인 회의실을 찾아줘.", 20000, undefined],
    ["5만 5천원 미만으로 이용할 수 있는 시설을 찾아줘.", 55000, undefined],
    ["무료인 곳 위주로 추천하고 총예산은 10만원이야.", 100000, undefined],
  ] as const) {
    const patch = parse(query);
    assert.equal(patch.useHours, hours, query);
    const scope = snapshot!.filter(({ area }) => !patch.region || addressRegion(area) === patch.region);
    const [origin] = patch.origin ? await stationProvider.search(patch.origin) : [];
    const criteria = { ...patch, originCoordinates: origin?.coordinates };
    const results = recommend(scope, criteria, false, "recommended");
    const pending = unverifiedBudget(scope, criteria, false);
    const comparesHourly = query.includes("시간당");
    assert.equal(comparesHourly ? criteria.maxHourlyFee : criteria.totalBudget, maximum);
    assert.equal(criteria.totalBudgetExclusive, query.includes("미만") || undefined);
    assert.ok(results.length > 0, query);
    assert.ok(results.every(({ totalFee, hourlyFee }) => {
      const value = comparesHourly ? hourlyFee : totalFee;
      return value !== undefined && (criteria.totalBudgetExclusive ? value < maximum : value <= maximum);
    }), query);
    assert.ok(pending.length > 0, query);
    const ids = new Set(results.map(({ facility }) => facility.id));
    assert.ok(pending.every(({ facility }) => !ids.has(facility.id)), query);
    if (!hours && !comparesHourly) {
      assert.ok(results.every(({ facility }) => isFree(facility)));
      assert.ok(pending.some(({ budgetChecks }) => budgetChecks.some((detail) => detail.includes("이용시간 입력 필요"))));
      const withHours = recommend(scope, { ...criteria, useHours: 4 }, false, "recommended");
      assert.ok(withHours.every(({ totalFee }) => totalFee !== undefined && (criteria.totalBudgetExclusive ? totalFee < maximum : totalFee <= maximum)));
    }
    if (hours) {
      assert.ok(recommend(scope, { ...criteria, totalBudget: undefined }, false, "recommended")
        .some(({ totalFee }) => totalFee !== undefined && totalFee > maximum));
    }
  }
});
