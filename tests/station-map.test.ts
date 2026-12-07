import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../app/api/places/route";
import { mapMarkers, osmCopyright, osmTiles } from "../lib/map-model";
import { localPlaceProvider, registeredOrigins, stationProvider } from "../lib/place-provider";
import { loadPublicFacilities } from "../lib/public-provider";
import { extractOrigin, originCategories, validCoordinates, type Place } from "../lib/places";
import stations from "../data/station-coordinates.json";
import landmarks from "../data/landmark-coordinates.json";
import { publicExamples, parseQuery, recommend } from "../lib/search";
import type { Facility } from "../lib/facility";

test("자연어에서 전국 출발지와 기존 시설 조건을 함께 읽는다", () => {
  const cases = [
    [publicExamples[0].query, "서울역", "회의실", 20],
    ["대전역에서 30인 강의실 검색", "대전역", "강의실", 30],
    ["부산역에서 50인 회의실을 찾아줘.", "부산역", "회의실", 50],
    ["정부세종청사 주변 강당 검색", "정부세종청사", "강당", undefined],
    ["인천시청 주변 무료 회의실 검색", "인천시청", "회의실", undefined],
  ] as const;
  for (const [query, origin, type, people] of cases) {
    const parsed = parseQuery(query);
    assert.ok("criteria" in parsed, query);
    assert.deepEqual([parsed.criteria.origin, parsed.criteria.type, parsed.criteria.people], [origin, type, people]);
    if (origin === "인천시청") assert.equal(parsed.criteria.freePreference, "only");
  }
  assert.equal(extractOrigin("제주국제공항 근처 전시실 검색"), "제주국제공항");
});

test("공개 좌표 목록에서 지원 장소만 조회하고 각 결과의 출처를 제공한다", async () => {
  for (const name of ["서울역", "대전역", "부산역", "인천역", "조치원역", "광주송정역", "제주국제공항"]) {
    const [place] = await stationProvider.search(name);
    assert.equal(place?.name, name);
    assert.ok(validCoordinates(place.coordinates));
    assert.equal(place.source?.url, `https://www.wikidata.org/wiki/${place.id}`);
  }
  for (const unsupported of ["정부세종청사", "인천시청", "존재하지않는역", "제주역"]) {
    assert.deepEqual(await stationProvider.search(unsupported), []);
  }
});

test("동명 역은 후보로 모두 표시하고 지역 수식어로 구분한다", async () => {
  const places = await stationProvider.search("시청역");
  assert.deepEqual(places.map(({ address }) => address), ["서울", "부산", "대전"]);
  assert.deepEqual((await stationProvider.search("부산 시청역")).map(({ address }) => address), ["부산"]);
});

test("유형별 지원 출발지 목록과 실제 좌표 및 검색 결과가 일치한다", async () => {
  assert.deepEqual(registeredOrigins.map(({ id }) => id), [...stations.map(([id]) => id), ...landmarks.map(({ id }) => id)]);
  assert.deepEqual([...new Set(registeredOrigins.map(({ category }) => category))].sort(), Object.keys(originCategories).sort());
  assert.equal(new Set(registeredOrigins.map(({ id }) => id)).size, registeredOrigins.length);
  for (const origin of registeredOrigins) {
    assert.ok(validCoordinates(origin.coordinates), origin.name);
    const match = (await localPlaceProvider.search(origin.name)).find(({ id }) => id === origin.id);
    assert.deepEqual(match?.coordinates, origin.coordinates, origin.name);
    assert.equal(match?.address, origin.address, origin.name);
  }
});

test("자연어 위치를 등록 청사·공항·공공시설로 해석한다", async () => {
  for (const [query, name] of [
    ["서울역에서 가까운 회의실", "서울역"],
    ["행정안전부에서 가까운 회의실", "행정안전부 본관"],
    ["정부세종청사 근처 강의실", "정부세종청사"],
    ["부산시청 주변 강당", "부산시청"],
    ["김포공항 인근 회의실", "김포국제공항"],
    ["코엑스에서 가까운 다목적실", "코엑스"],
  ]) {
    const places = await localPlaceProvider.search(extractOrigin(query) ?? "");
    assert.equal(places.length, 1, query);
    assert.equal(places[0].name, name);
    assert.ok(validCoordinates(places[0].coordinates));
    assert.ok(places[0].source?.url.startsWith("https://"));
  }
  for (const name of ["보건복지부", "정부서울청사", "정부과천청사", "정부대전청사", "경기도청", "강남역", "부산종합버스터미널", "인천국제공항", "국립중앙도서관"]) {
    assert.ok((await localPlaceProvider.search(name)).some(({ coordinates }) => validCoordinates(coordinates)), name);
  }
});

