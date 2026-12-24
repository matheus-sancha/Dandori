import type { TagColor } from "@/model";

/** The style that gives a tag its colour, wherever it is shown. */
export const tagColor = (color: TagColor) => ({ background: `var(--tag-${color})`, color: `var(--on-tag-${color})` });
