import { publicTypes, type Facility, type Tariff } from "./facility";

export function parseCsv(source: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        field += '"';
        index++;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field === "") {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\r" || char === "\n") {
      row.push(field);
      if (row.some(Boolean)) rows.push(row);
      row = [];
      field = "";
      if (char === "\r" && source[index + 1] === "\n") index++;
    } else field += char;
  }
  if (quoted) throw new Error("닫히지 않은 CSV 따옴표가 있습니다.");
  if (field !== "" || row.length) rows.push([...row, field]);
  return rows;
}

export function readCsv(bytes: Uint8Array) {
  let source: string;
  let encoding = "UTF-8";
  try {
    source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    source = new TextDecoder("euc-kr", { fatal: true }).decode(bytes);
    encoding = "CP949";
  }
  return { rows: parseCsv(source.replace(/^\uFEFF/u, "")), encoding };
}

function clean(value: string) {
  const text = value.trim().replace(/\s+/gu, " ");
  return /^(?:-|없음|null|n\/a)$/iu.test(text) ? "" : text;
}

function integer(value: string): number | undefined {
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/u.test(value)) return;
  const number = Number(value.replaceAll(",", ""));
  return Number.isSafeInteger(number) ? number : undefined;
}

function minutes(value: string) {
  const match = /^(\d+(?:\.\d+)?)\s*(시간|분)?$/u.exec(value);
  if (!match) return;
  const amount = Number(match[1]) * (match[2] === "분" ? 1 : 60);
  return Number.isSafeInteger(amount) && amount >= 0 ? amount : undefined;
}

export function parseTariff(flag: string, base: string, price: string, extra: string, surcharge: string): Tariff {
  const missingOvertime = !extra.trim() && !surcharge.trim();
  extra = clean(extra);
  surcharge = clean(surcharge);
  const baseMinutes = minutes(base);
  const baseFee = integer(price.replace(/\s*원$/u, ""));
  const extraMinutes = minutes(extra);
  const extraFee = integer(surcharge.replace(/\s*원$/u, ""));
  if (flag === "N" && (!price || baseFee === 0) && (!surcharge || extraFee === 0)) return { kind: "free" };
  if (flag !== "Y" || !baseMinutes || baseFee === undefined || (baseFee === 0 && !extraFee)) return { kind: "unknown" };
  if (extraMinutes && extraFee !== undefined) return { kind: "paid", baseMinutes, baseFee, extraMinutes, extraFee };
  if ((extra && extraMinutes === undefined) || (surcharge && extraFee === undefined) || extraMinutes || extraFee) return { kind: "unknown" };
  return missingOvertime && baseFee > 0
    ? { kind: "paid", baseMinutes, baseFee, proportionalReference: true }
    : { kind: "paid", baseMinutes, baseFee };
}

export function safeWebsite(value: string): string | undefined {
  if (!value || /[\s\\\u0000-\u001f]/u.test(value)) return;
  const candidate = /^[a-z][a-z\d+.-]*:/iu.test(value) ? value : "https://" + value;
  try {
    const url = new URL(candidate);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) return;
    if (!/^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z][a-z\d-]+$/iu.test(url.hostname)) return;
    if (/\.(?:localhost|local|internal|test|invalid)$/iu.test(url.hostname)) return;
    // Keep the public page path without query values, which can include contact details or tokens.
    url.search = "";
    url.hash = "";
    return url.href;
  } catch {
    return undefined;
  }
}

export function coordinates(latitude: string, longitude: string): Facility["coordinates"] {
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (lat >= 33 && lat <= 39 && lon >= 124 && lon <= 132) return { latitude: lat, longitude: lon };
}

function date(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return;
  const timestamp = Date.parse(value);
  if (Number.isFinite(timestamp) && new Date(timestamp).toISOString().startsWith(value)) return value;
}

function hours(start: string, end: string) {
  const valid = /^(?:(?:[01]?\d|2[0-3]):[0-5]\d|24:00)$/u;
  if (valid.test(start) && valid.test(end) && start !== end) return start + "–" + end;
}

