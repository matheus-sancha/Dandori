import { readHeldBy, type HeldBy } from "../held-by";
import { writeViewAddress, type OpenTaskAddress } from "../task-address";
import type { Zoom } from "./time-line";

export const zooms = ["day", "week", "month"] as const satisfies Zoom[];

/** What the Gantt shows. It starts with weeks, only the critical path's links and no baseline, to stay calm. */
export type Shown = {
  zoom: Zoom;
  hasCriticalPath: boolean;
  hasAllLinks: boolean;
  /** The id of the baseline under the bars. */
  baseline?: string;
  /** Whose tasks it is limited to. */
  held?: HeldBy;
};

export const readShown = ({ zoom, critical, links, baseline, held }: Record<string, unknown>): Shown => ({
  zoom: zooms.find((known) => known === zoom) ?? "week",
  hasCriticalPath: critical !== "off",
  hasAllLinks: links === "all",
  baseline: typeof baseline === "string" ? baseline : undefined,
  held: readHeldBy(held),
});

/** Where the Gantt is, with what it shows and the task that is open. */
export const writeGanttAddress = (path: string, { zoom, hasCriticalPath, hasAllLinks, ...others }: Shown & OpenTaskAddress) =>
  writeViewAddress(path, {
    zoom: zoom === "week" ? undefined : zoom,
    critical: hasCriticalPath ? undefined : "off",
    links: hasAllLinks ? "all" : undefined,
    ...others,
  });
