import type { Coordinates } from "./places";

export const origins = ["서울역", "용산역", "시청역"] as const;
export const modes = ["대중교통", "도보", "자동차"] as const;
export const publicTypes = ["회의실", "강의실", "강당", "다목적실", "전시실"] as const;
export const types = [...publicTypes, "체육시설"] as const;
export type Origin = typeof origins[number];
export type Mode = typeof modes[number];
export type FacilityType = typeof types[number];

export type Tariff =
  | { kind: "free" | "unknown" }
  | { kind: "paid"; baseMinutes: number; baseFee: number; extraMinutes?: number; extraFee?: number; proportionalReference?: true };

export type Facility = {
  id: number;
  name: string;
  area: string;
  type: FacilityType;
  capacity: number | null;
  fee: number | null;
  tariff?: Tariff;
  maxUseHours?: number;
  amenities: string[];
  position?: [number, number];
  travel?: Record<Origin, Record<Mode, number>>;
  coordinates?: Coordinates;
  publicDetails?: {
    weekday?: string;
    weekend?: string;
    closed?: string;
    application?: string;
    agency?: string;
    phone?: string;
    website?: string;
    date?: string;
  };
};

export function isFree(facility: Facility) {
  return facility.tariff ? facility.tariff.kind === "free" : facility.fee === 0;
}

export function mapPosition(facility: Facility): [number, number] | undefined {
  return facility.position;
}

export function estimateFee(facility: Facility, hours: number | undefined): number | undefined {
  if (isFree(facility)) return 0;
  if (hours === undefined) return undefined;
  const tariff = facility.tariff;
  if (!tariff) return facility.fee === null ? undefined : Math.round(facility.fee * hours);
  if (tariff.kind !== "paid") return undefined;
  const extra = hours * 60 - tariff.baseMinutes;
  if (extra <= 0) return tariff.baseFee;
  if (tariff.extraMinutes === undefined || tariff.extraFee === undefined) return undefined;
  const blocks = extra / tariff.extraMinutes;
  const rounded = Math.round(blocks);
  if (Math.abs(blocks - rounded) > 1e-8) return undefined;
  const total = tariff.baseFee + rounded * tariff.extraFee;
  return Number.isSafeInteger(total) ? total : undefined;
}

export type FeeQuote =
  | { status: "free" }
  | { status: "calculated"; amount: number }
  | { status: "reference"; amount: number }
  | { status: "unknown"; needsDuration: boolean };

export function feeQuote(facility: Facility, hours: number | undefined): FeeQuote {
  if (isFree(facility)) return { status: "free" };
  const tariff = facility.tariff;
  if (hours === undefined || !Number.isFinite(hours) || hours <= 0) {
    return { status: "unknown", needsDuration: hours === undefined && (tariff?.kind === "paid" || facility.fee !== null) };
  }
  const calculated = estimateFee(facility, hours);
  if (calculated !== undefined) return { status: "calculated", amount: calculated };
  if (tariff?.kind === "paid" && tariff.proportionalReference &&
    tariff.extraMinutes === undefined && tariff.extraFee === undefined &&
    Number.isSafeInteger(tariff.baseMinutes) && tariff.baseMinutes > 0 &&
    Number.isSafeInteger(tariff.baseFee) && tariff.baseFee > 0 && hours * 60 > tariff.baseMinutes) {
    const amount = Math.round((hours * 60 / tariff.baseMinutes) * tariff.baseFee);
    if (Number.isSafeInteger(amount)) return { status: "reference", amount };
  }
  return { status: "unknown", needsDuration: false };
}
