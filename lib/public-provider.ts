import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Facility } from "./facility";

export async function loadPublicFacilities(): Promise<Facility[] | null> {
  try {
    const text = await readFile(join(process.cwd(), "data", "public-facilities.json"), "utf8");
    const data: unknown = JSON.parse(text);
    if (!Array.isArray(data) || !data.length) throw new Error("Empty public facility snapshot");
    return data as Facility[];
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") {
      console.error("Failed to read public facility snapshot", error);
    }
    return null;
  }
}
