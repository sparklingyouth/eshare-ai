import { origins, type Facility, type Mode, type Origin } from "./facility";

export function travelMinutes(facility: Facility, origin: string | undefined, mode: Mode) {
  // Only the explicitly selected demo data supplies travel times today.
  if (!origins.some((demoOrigin) => demoOrigin === origin)) return undefined;
  return facility.travel?.[origin as Origin]?.[mode];
}
