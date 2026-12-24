import type { ActivityEntry } from "@/model";

/** Who made a change, and through which app: `Ada Lovelace via Claude`. */
export const nameAuthor = ({ author, app }: Pick<ActivityEntry, "author" | "app">) => (app ? `${author.name} via ${app}` : author.name);
