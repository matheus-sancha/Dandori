import type { Tag } from "@/model";
import { database } from "./database";

/** Every tag, by name. All projects share them, so everyone who uses Dandori may see them. */
export async function listTags(): Promise<Tag[]> {
  const { rows } = await database().query<Tag>("select id, name, color from dandori.tags order by lower(name)");
  return rows;
}
