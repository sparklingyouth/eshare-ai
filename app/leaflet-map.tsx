"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import type {} from "leaflet.markercluster";
import { osmCopyright, osmTiles, type MapMarker } from "../lib/map-model";
import { validCoordinates, type Coordinates, type Place } from "../lib/places";

const initialCenter: L.LatLngTuple = [36.2, 127.8];
const latLng = ({ latitude, longitude }: Coordinates): L.LatLngTuple => [latitude, longitude];

function popup(name: string, lines: string[]) {
  const content = document.createElement("div");
  const heading = document.createElement("strong");
  heading.textContent = name;
  content.append(heading);
  for (const line of lines.filter(Boolean)) {
    const detail = document.createElement("div");
    detail.textContent = line;
    content.append(detail);
  }
  return content;
}

type MapState = {
  map: L.Map;
  cluster: L.MarkerClusterGroup;
  originLayer: L.LayerGroup;
  markers: Map<number, L.Marker>;
};

export default function LeafletMapPanel({ facilities, origin, selected, selection, onSelect }: {
  facilities: MapMarker[];
  origin?: Place;
  selected?: number;
  selection: number;
  onSelect: (id: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<MapState>();
  const [notice, setNotice] = useState<"loading" | "tiles" | "unavailable">("loading");

  useEffect(() => {
    const target = container.current;
    if (!target) return;
    let cancelled = false;
    let map: L.Map | undefined;
    let resize: ResizeObserver | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let loaded = false;
    void import("leaflet.markercluster").then(() => {
      if (cancelled) return;
      map = L.map(target, { scrollWheelZoom: false, maxZoom: 19, minZoom: 4 }).setView(initialCenter, 6);
      map.attributionControl.setPrefix(false);
      const tiles = L.tileLayer(osmTiles, {
        maxZoom: 19, referrerPolicy: "strict-origin-when-cross-origin",
        attribution: `© <a href="${osmCopyright}">OpenStreetMap contributors</a>`,
      });
      tiles.on("tileload", () => {
        loaded = true;
        clearTimeout(timer);
        if (!cancelled) setNotice("tiles");
      });
      tiles.on("tileerror", () => {
        if (!loaded && !cancelled) setNotice("unavailable");
      });
      timer = setTimeout(() => {
        if (!loaded && !cancelled) setNotice("unavailable");
      }, 8000);
      tiles.addTo(map);
      const cluster = L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 48 }).addTo(map);
      const originLayer = L.layerGroup().addTo(map);
      resize = new ResizeObserver(() => map?.invalidateSize({ pan: false }));
      resize.observe(target);
      setState({ map, cluster, originLayer, markers: new Map() });
    }).catch(() => {
      if (!cancelled) setNotice("unavailable");
      clearTimeout(timer);
      map?.remove();
      map = undefined;
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      resize?.disconnect();
      map?.remove();
    };
  }, []);

  useEffect(() => {
    if (!state) return;
    const { map, cluster, originLayer, markers } = state;
    cluster.clearLayers();
    originLayer.clearLayers();
    markers.clear();
    const positions: L.LatLngTuple[] = [];
    for (const facility of facilities) {
      const position = latLng(facility.coordinates);
      positions.push(position);
      const marker = L.marker(position, {
        title: `${facility.rank}. ${facility.name}`,
        icon: L.divIcon({ className: "facility-map-pin", html: String(facility.rank), iconSize: [34, 34], iconAnchor: [17, 17], popupAnchor: [0, -12] }),
      }).bindPopup(popup(facility.name, [facility.address, facility.details, facility.fee]));
      marker.on("click", () => onSelect(facility.id));
      marker.on("keypress", (event: L.LeafletKeyboardEvent) => {
        if (event.originalEvent.key === "Enter") onSelect(facility.id);
      });
      markers.set(facility.id, marker);
    }
    cluster.addLayers([...markers.values()]);
    if (origin && validCoordinates(origin.coordinates)) {
      const position = latLng(origin.coordinates);
      positions.push(position);
      L.marker(position, {
        title: `출발지 ${origin.name}`, zIndexOffset: 1000,
        icon: L.divIcon({ className: "origin-map-pin", html: "출발지", iconSize: [56, 28], iconAnchor: [28, 14], popupAnchor: [0, -12] }),
      }).bindPopup(popup(origin.name, [origin.address, origin.source?.label ?? ""])).addTo(originLayer);
    }
    if (positions.length === 0) map.setView(initialCenter, 6, { animate: false });
    else if (positions.length === 1) map.setView(positions[0], 14, { animate: false });
    else map.fitBounds(L.latLngBounds(positions), { padding: [32, 32], maxZoom: 15, animate: false });
  }, [state, facilities, origin, onSelect]);

  useEffect(() => {
    if (!state || selected === undefined) return;
    const marker = state.markers.get(selected);
    if (!marker) return;
    let current = true;
    state.cluster.zoomToShowLayer(marker, () => {
      if (current) marker.openPopup();
    });
    return () => { current = false; };
  }, [state, facilities, selected, selection]);

  return <div className="leaflet-frame">
    <div className="map leaflet-canvas" ref={container} aria-label="공공시설 지도" />
    {notice !== "tiles" && <p className="leaflet-status" role="status">{notice === "loading"
      ? "지도를 불러오는 중입니다."
      : "지도 배경을 불러오지 못했습니다. 시설 상세 정보는 목록에서 확인할 수 있습니다."}</p>}
  </div>;
}
