import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../app/api/places/route";
import { createPlaceLookup } from "../lib/kakao-local";
import { MapLoadError, requestMapSdk, type KakaoMaps } from "../lib/kakao-maps";
import { extractOrigin, placeQuery } from "../lib/places";
import { examples, parseQuery, recommend, unverifiedTravel } from "../lib/search";
import type { Facility } from "../lib/facility";

function result(documents: unknown[]) {
  return Response.json({ documents });
}

test("전국 장소를 추출하면서 기존 검색 조건을 유지한다", () => {
  const examplesToCheck = [
    [examples[0].query, "서울역", "회의실", 20, 20],
    ["대전역에서 30인 강의실 검색", "대전역", "강의실", 30, undefined],
    ["대전역에서 대중교통으로 20분 이내인 20인 회의실을 찾아줘.", "대전역", "회의실", 20, 20],
    ["부산역에서 50인 회의실을 찾아줘.", "부산역", "회의실", 50, undefined],
    ["정부세종청사 주변 강당 검색", "정부세종청사", "강당", undefined, undefined],
    ["인천시청 주변 무료 회의실 검색", "인천시청", "회의실", undefined, undefined],
  ] as const;
  for (const [query, origin, type, people, maxMinutes] of examplesToCheck) {
    const parsed = parseQuery(query);
    assert.ok("criteria" in parsed, query);
    assert.deepEqual([parsed.criteria.origin, parsed.criteria.type, parsed.criteria.people, parsed.criteria.maxMinutes], [origin, type, people, maxMinutes]);
    if (origin === "인천시청") assert.equal(parsed.criteria.freePreference, "only");
  }
  const parsed = parseQuery(examples[0].query);
  assert.ok("criteria" in parsed);
  assert.equal(parsed.criteria.useHours, 4);
  assert.equal(parsed.criteria.freePreference, "prefer");
  assert.equal(extractOrigin("세종특별자치시 도움6로 42에서 강당을 찾아줘"), "세종특별자치시 도움6로 42");
  assert.equal(extractOrigin("제주국제공항 근처 전시실 검색"), "제주국제공항");
  const region = parseQuery("경기도에서 강당을 찾아줘", { regions: ["경기도"] });
  assert.ok("criteria" in region);
  assert.equal(region.criteria.origin, undefined);
});

test("키워드 REST 조회에서 동명 후보와 정상 좌표를 유지하고 완료 결과를 저장하지 않는다", async () => {
  let calls = 0;
  const lookup = createPlaceLookup({ fetcher: async (input, options) => {
    calls++;
    const url = new URL(String(input));
    assert.equal(url.pathname, "/v2/local/search/keyword.json");
    assert.equal(url.searchParams.get("query"), "시청역");
    assert.equal(new Headers(options?.headers).get("authorization"), "KakaoAK mock-key");
    assert.equal(options?.cache, "no-store");
    return result([
      { id: "1", place_name: "시청역", road_address_name: "서울특별시 예시", x: "126.977", y: "37.565" },
      { id: "2", place_name: "시청역", address_name: "부산광역시 예시", x: "129.075", y: "35.18" },
      { id: "2", place_name: "시청역", x: "129.075", y: "35.18" },
      { id: "3", place_name: "잘못된 좌표", x: "999", y: "37.565" },
    ]);
  } });
  const [a, b] = await Promise.all([lookup("시청역", "mock-key"), lookup("시청역", "mock-key")]);
  assert.deepEqual(a, b);
  assert.ok("places" in a);
  assert.equal(a.places.length, 2);
  assert.equal(a.places[0].coordinates.longitude, 126.977);
  assert.equal(calls, 1);
  await lookup("시청역", "mock-key");
  assert.equal(calls, 2);
});

test("도로명주소는 주소 검색을 우선하고 장소가 없을 때만 대체 조회를 수행한다", async () => {
  const visited: string[] = [];
  const lookup = createPlaceLookup({ fetcher: async (input) => {
    const url = new URL(String(input));
    visited.push(url.pathname);
    return result(url.pathname.endsWith("address.json") && url.searchParams.get("query")?.includes("도움6로")
      ? [{ address_name: "세종특별자치시 도움6로 42", x: "127.26", y: "36.50" }] : []);
  } });
  const address = await lookup("세종특별자치시 도움6로 42", "mock-key");
  assert.ok("places" in address && address.places.length === 1);
  assert.deepEqual(visited.splice(0), ["/v2/local/search/address.json"]);
  assert.deepEqual(await lookup("존재하지않는장소", "mock-key"), { places: [] });
  assert.deepEqual(visited, ["/v2/local/search/keyword.json", "/v2/local/search/address.json"]);
});

