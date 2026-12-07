import assert from "node:assert/strict";
import test from "node:test";
import { analyzeIntent } from "../lib/conversation";
import { isFree } from "../lib/facility";
import { stationProvider } from "../lib/place-provider";
import { addressRegion, validCoordinates } from "../lib/places";
import { loadPublicFacilities } from "../lib/public-provider";
import { analyzeSearch, publicExamples, recommend, unsupportedTravel } from "../lib/search";

const facilities = loadPublicFacilities();
assert.ok(facilities && facilities.length > 0);
const regions = [...new Set(facilities.map(({ area }) => addressRegion(area)))];

async function run(query: string) {
  const result = analyzeIntent(query, { regions });
  assert.ok("patch" in result, query);
  const { patch } = result;
  const origin = patch.origin ? (await stationProvider.search(patch.origin))[0] : undefined;
  const scope = patch.region ? facilities!.filter(({ area }) => addressRegion(area) === patch.region) : facilities!;
  const criteria = { ...patch, originCoordinates: origin?.coordinates };
  return { patch, origin, matches: recommend(scope, criteria, false, "recommended") };
}

test("배포용 스냅샷과 세 가지 출발지 예시는 실제 시설과 사용 가능한 좌표를 제공한다", async () => {
  assert.equal(new Set(facilities.map(({ id }) => id)).size, facilities.length);
  for (const [index, { query }] of publicExamples.entries()) {
    const { patch, origin, matches } = await run(query);
    assert.equal(origin?.name, ["서울역", "대전역", "부산역"][index]);
    assert.ok(matches.length > 0);
    assert.ok(matches.every(({ facility, distance }) =>
      facility.name && facility.area && facility.type === patch.type &&
      (patch.people === undefined || (facility.capacity ?? 0) >= patch.people) &&
      validCoordinates(facility.coordinates) && distance !== undefined));
    if (index === 0) {
      assert.equal(patch.useHours, 4);
      assert.equal(patch.totalBudget, 200000);
      assert.ok(matches.every(({ totalFee }) => totalFee !== undefined && totalFee <= 200000));
      assert.ok(matches.some(({ totalFee }) => totalFee !== undefined && totalFee > 0));
    }
    if (index === 2) assert.ok(matches.every(({ facility }) => isFree(facility)));
  }
});

test("경기도·부산·서울은 지역으로 적용되며 실제 정원과 요금으로 검색한다", async () => {
  for (const [query, region, type, count] of [
    ["경기도에서 100명이 이용할 수 있는 강당을 찾아줘.", "경기도", "강당", 100],
    ["부산에서 무료로 이용할 수 있는 다목적실을 찾아줘.", "부산광역시", "다목적실", 0],
    ["서울에서 30명이 3시간 이용할 수 있는 강의실을 찾아줘.", "서울특별시", "강의실", 30],
  ] as const) {
    const { patch, matches } = await run(query);
    assert.equal(patch.region, region);
    assert.equal(patch.origin, undefined);
    assert.ok(matches.length > 0);
    assert.ok(matches.every(({ facility, distance }) => addressRegion(facility.area) === region &&
      facility.type === type && (facility.capacity ?? 0) >= count && distance === undefined));
    if (region === "부산광역시") assert.ok(matches.every(({ facility }) => isFree(facility)));
    if (region === "서울특별시") {
      assert.equal(patch.useHours, 3);
      assert.ok(matches.some(({ totalFee }) => totalFee !== undefined && totalFee > 0));
      assert.ok(matches.some(({ totalFee }) => totalFee === undefined));
    }
  }
});

test("출발지 접미 표현을 같은 공개 좌표로 연결하고 미지원 장소는 좌표를 만들지 않는다", async () => {
  for (const [station, type] of [["서울역", "회의실"], ["대전역", "강의실"], ["부산역", "다목적실"]]) {
    for (const suffix of ["에서 가까운", " 근처", " 주변", " 인근", " 기준", " 출발", "과 가까운 곳"]) {
      const { origin, matches } = await run(station + suffix + " " + type);
      assert.equal(origin?.name, station);
      assert.ok(validCoordinates(origin?.coordinates));
      assert.ok(matches[0]?.distance !== undefined);
    }
  }
  const unsupported = await run("존재하지않는역 근처 회의실");
  assert.equal(unsupported.origin, undefined);
  assert.equal(unsupported.matches[0].distance, undefined);
  assert.deepEqual(analyzeIntent("서울역에서 대중교통으로 20분 이내인 회의실을 찾아줘.", { regions }), { error: unsupportedTravel });
});

test("실제 데이터에서 정원이 부족한 시설은 참고용 대안에만 표시된다", async () => {
  const { patch, matches } = await run("99999명 회의실을 찾아줘.");
  assert.equal(matches.length, 0);
  const diagnosis = analyzeSearch(facilities, patch, false);
  assert.ok(diagnosis.alternatives.length > 0);
  assert.ok(diagnosis.alternatives.every(({ failures }) => failures.some(({ key }) => key === "people")));
});
