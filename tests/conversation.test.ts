import assert from "node:assert/strict";
import test from "node:test";
import { analyzeIntent, mergeIntent, type IntentPatch } from "../lib/conversation";
import type { Facility } from "../lib/facility";
import { recommend, referenceFacilities } from "../lib/search";

function patch(text: string, regions: string[] = []) {
  const result = analyzeIntent(text, { regions });
  assert.ok("patch" in result, text);
  return result.patch;
}

test("목적별 시설 유형을 추론하고 직접 입력한 복수 유형을 우선한다", () => {
  assert.deepEqual(patch("직원 교육을 할 장소를 찾아줘. 25명이야."), {
    people: 25, purpose: "교육", type: "강의실", alternatives: ["회의실", "다목적실"], inferredType: true, required: ["수용인원 25명 이상"],
  });
  assert.equal(patch("대규모 행사를 열 장소").type, "강당");
  assert.equal(patch("작품 전시를 할 장소").type, "전시실");
  assert.equal(patch("소규모 토론을 할 장소").type, "회의실");
  const explicit = patch("교육용 강의실 또는 다목적실");
  assert.equal(explicit.type, "강의실");
  assert.deepEqual(explicit.alternatives, ["다목적실"]);
  assert.equal(explicit.inferredType, false);
  assert.deepEqual(patch("강당 찾아줘"), { type: "강당", inferredType: false });
});

test("복합 조건을 추출하고 필수·선호 및 검증되지 않은 예약을 구분한다", () => {
  const item = patch("서울역에서 대중교통으로 20분 이내 회의실. 직선거리 1.5km 이내, 20명, 4시간, 내일 오후 2시 시작, 시간당 2만 원 이하, 총 5만 원 이하, 마이크 필요, 무료인 곳 위주로, 최대한 저렴한 곳");
  for (const [key, value] of Object.entries({
    origin: "서울역", mode: "대중교통", maxMinutes: 20, maxDistance: 1.5, people: 20, useHours: 4,
    date: "내일", startTime: "오후 2시", maxHourlyFee: 20000, totalBudget: 50000, freePreference: "prefer", cheapest: true,
  })) assert.deepEqual(item[key as keyof IntentPatch], value, key);
  assert.deepEqual(item.amenities, ["마이크"]);
  assert.ok(item.preferred?.includes("무료 시설 우선"));
  assert.ok(item.required?.includes("총예산 50000원 이하"));
  assert.equal(patch("서울특별시에서 강의실을 찾아줘", ["서울특별시"]).region, "서울특별시");
  assert.equal(patch("서울역과 가까우면 좋겠어").origin, "서울역");
  assert.deepEqual(patch("서울역에서 자동차로 5km 이내인 회의실").unverifiedRequirements, ["5km 이내"]);
  const fixture: Facility = { id: 1, type: "회의실", name: "시험용 시설", area: "서울", capacity: 50, fee: 0,
    amenities: ["마이크"], coordinates: { latitude: 37.55, longitude: 126.97 } };
  const criteria = { ...item, originCoordinates: fixture.coordinates, mode: "대중교통" } as const;
  assert.deepEqual(recommend([fixture], criteria, false, "time"), []);
  assert.equal(referenceFacilities([fixture], criteria, false, "time")[0].minutes, undefined);
  assert.deepEqual(recommend([fixture], { mode: "대중교통", amenities: ["프로젝터"] }, false, "time"), []);
});

test("추가 질문은 기존 조건을 보존하고 순서대로 명시한 값만 바꾼다", () => {
  let state: IntentPatch = patch("서울역 근처 20명이 이용할 회의실을 4시간, 무료인 곳 위주로. 총 5만 원 이하.");
  for (const text of ["그중에서 무료인 곳만 보여줘.", "참석 인원을 30명으로 변경해 줘.", "빔프로젝터가 있는 곳으로 찾아줘.",
    "회의 시간을 6시간으로 늘려줘.", "총예산은 7만 원 이하로 변경해 줘."]) state = mergeIntent(state, patch(text));
  assert.equal(state.origin, "서울역");
  assert.equal(state.type, "회의실");
  assert.equal(state.people, 30);
  assert.equal(state.useHours, 6);
  assert.equal(state.totalBudget, 70000);
  assert.equal(state.freePreference, "only");
  assert.deepEqual(state.amenities, ["빔프로젝터"]);
  assert.equal(mergeIntent(patch("강당 4시간"), patch("회의 시간을 6시간으로 늘려줘")).type, "강당");
});
