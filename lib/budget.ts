type Ceiling = { amount: number; exclusive: boolean };

const money = /(?:[+-]\s*)?(?:\d[\d,.]*(?:\s*만(?:\s*\d[\d,.]*(?:\s*천(?:\s*\d[\d,.]*)?)?)?|\s*천(?:\s*\d[\d,.]*)?)?|[영공일이삼사오육칠팔구십백천만]+(?:\s+[영공일이삼사오육칠팔구십백천만]+)*)\s*원/gu;
const prefix = /((?:1\s*)?시간\s*당)(?:\s*(?:최대|이용\s*요금|요금))*(?:은|는|이(?=\s))?\s*(?::\s*)?|(?:총\s*(?:(?:이용\s*)?(?:예산|요금|비용)|(?=[+-]?\s*[\d,.영공일이삼사오육칠팔구십백천만\s]+원))|예산)(?:은|는|이(?=\s))?\s*(?::\s*)?(?:최대\s*)?/gu;
const suffix = /^\s*(이내|이하|미만|까지|(?:을|를)?\s*넘지\s*않)/u;
const sinoDigits = "영일이삼사오육칠팔구";
const sinoUnits: Record<string, number> = { 십: 10, 백: 100, 천: 1000 };
const zero = BigInt(0);

function amountPart(value: string, scale: bigint): bigint | undefined {
  if (/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/u.test(value)) {
    const [integer, fraction = ""] = value.replaceAll(",", "").split(".");
    const denominator = BigInt(10) ** BigInt(fraction.length);
    const numerator = BigInt(integer + fraction) * scale;
    return numerator % denominator === zero ? numerator / denominator : undefined;
  }
  if (!/^[영공일이삼사오육칠팔구십백천]+$/u.test(value)) return;
  if (value === "영" || value === "공") return zero;
  let previousUnit = 10000;
  let sum = 0;
  let digit: number | undefined;
  for (const character of value) {
    const nextDigit = sinoDigits.indexOf(character);
    if (nextDigit > 0 && digit === undefined) {
      digit = nextDigit;
      continue;
    }
    const unit = sinoUnits[character];
    if (!unit || unit >= previousUnit) return;
    sum += (digit ?? 1) * unit;
    digit = undefined;
    previousUnit = unit;
  }
  return BigInt(sum + (digit ?? 0)) * scale;
}

function readWon(token: string) {
  const text = token.replace(/\s/gu, "").replace(/^\+|원$/gu, "");
  const [first, remainder = "", extra] = text.split("만");
  if (extra !== undefined) return;
  const high = text.includes("만") ? amountPart(first || "일", BigInt(10000)) : zero;
  const rest = text.includes("만") ? remainder : first;
  const thousands = /^(\d[\d,.]*)천(.*)$/u.exec(rest);
  const middle = thousands ? amountPart(thousands[1], BigInt(1000)) : zero;
  const units = thousands ? thousands[2] : rest;
  const low = units ? amountPart(units, BigInt(1)) : zero;
  if (high === undefined || middle === undefined || low === undefined) return;
  const total = high + middle + low;
  return total <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(total) : undefined;
}

export const budgetError = "예산을 0원 이상의 금액으로 입력해 주세요. 예: 시간당 5,000원, 총 5만 5천 원";
export const budgetBoundary = (amount: number, exclusive = false) =>
  `${amount.toLocaleString("ko-KR")}원 ${exclusive ? "미만" : "이하"}`;

function tighter(current: Ceiling | undefined, next: Ceiling): Ceiling {
  const maximum = ({ amount, exclusive }: Ceiling) => amount - Number(exclusive);
  return !current || maximum(next) < maximum(current) ? next : current;
}

export function parseBudgets(query: string) {
  const amounts = new Map(Array.from(query.matchAll(money), (match) => [match.index, match[0]]));
  let hourly: Ceiling | undefined;
  let total: Ceiling | undefined;
  for (const match of query.matchAll(prefix)) {
    const start = match.index + match[0].length;
    const token = amounts.get(start);
    if (!token) return { error: budgetError };
    amounts.delete(start);
    const amount = readWon(token);
    if (amount === undefined) return { error: budgetError };
    const bound = { amount, exclusive: suffix.exec(query.slice(start + token.length))?.[1] === "미만" };
    if (match[1]) hourly = tighter(hourly, bound);
    else total = tighter(total, bound);
  }
  for (const [start, token] of amounts) {
    const upper = suffix.exec(query.slice(start + token.length));
    if (!upper && !/최대\s*$/u.test(query.slice(0, start))) continue;
    const amount = readWon(token);
    if (amount === undefined) return { error: budgetError };
    total = tighter(total, { amount, exclusive: upper?.[1] === "미만" });
  }
  return {
    criteria: {
      maxHourlyFee: hourly?.amount,
      totalBudget: total?.amount,
      ...(hourly?.exclusive ? { hourlyFeeExclusive: true } : {}),
      ...(total?.exclusive ? { totalBudgetExclusive: true } : {}),
    },
  };
}
