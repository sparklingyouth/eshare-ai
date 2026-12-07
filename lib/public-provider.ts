import snapshot from "../data/public-facilities.json";
import type { Facility } from "./facility";

export function loadPublicFacilities(): Facility[] | null {
  return Array.isArray(snapshot) && snapshot.length > 0 ? snapshot as Facility[] : null;
}
