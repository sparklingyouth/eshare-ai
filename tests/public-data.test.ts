import assert from "node:assert/strict";
import test from "node:test";
import { estimateFee, isFree, publicTypes, type Facility } from "../lib/facility";
import { coordinates, normalizeCsv, parseCsv, parseTariff, readCsv, safeWebsite } from "../lib/public-csv";
import { analyzeSearch, parseQuery, recommend, unverifiedTravel, type Criteria } from "../lib/search";

const paid: Facility = {
  id: 1, name: "테스트 시설", type: "회의실", area: "서울특별시", capacity: 50,
  fee: null, amenities: [], tariff: parseTariff("Y", "2시간", "40,000원", "30분", "5,000원"),
  coordinates: { latitude: 37.55, longitude: 126.97 },
};

test("기본요금, 초과요금, 계산할 수 없는 이용시간을 구분한다", () => {
  assert.equal(estimateFee(paid, 1), 40000);
  assert.equal(estimateFee(paid, 2), 40000);
  assert.equal(estimateFee(paid, 3), 50000);
  assert.equal(estimateFee(paid, 2.25), undefined);
  const basic = { ...paid, tariff: parseTariff("Y", "2시간", "40000", "", "") };
  assert.equal(estimateFee(basic, 2), 40000);
  assert.equal(estimateFee(basic, 3), undefined);
  assert.deepEqual(parseTariff("Y", "협의", "40000", "", ""), { kind: "unknown" });
  assert.deepEqual(parseTariff("Y", "2시간", "40000", "30분", "별도"), { kind: "unknown" });
});

test("무료 표시가 명확한 경우만 무료로 분류하고 예산과 인원을 검증한다", () => {
  const free = { ...paid, id: 2, tariff: parseTariff("N", "", "", "", "") };
  const unknown = { ...paid, id: 3, tariff: parseTariff("", "", "0", "", "") };
  const noCapacity = { ...free, id: 4, capacity: null };
  assert.equal(isFree(free), true);
  assert.equal(isFree(unknown), false);
  assert.deepEqual(parseTariff("N", "", "1000", "", ""), { kind: "unknown" });
  const criteria: Criteria = { type: "회의실", mode: "대중교통", useHours: 3, people: 40 };
  const candidates = [paid, free, unknown, noCapacity];
  assert.deepEqual(recommend(candidates, { ...criteria, totalBudget: 50000 }, false, "fee").map(({ facility }) => facility.id), [2, 1]);
  assert.deepEqual(recommend(candidates, { ...criteria, totalBudget: 49999 }, false, "fee").map(({ facility }) => facility.id), [2]);
  assert.deepEqual(recommend(candidates, { ...criteria, maxHourlyFee: 39999 }, false, "fee").map(({ facility }) => facility.id), [2]);
  assert.deepEqual(recommend(candidates, criteria, true, "time").map(({ facility }) => facility.id), [2]);
});

test("직선거리를 이동시간으로 쓰지 않고 이동시간 미검증 후보만 따로 반환한다", () => {
  const criteria: Criteria = { origin: "서울역", originCoordinates: { latitude: 37.55, longitude: 126.97 }, mode: "대중교통", maxMinutes: 20, people: 30 };
  const candidates = [paid, { ...paid, id: 2, capacity: null }, { ...paid, id: 3, capacity: 20 }];
  assert.deepEqual(recommend(candidates, criteria, false, "time"), []);
  const pending = unverifiedTravel(candidates, criteria, false, "time");
  assert.deepEqual(pending.map(({ facility }) => facility.id), [1]);
  assert.equal(pending[0].minutes, undefined);
  assert.ok(pending[0].distance !== undefined && pending[0].distance < 2);
  assert.equal(analyzeSearch(candidates, criteria, false).relaxations[0].next, undefined);
  for (const type of publicTypes) {
    const result = parseQuery(type + "을 찾아줘");
    assert.ok("criteria" in result);
    assert.equal(result.criteria.type, type);
  }
});

test("CSV 따옴표 및 인코딩, 잘못된 URL과 좌표를 검증한다", () => {
  assert.deepEqual(parseCsv('a,b\r\n"하나,둘","첫 줄\n둘째 ""줄"""\r\n'), [["a", "b"], ["하나,둘", '첫 줄\n둘째 "줄"']]);
  assert.throws(() => parseCsv('a,"unterminated'));
  assert.equal(readCsv(new Uint8Array([0xb0, 0xa1])).encoding, "CP949");
  assert.deepEqual(readCsv(new Uint8Array([0xb0, 0xa1])).rows, [["가"]]);
  assert.equal(safeWebsite("www.example.go.kr"), "https://www.example.go.kr/");
  for (const url of ["javascript:alert(1)", "https://user:pass@example.com", "https://example.com:1234", "http://127.0.0.1", "http://site.localhost", "https://example.com\\@other.com"]) {
    assert.equal(safeWebsite(url), undefined, url);
  }
  for (const pair of [["", ""], ["37", "999"], ["127", "37"], ["NaN", "127"]]) {
    assert.equal(coordinates(pair[0], pair[1]), undefined);
  }
});

test("시설 유형 정규화, 정원 누락, 최신 중복 기록 선택을 검증한다", () => {
  const headers = "개방시설명,개방장소명,개방시설유형구분,휴관일,평일운영시작시각,평일운영종료시각,주말운영시작시각,주말운영종료시각,유료사용여부,사용기준시간,사용료,초과사용단위시간,초과사용료,수용가능인원수,부대시설정보,신청방법구분,소재지도로명주소,소재지지번주소,관리기관명,사용안내전화번호,홈페이지주소,위도,경도,데이터기준일자,제공기관코드".split(",");
  const raw = ["테스트 시설", "테스트 센터", "회 의 실", "일", "09:00", "18:00", "00:00", "00:00", "N", "", "", "", "", "-3", "", "온라인", "서울특별시 예시로 1", "", "테스트 기관", "", "javascript:alert(1)", "127", "35", "2025-02-21", "001"];
  const newer = [...raw];
  newer[23] = "2026-02-21";
  const { facilities, stats } = normalizeCsv([headers, raw, newer]);
  assert.equal(stats.duplicates, 1);
  assert.equal(stats.rawTypes.회의실, 2);
  assert.equal(facilities.length, 1);
  assert.equal(facilities[0].capacity, null);
  assert.equal(facilities[0].coordinates, undefined);
  assert.equal(facilities[0].publicDetails?.website, undefined);
  assert.equal(facilities[0].publicDetails?.date, "2026-02-21");
  assert.equal(facilities[0].publicDetails?.weekday, "09:00–18:00");
  assert.equal(facilities[0].publicDetails?.weekend, undefined);
});