test("인증키 누락, 인증 오류, 한도 초과, 네트워크와 타임아웃을 구분한다", async () => {
  const lookup = createPlaceLookup({ fetcher: async () => { throw new Error("mock network"); } });
  assert.deepEqual(await lookup("대전역"), { error: "unconfigured" });
  assert.deepEqual(await lookup("대전역", "mock-key"), { error: "network" });
  assert.deepEqual(await lookup("https://example.org", "mock-key"), { error: "invalid" });
  assert.equal(placeQuery("가".repeat(101)), undefined);
  for (const status of [401, 403, 429]) {
    const statusLookup = createPlaceLookup({ fetcher: async () => new Response(null, { status }) });
    assert.deepEqual(await statusLookup("대전역", "mock-key"), { error: status === 429 ? "limited" : "auth" });
  }
  const capped = createPlaceLookup({ takeUpstream: () => false, fetcher: async () => { assert.fail("unexpected upstream call"); } });
  assert.deepEqual(await capped("대전역", "mock-key"), { error: "limited" });
  const timeout = createPlaceLookup({ timeout: 5, fetcher: async (_url, options) => new Promise((_resolve, reject) => {
    const keepAlive = setTimeout(() => reject(new Error("timeout not applied")), 100);
    options?.signal?.addEventListener("abort", () => { clearTimeout(keepAlive); reject(new Error("mock timeout")); });
  }) });
  assert.deepEqual(await timeout("대전역", "mock-key"), { error: "timeout" });
});

test("같은 출처와 입력 크기를 검사하고 키가 없으면 시설 검색을 방해하지 않는다", async () => {
  const url = "http://localhost:3000/api/places";
  const request = (body: string, origin = "http://localhost:3000") => new Request(url, {
    method: "POST", headers: { origin, "content-type": "text/plain" }, body,
  });
  assert.equal((await POST(request("대전역", "https://other.example"))).status, 403);
  assert.equal((await POST(request("가".repeat(200)))).status, 400);
  const saved = process.env.KAKAO_REST_API_KEY;
  delete process.env.KAKAO_REST_API_KEY;
  try {
    const response = await POST(request("대전역"));
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { error: "unconfigured" });
    const loopback = new Request(url, {
      method: "POST",
      headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "text/plain" },
      body: "대전역",
    });
    assert.equal((await POST(loopback)).status, 503);
  } finally {
    if (saved !== undefined) process.env.KAKAO_REST_API_KEY = saved;
  }
  const fixture: Facility = {
    id: 1, name: "테스트 시설", area: "대전광역시", type: "회의실", capacity: 30, fee: 0, amenities: [],
    coordinates: { latitude: 36.33, longitude: 127.43 },
  };
  const criteria = { origin: "대전역", originCoordinates: { latitude: 36.33, longitude: 127.432 }, mode: "대중교통", maxMinutes: 20 } as const;
  assert.deepEqual(recommend([fixture], criteria, false, "time"), []);
  const candidates = unverifiedTravel([fixture], criteria, false, "time");
  assert.equal(candidates[0].minutes, undefined);
  assert.ok(candidates[0].distance !== undefined && candidates[0].distance < 1);
  assert.equal(criteria.maxMinutes, 20);
});

test("SDK 누락, 로딩 실패, 도메인·키 관련 초기화 실패와 타임아웃을 처리한다", async () => {
  const script = { onload: null as (() => void) | null, onerror: null as (() => void) | null, remove() {} };
  const document = { createElement: () => script, head: { append: () => {} } } as unknown as Document;
  const env = { document, getMaps: () => undefined, timeout: 10 };
  const isIssue = (issue: MapLoadError["issue"]) => (error: unknown) => error instanceof MapLoadError && error.issue === issue;
  await assert.rejects(requestMapSdk("", env), isIssue("unconfigured"));
  const loading = requestMapSdk("mock-key", env);
  script.onerror?.();
  await assert.rejects(loading, isIssue("script"));
  const unauthorized = requestMapSdk("mock-key", env);
  script.onload?.();
  await assert.rejects(unauthorized, isIssue("initialization"));
  await assert.rejects(requestMapSdk("mock-key", env), isIssue("timeout"));
  const sdk = { load: (callback: () => void) => callback(), Map: class {} } as unknown as KakaoMaps;
  assert.equal(await requestMapSdk("mock-key", { ...env, getMaps: () => sdk }), sdk);
});
