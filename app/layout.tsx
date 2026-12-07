import type { Metadata } from "next";
import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "공공이음 | 맞춤형 공공자원 추천 서비스",
  applicationName: "공공이음 (Gonggong Ieum)",
  description: "국민과 공공자원을 잇다. 공공데이터포털 전국공공시설개방정보표준데이터를 활용한 독립적인 공공시설 맞춤 추천 서비스입니다.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ko"><body>{children}</body></html>;
}