const columns = [
  "개방시설명", "개방장소명", "개방시설유형구분", "휴관일",
  "평일운영시작시각", "평일운영종료시각", "주말운영시작시각", "주말운영종료시각",
  "유료사용여부", "사용기준시간", "사용료", "초과사용단위시간", "초과사용료", "수용가능인원수",
  "부대시설정보", "신청방법구분", "소재지도로명주소", "소재지지번주소", "관리기관명",
  "사용안내전화번호", "홈페이지주소", "위도", "경도", "데이터기준일자", "제공기관코드",
] as const;

export function normalizeCsv(rows: string[][]) {
  const [headers, ...records] = rows;
  const indexes = new Map(headers?.map((header, index) => [header.trim(), index]));
  for (const column of columns) {
    if (!indexes.has(column)) throw new Error("필수 컬럼 누락: " + column);
  }
  const names = new Map<string, Facility>();
  const rawTypes: Record<string, number> = Object.fromEntries(publicTypes.map((type) => [type, 0]));
  let duplicates = 0;
  let missingName = 0;
  const tariffFlags: Record<string, number> = {};
  for (const [index, row] of records.entries()) {
    if (row.length !== headers.length) throw new Error("CSV 열 개수 불일치: 레코드 " + (index + 1));
    const raw = (column: typeof columns[number]) => row[indexes.get(column)!];
    const get = (column: typeof columns[number]) => clean(raw(column));
    const type = publicTypes.find((value) => value === get("개방시설유형구분").normalize("NFKC").replace(/\s/gu, ""));
    if (!type) continue;
    rawTypes[type]++;
    const name = get("개방시설명");
    if (!name) { missingName++; continue; }
    const area = get("소재지도로명주소") || get("소재지지번주소");
    const agency = get("관리기관명") || undefined;
    const referenceDate = date(get("데이터기준일자"));
    const key = [type, name, area, get("개방장소명"), get("제공기관코드") || agency].map((value) => value?.normalize("NFKC").replace(/\s/gu, "")).join("|");
    const older = names.get(key);
    if (older) {
      duplicates++;
      if ((older.publicDetails?.date ?? "") >= (referenceDate ?? "")) continue;
    }
    const flag = get("유료사용여부").toUpperCase();
    tariffFlags[flag || "(blank)"] = (tariffFlags[flag || "(blank)"] ?? 0) + 1;
    names.set(key, {
      id: older?.id ?? index + 1,
      type, name, area, capacity: integer(get("수용가능인원수")) || null, fee: null,
      tariff: parseTariff(flag, get("사용기준시간"), get("사용료"), raw("초과사용단위시간"), raw("초과사용료")),
      coordinates: coordinates(get("위도"), get("경도")),
      amenities: get("부대시설정보").split("+").map((value) => value.trim()).filter(Boolean),
      publicDetails: {
        weekday: hours(get("평일운영시작시각"), get("평일운영종료시각")),
        weekend: hours(get("주말운영시작시각"), get("주말운영종료시각")),
        closed: get("휴관일") || undefined,
        application: get("신청방법구분") || undefined,
        agency,
        phone: /^(?:02|0[3-8]\d|15\d\d|16\d\d|18\d\d)[- ]?\d{3,4}[- ]?\d{4}$|^(?:15|16|18)\d{2}[- ]?\d{4}$/u.test(get("사용안내전화번호")) ? get("사용안내전화번호") : undefined,
        website: safeWebsite(get("홈페이지주소")),
        date: referenceDate,
      },
    });
  }
  const facilities = [...names.values()];
  const stats = {
    rows: records.length, columns: headers.length, rawTypes, duplicates, missingName, total: facilities.length, tariffFlags,
    types: Object.fromEntries(publicTypes.map((type) => [type, facilities.filter((facility) => facility.type === type).length])),
    missingCapacity: facilities.filter((facility) => facility.capacity === null).length,
    missingCoordinates: facilities.filter((facility) => !facility.coordinates).length,
    missingWebsite: facilities.filter((facility) => !facility.publicDetails?.website).length,
    missingDate: facilities.filter((facility) => !facility.publicDetails?.date).length,
    tariffs: Object.fromEntries(["free", "paid", "unknown"].map((kind) => [kind, facilities.filter((facility) => facility.tariff?.kind === kind).length])),
    dates: facilities.flatMap((facility) => facility.publicDetails?.date ?? []).sort(),
  };
  const { dates, ...counts } = stats;
  return { facilities, stats: { ...counts, oldest: dates[0], newest: dates.at(-1) } };
}
