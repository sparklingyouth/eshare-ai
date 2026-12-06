export const origins = ["서울역", "용산역", "시청역"] as const;
export const modes = ["대중교통", "도보", "자동차"] as const;
export const types = ["회의실", "체육시설", "강의실"] as const;
export type Origin = typeof origins[number];
export type Mode = typeof modes[number];
export type FacilityType = typeof types[number];

export type Facility = {
  id: number;
  name: string;
  area: string;
  type: FacilityType;
  capacity: number;
  fee: number | null;
  maxUseHours?: number;
  amenities: string[];
  position: [number, number];
  travel: Record<Origin, Record<Mode, number>>;
};

function travel(seoul: number[], yongsan: number[], cityHall: number[]): Facility["travel"] {
  const byMode = ([transit, walk, car]: number[]) => ({ 대중교통: transit, 도보: walk, 자동차: car });
  return { 서울역: byMode(seoul), 용산역: byMode(yongsan), 시청역: byMode(cityHall) };
}

export const facilities: Facility[] = [
  { id: 1, name: "중림 커뮤니티 회의실", area: "서울 중구 중림동", type: "회의실", capacity: 24, fee: 0, maxUseHours: 4, amenities: ["프로젝터", "Wi-Fi", "화이트보드"], position: [32, 30], travel: travel([8, 12, 6], [21, 44, 18], [15, 25, 10]) },
  { id: 2, name: "남산 시민회의실", area: "서울 중구 회현동", type: "회의실", capacity: 32, fee: 15000, amenities: ["프로젝터", "마이크", "엘리베이터"], position: [69, 39], travel: travel([14, 23, 9], [24, 55, 20], [12, 17, 8]) },
  { id: 3, name: "효창 열린회의실", area: "서울 용산구 효창동", type: "회의실", capacity: 20, fee: 0, amenities: ["Wi-Fi", "화이트보드"], position: [27, 70], travel: travel([18, 32, 13], [12, 19, 8], [27, 52, 23]) },
  { id: 4, name: "용산 생활체육관", area: "서울 용산구 한강로동", type: "체육시설", capacity: 40, fee: 0, amenities: ["탈의실", "주차장"], position: [46, 81], travel: travel([22, 46, 19], [8, 11, 6], [30, 63, 26]) },
  { id: 5, name: "정동 시민학습 강의실", area: "서울 중구 정동", type: "강의실", capacity: 36, fee: 20000, amenities: ["프로젝터", "Wi-Fi"], position: [53, 17], travel: travel([16, 29, 11], [26, 56, 21], [6, 9, 5]) },
  { id: 6, name: "남영 소회의실", area: "서울 용산구 남영동", type: "회의실", capacity: 12, fee: 5000, amenities: ["화이트보드"], position: [53, 65], travel: travel([11, 24, 9], [13, 25, 9], [22, 40, 16]) },
  { id: 7, name: "청파 주민회의실", area: "서울 용산구 청파동", type: "회의실", capacity: 16, fee: null, position: [38, 48], amenities: ["화이트보드"], travel: travel([13, 17, 8], [16, 30, 12], [21, 40, 15]) },
  { id: 8, name: "만리 주민회의실", area: "서울 중구 만리동", type: "회의실", capacity: 48, fee: 25000, maxUseHours: 3, position: [17, 21], amenities: ["프로젝터", "마이크"], travel: travel([27, 38, 15], [32, 52, 19], [23, 42, 16]) },
  { id: 9, name: "이촌 시민회의실", area: "서울 용산구 이촌동", type: "회의실", capacity: 56, fee: 30000, maxUseHours: 6, position: [71, 77], amenities: ["프로젝터", "마이크", "엘리베이터"], travel: travel([34, 58, 21], [18, 29, 12], [40, 70, 26]) },
];
