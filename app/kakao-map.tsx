"use client";

import { useEffect, useRef, useState } from "react";
import { loadKakaoMaps, MapLoadError, mapMessages, type KakaoClusterer, type KakaoMap, type KakaoMaps, type KakaoMarker, type MapIssue } from "../lib/kakao-maps";
import { validCoordinates, type Coordinates, type Place } from "../lib/places";

export type MapFacility = { id: number; name: string; coordinates?: Coordinates };
const center = { latitude: 36.2, longitude: 127.8 };

export default function KakaoMapPanel({ facilities, origin, selected, selection, onSelect }: {
  facilities: MapFacility[];
  origin?: Place;
  selected?: number;
  selection: number;
  onSelect: (id: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState<{ sdk: KakaoMaps; map: KakaoMap; clusterer?: KakaoClusterer }>();
  const [issue, setIssue] = useState<MapIssue>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const target = container.current;
    if (!target) return;
    let cancelled = false;
    let observer: ResizeObserver | undefined;
    loadKakaoMaps(process.env.NEXT_PUBLIC_KAKAO_MAP_KEY).then((sdk) => {
      if (cancelled) return;
      const map = new sdk.Map(target, {
        center: new sdk.LatLng(center.latitude, center.longitude), level: 13, scrollwheel: false,
      });
      observer = new ResizeObserver(() => map.relayout());
      observer.observe(target);
      const clusterer = sdk.MarkerClusterer
        ? new sdk.MarkerClusterer({ map, averageCenter: true, minLevel: 5 }) : undefined;
      setReady({ sdk, map, clusterer });
    }).catch((error: unknown) => {
      if (!cancelled) setIssue(error instanceof MapLoadError ? error.issue : "initialization");
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [attempt]);

  useEffect(() => {
    if (!ready) return;
    const { sdk, map } = ready;
    const points = facilities.flatMap(({ id, name, coordinates }) => validCoordinates(coordinates)
      ? [{ id, name, point: new sdk.LatLng(coordinates.latitude, coordinates.longitude) }] : []);
    const originPoint = validCoordinates(origin?.coordinates)
      ? new sdk.LatLng(origin.coordinates.latitude, origin.coordinates.longitude) : undefined;
    const bounds = new sdk.LatLngBounds();
    const markers = points.map(({ id, name, point }) => {
      bounds.extend(point);
      const marker = new sdk.Marker({ position: point, title: name });
      const select = () => onSelect(id);
      sdk.event.addListener(marker, "click", select);
      return { marker, select };
    });
    const cluster = points.length > 8 ? ready.clusterer : undefined;
    if (cluster) cluster.addMarkers(markers.map(({ marker }) => marker));
    else markers.forEach(({ marker }) => marker.setMap(map));
    let pin: KakaoMarker | undefined;
    if (originPoint) {
      bounds.extend(originPoint);
      const label = document.createElement("span");
      label.className = "kakao-origin-marker";
      label.textContent = "출발지";
      label.title = origin?.name ?? "";
      pin = new sdk.CustomOverlay({ position: originPoint, content: label, map, yAnchor: 1, zIndex: 3 });
    }
    if (points.length + Number(Boolean(originPoint)) > 1) {
      map.setBounds(bounds, 50);
      if (map.getLevel() < 3) map.setLevel(3);
    } else if (originPoint || points[0]) {
      map.setCenter(originPoint ?? points[0].point);
      map.setLevel(5);
    } else {
      map.setCenter(new sdk.LatLng(center.latitude, center.longitude));
      map.setLevel(13);
    }
    return () => {
      pin?.setMap(null);
      cluster?.clear();
      markers.forEach(({ marker, select }) => {
        sdk.event.removeListener(marker, "click", select);
        marker.setMap(null);
      });
    };
  }, [ready, facilities, origin, onSelect]);

  useEffect(() => {
    if (!ready || selected === undefined) return;
    const coordinates = facilities.find(({ id }) => id === selected)?.coordinates;
    if (validCoordinates(coordinates)) {
      if (ready.map.getLevel() > 5) ready.map.setLevel(5);
      ready.map.panTo(new ready.sdk.LatLng(coordinates.latitude, coordinates.longitude));
    }
  }, [ready, selected, selection, facilities]);

  return <div className="kakao-frame">
    <div className="map kakao-canvas" ref={container} aria-label="카카오 지도" />
    {ready ? <div className="kakao-zoom">
      <button type="button" aria-label="지도 확대" onClick={() => ready.map.setLevel(Math.max(1, ready.map.getLevel() - 1))}>+</button>
      <button type="button" aria-label="지도 축소" onClick={() => ready.map.setLevel(Math.min(14, ready.map.getLevel() + 1))}>−</button>
    </div> : <div className="kakao-status" role="status">
      <p>{issue ? mapMessages[issue] : "카카오 지도를 불러오는 중입니다."}</p>
      {issue && issue !== "unconfigured" && <button type="button" className="source-switch" onClick={() => { setIssue(undefined); setAttempt(attempt + 1); }}>지도 다시 불러오기</button>}
    </div>}
  </div>;
}
