import type { Facility } from "./facility";

export const facilities: Facility[] = [
  { id: 1, name: "중림 커뮤니티 회의실", area: "서울 중구 중림동", type: "회의실", capacity: 24, fee: 0, maxUseHours: 4, amenities: ["프로젝터", "Wi-Fi", "화이트보드"], position: [32, 30] },
  { id: 2, name: "남산 시민회의실", area: "서울 중구 회현동", type: "회의실", capacity: 32, fee: 15000, amenities: ["프로젝터", "마이크", "엘리베이터"], position: [69, 39] },
  { id: 3, name: "효창 열린회의실", area: "서울 용산구 효창동", type: "회의실", capacity: 20, fee: 0, amenities: ["Wi-Fi", "화이트보드"], position: [27, 70] },
  { id: 4, name: "용산 생활체육관", area: "서울 용산구 한강로동", type: "체육시설", capacity: 40, fee: 0, amenities: ["탈의실", "주차장"], position: [46, 81] },
  { id: 5, name: "정동 시민학습 강의실", area: "서울 중구 정동", type: "강의실", capacity: 36, fee: 20000, amenities: ["프로젝터", "Wi-Fi"], position: [53, 17] },
  { id: 6, name: "남영 소회의실", area: "서울 용산구 남영동", type: "회의실", capacity: 12, fee: 5000, amenities: ["화이트보드"], position: [53, 65] },
  { id: 7, name: "청파 주민회의실", area: "서울 용산구 청파동", type: "회의실", capacity: 16, fee: null, position: [38, 48], amenities: ["화이트보드"] },
  { id: 8, name: "만리 주민회의실", area: "서울 중구 만리동", type: "회의실", capacity: 48, fee: 25000, maxUseHours: 3, position: [17, 21], amenities: ["프로젝터", "마이크"] },
  { id: 9, name: "이촌 시민회의실", area: "서울 용산구 이촌동", type: "회의실", capacity: 56, fee: 30000, maxUseHours: 6, position: [71, 77], amenities: ["프로젝터", "마이크", "엘리베이터"] },
];
