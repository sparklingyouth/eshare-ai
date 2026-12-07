import FacilitySearch from "./facility-search";
import { registeredOrigins } from "../lib/place-provider";
import { loadPublicFacilities } from "../lib/public-provider";

export const dynamic = "force-dynamic";

export default async function Home() {
  const facilities = loadPublicFacilities();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short" }).format(new Date());
  return <FacilitySearch publicFacilities={facilities} today={today} origins={registeredOrigins} />;
}
