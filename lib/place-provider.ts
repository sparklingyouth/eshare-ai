import stations from "../data/station-coordinates.json";
import { placeQuery, validCoordinates, type Place } from "./places";

export interface PlaceProvider {
  search(query: string): Promise<Place[]>;
}

const index: Place[] = stations.flatMap(([id, name, area, latitude, longitude]) => {
  const coordinates = { latitude: Number(latitude), longitude: Number(longitude) };
  if (!validCoordinates(coordinates)) return [];
  return [{
    id: String(id), name: String(name), address: String(area), coordinates,
    source: { label: "위키데이터 공개 좌표", url: `https://www.wikidata.org/wiki/${id}` },
  }];
});

const compact = (value: string) => value.toLocaleLowerCase("ko-KR").replace(/[ ()]/gu, "");

export const stationProvider: PlaceProvider = {
  async search(input) {
    const query = placeQuery(input);
    if (!query) return [];
    const key = compact(query);
    return index.filter(({ name, address }) => {
      const region = address.split(" ")[0];
      return [name, `${address} ${name}`, `${region} ${name}`, `${name} ${region}`].some((alias) => compact(alias) === key);
    });
  },
};
