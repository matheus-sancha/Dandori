import type { Dependency } from "@/model";
import { describeShift } from "./day";

/** Says how one task waits on another: "Finish to Start, 2 days later". */
export function describeLink({ type, delay }: Pick<Dependency, "type" | "delay">): string {
  return delay === 0 ? type : `${type}, ${describeShift(delay)}`;
}
