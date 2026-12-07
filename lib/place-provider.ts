import stations from "../data/station-coordinates.json";
import landmarks from "../data/landmark-coordinates.json";
import { originCategories, placeQuery, placeSearchKey as compact, validCoordinates, type OriginCategory, type Place, type RegisteredOrigin } from "./places";
import { loadPublicFacilities } from "./public-provider";

export interface PlaceProvider {
  search(query: string): Promise<Place[]>;
}

const isCategory = (value: string | number): value is OriginCategory => Object.hasOwn(originCategories, value);

const index: RegisteredOrigin[] = stations.flatMap(([id, name, area, latitude, longitude, category]) => {
  const coordinates = { latitude: Number(latitude), longitude: Number(longitude) };
  if (!validCoordinates(coordinates) || !isCategory(category)) return [];
  const region = String(area).split(" ")[0];
  return [{
    id: String(id), name: String(name), address: String(area), coordinates, category,
    aliases: [...new Set([`${area} ${name}`, `${region} ${name}`, `${name} ${region}`])],
    source: { label: "위키데이터 공개 좌표", url: `https://www.wikidata.org/wiki/${id}` },
  }];
});

export const stationProvider: PlaceProvider = {
  async search(input) {
    const query = placeQuery(input);
    if (!query) return [];
    const key = compact(query);
    return index.filter(({ name, aliases }) => [name, ...aliases].some((alias) => compact(alias) === key));
  },
};

const addressKeys = (address: string) => {
  const core = address.replace(/\s*\([^)]*\)\s*$/u, "").trim();
  const road = core.match(/(?:^|\s)(\S+(?:대로|로|길)\s+(?:지하\s+)?\d+(?:-\d+)?)$/u)?.[1];
  return [address, core, ...(road ? [road] : [])].map(compact);
};

const landmarkOrigins: RegisteredOrigin[] = landmarks.flatMap(({ addressSource: _addressSource, ...place }) =>
  validCoordinates(place.coordinates) && isCategory(place.category)
    ? [{ ...place, category: place.category }]
    : []);

export const registeredOrigins: RegisteredOrigin[] = [...index, ...landmarkOrigins];

const landmarkIndex = landmarkOrigins.map((place) => ({
  place, keys: [place.name, ...place.aliases].map(compact).concat(addressKeys(place.address)),
}));

const facilityIndex = (loadPublicFacilities() ?? []).flatMap((facility) => {
  if (!facility.area || !validCoordinates(facility.coordinates)) return [];
  const place: Place = {
    id: "facility-" + facility.id, name: facility.name, address: facility.area, coordinates: facility.coordinates,
    source: { label: "공공데이터포털 개방시설 좌표", url: "https://www.data.go.kr/data/15013117/standard.do" },
  };
  return [{ place, name: compact(place.name), addresses: addressKeys(place.address), agency: facility.publicDetails?.agency }];
});

export const placeResultLimit = 20;

export const localPlaceProvider: PlaceProvider = {
  async search(input) {
    const query = placeQuery(input);
    if (!query) return [];
    const key = compact(query);
    const exact = [
      ...await stationProvider.search(query),
      ...landmarkIndex.filter(({ keys }) => keys.includes(key)).map(({ place }) => place),
      ...facilityIndex.filter(({ name, addresses }) => name === key || addresses.includes(key)).map(({ place }) => place),
    ];
    const related = exact.length ? [] : facilityIndex.flatMap(({ place, agency }) =>
      agency && compact(agency) === key ? [{ ...place, matchedAgency: agency }] : []);
    const matches = exact.length ? exact : related.length ? related : key.length >= 4
      ? facilityIndex.filter(({ name }) => name.includes(key)).map(({ place }) => place)
      : [];
    const unique = new Map(matches.map((place) => [
      [compact(place.name), compact(place.address), place.coordinates.latitude, place.coordinates.longitude].join("|"), place,
    ]));
    return [...unique.values()].slice(0, placeResultLimit);
  },
};
