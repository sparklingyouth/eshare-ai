import type { Metadata } from "next";
import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "공유누리 메이트 | 맞춤형 공공자원 검색 도우미",
  applicationName: "공유누리 메이트 (eShare Mate)",
  description: "당신에게 꼭 맞는 공공자원 검색 파트너. 공개 공공데이터를 활용한 독립적인 공모전 시제품입니다.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ko"><body>{children}</body></html>;
}