test("개방시설명과 주소를 찾고 관리기관 이름은 개방시설 위치로 표시한다", async () => {
  const facilities = loadPublicFacilities();
  const facility = facilities?.find(({ name }) => name === "청파동주민센터 2층강당");
  assert.ok(facility);
  const facilityPlaceId = "facility-" + facility.id;
  for (const query of [facility.name, facility.area]) {
    const places = await localPlaceProvider.search(query);
    const match: Place | undefined = places.find(({ id }) => id === facilityPlaceId);
    assert.deepEqual(match?.coordinates, facility.coordinates, query);
    assert.equal(match?.address, facility.area);
  }
  const agencies = new Map<string, number>();
  for (const entry of facilities ?? []) {
    const agency = entry.publicDetails?.agency;
    if (agency) agencies.set(agency, (agencies.get(agency) ?? 0) + 1);
  }
  const agency = [...agencies].find(([, count]) => count > 5)?.[0];
  assert.ok(agency);
  const managed = await localPlaceProvider.search(agency);
  assert.ok(managed.length > 1);
  assert.ok(managed.every((place) => place.matchedAgency === agency && place.id.startsWith("facility-")));
  assert.deepEqual(await localPlaceProvider.search("존재하지않는가상장소987"), []);
});

test("로컬 장소 API는 출처와 입력 크기를 검증하고 인증키 없이 동작한다", async () => {
  const url = "http://localhost:3000/api/places";
  const request = (body: string, origin = "http://localhost:3000") => new Request(url, {
    method: "POST", headers: { origin, "content-type": "text/plain" }, body,
  });
  assert.equal((await POST(request("대전역", "https://other.example"))).status, 403);
  assert.equal((await POST(request("가".repeat(200)))).status, 400);
  const response = await POST(request("대전역"));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).places[0].name, "대전역");
  const hall = await POST(request("시청역"));
  assert.deepEqual((await hall.json()).places.map(({ address }: { address: string }) => address), ["서울", "부산", "대전"]);
  assert.deepEqual(await (await POST(request("모르는장소"))).json(), { places: [] });
});

test("좌표 없는 시설의 목록 순위를 유지하고 유효한 좌표만 지도에 표시한다", () => {
  const row = { id: 1, name: "시설", address: "대전", details: "30명", fee: "무료" };
  const coordinates = { latitude: 36.33, longitude: 127.43 };
  const markers = mapMarkers([{ ...row, coordinates }, { ...row, id: 2 },
    { ...row, id: 3, coordinates: { latitude: 999, longitude: 0 } }, { ...row, id: 4, coordinates }]);
  assert.deepEqual(markers.map(({ id, rank }) => [id, rank]), [[1, 1], [4, 4]]);
  assert.equal(osmTiles, "https://tile.openstreetmap.org/{z}/{x}/{y}.png");
  assert.equal(osmCopyright, "https://www.openstreetmap.org/copyright");
});

test("공개 좌표로 직선거리순과 무료 우선 추천을 각각 검증한다", async () => {
  const [origin] = await stationProvider.search("대전역");
  const facility: Facility = {
    id: 1, name: "시설", area: "대전", type: "회의실", capacity: 30, fee: 0, amenities: [],
    coordinates: { latitude: 36.33, longitude: 127.43 },
  };
  const farther = { ...facility, id: 2, coordinates: { latitude: 36.36, longitude: 127.43 } };
  const paid = { ...facility, fee: 5000 };
  const criteria = { origin: origin.name, originCoordinates: origin.coordinates, freePreference: "prefer" } as const;
  assert.deepEqual(recommend([paid, farther], criteria, false, "recommended").map(({ facility }) => facility.id), [2, 1]);
  const ranked = recommend([paid, farther], criteria, false, "distance");
  assert.deepEqual(ranked.map(({ facility }) => facility.id), [1, 2]);
  assert.ok(ranked[0].distance !== undefined && ranked[0].distance < 1);
  assert.equal(recommend([facility], {}, false, "recommended")[0].distance, undefined);
});
