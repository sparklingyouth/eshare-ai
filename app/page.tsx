import FacilitySearch from "./facility-search";
import { loadPublicFacilities } from "../lib/public-provider";

export const dynamic = "force-dynamic";

export default async function Home() {
  const facilities = await loadPublicFacilities();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short" }).format(new Date());
  return <FacilitySearch publicFacilities={facilities} today={today} />;
}
