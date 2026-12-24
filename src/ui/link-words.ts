import type { Dependency } from "@/model";

/** Says how one task waits on another: "Finish to Start, 2 days later". */
export function describeLink({ type, delay }: Pick<Dependency, "type" | "delay">): string {
  if (delay === 0) return type;
  const days = Math.abs(delay) === 1 ? "1 day" : `${Math.abs(delay)} days`;
  return `${type}, ${days} ${delay > 0 ? "later" : "earlier"}`;
}
