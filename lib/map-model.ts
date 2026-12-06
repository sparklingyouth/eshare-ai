import { validCoordinates, type Coordinates } from "./places";

type MapEntry = { id: number; name: string; address: string; details: string; fee: string; coordinates?: Coordinates };
export type MapMarker = Omit<MapEntry, "coordinates"> & { rank: number; coordinates: Coordinates };

export function mapMarkers(entries: MapEntry[]): MapMarker[] {
  return entries.flatMap((entry, index) => validCoordinates(entry.coordinates)
    ? [{ ...entry, rank: index + 1, coordinates: entry.coordinates }]
    : []);
}

export const osmTiles = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const osmCopyright = "https://www.openstreetmap.org/copyright";
