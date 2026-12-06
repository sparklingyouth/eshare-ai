type Point = object;
type Bounds = { extend: (point: Point) => void };
export type KakaoMap = {
  setBounds: (bounds: Bounds, padding?: number) => void;
  setCenter: (point: Point) => void;
  panTo: (point: Point) => void;
  getLevel: () => number;
  setLevel: (level: number) => void;
  relayout: () => void;
};
export type KakaoMarker = { setMap: (map: KakaoMap | null) => void };
export type KakaoClusterer = { addMarkers: (markers: KakaoMarker[]) => void; clear: () => void };
export type KakaoMaps = {
  load: (ready: () => void) => void;
  Map: new (element: HTMLElement, options: { center: Point; level: number; scrollwheel: boolean }) => KakaoMap;
  LatLng: new (latitude: number, longitude: number) => Point;
  LatLngBounds: new () => Bounds;
  Marker: new (options: { position: Point; map?: KakaoMap; title?: string }) => KakaoMarker;
  MarkerClusterer?: new (options: { map: KakaoMap; averageCenter: boolean; minLevel: number }) => KakaoClusterer;
  CustomOverlay: new (options: { position: Point; content: HTMLElement; map: KakaoMap; yAnchor: number; zIndex: number }) => KakaoMarker;
  event: {
    addListener: (target: KakaoMarker, event: "click", callback: () => void) => void;
    removeListener: (target: KakaoMarker, event: "click", callback: () => void) => void;
  };
};

export type MapIssue = "unconfigured" | "script" | "initialization" | "timeout";
export class MapLoadError extends Error {
  constructor(public readonly issue: MapIssue) {
    super(issue);
  }
}

export const mapMessages: Record<MapIssue, string> = {
  unconfigured: "지도 JavaScript 키가 설정되지 않았습니다.",
  script: "카카오 지도 SDK를 불러오지 못했습니다. 네트워크, 지도 키와 허용 도메인을 확인해 주세요.",
  initialization: "카카오 지도를 초기화할 수 없습니다. 지도 활성화 상태와 JavaScript 키의 허용 도메인을 확인해 주세요.",
  timeout: "카카오 지도 연결 시간이 초과됐습니다. 네트워크와 허용 도메인을 확인해 주세요.",
};

type SdkEnvironment = {
  document: Document;
  getMaps: () => KakaoMaps | undefined;
  timeout?: number;
};

let loading: Promise<KakaoMaps> | undefined;

export function requestMapSdk(key: string | undefined, { document, getMaps, timeout = 8000 }: SdkEnvironment) {
  if (!key?.trim()) return Promise.reject(new MapLoadError("unconfigured"));
  return new Promise<KakaoMaps>((resolve, reject) => {
    let settled = false;
    let script: HTMLScriptElement | undefined;
    const finish = (outcome: KakaoMaps | MapLoadError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (script) {
        script.onload = null;
        script.onerror = null;
      }
      if (outcome instanceof MapLoadError) {
        script?.remove();
        reject(outcome);
      } else resolve(outcome);
    };
    const timer = setTimeout(() => finish(new MapLoadError("timeout")), timeout);
    function initialize() {
      if (settled) return;
      const maps = getMaps();
      if (!maps || typeof maps.load !== "function") return finish(new MapLoadError("initialization"));
      try {
        maps.load(() => finish(typeof maps.Map === "function" ? maps : new MapLoadError("initialization")));
      } catch {
        finish(new MapLoadError("initialization"));
      }
    }
    if (getMaps()) return initialize();
    const url = new URL("https://dapi.kakao.com/v2/maps/sdk.js");
    url.searchParams.set("appkey", key.trim());
    url.searchParams.set("autoload", "false");
    url.searchParams.set("libraries", "clusterer");
    script = document.createElement("script");
    script.async = true;
    script.src = url.href;
    script.onload = initialize;
    script.onerror = () => finish(new MapLoadError("script"));
    document.head.append(script);
  });
}

export function loadKakaoMaps(key: string | undefined) {
  if (!loading) {
    loading = requestMapSdk(key, {
      document,
      getMaps: () => (window as Window & { kakao?: { maps?: KakaoMaps } }).kakao?.maps,
    }).catch((error: unknown) => {
      loading = undefined;
      throw error;
    });
  }
  return loading;
}
