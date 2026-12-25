import type { Authorship } from "@/model";

/** Who made a change, and through which app: `Ada Lovelace via Claude`. */
export const nameAuthor = ({ author, app }: Authorship) => (app ? `${author.name} via ${app}` : author.name);
