import { writeViewAddress, type OpenTaskAddress } from "../task-address";
import { zooms, type Zoom } from "./time-line";

/** What the Gantt shows. It starts with weeks and only the critical path's links, to stay calm. */
export type Shown = { zoom: Zoom; hasCriticalPath: boolean; hasAllLinks: boolean };

export const readShown = ({ zoom, critical, links }: Record<string, unknown>): Shown => ({
  zoom: zooms.find((known) => known === zoom) ?? "week",
  hasCriticalPath: critical !== "off",
  hasAllLinks: links === "all",
});

/** Where the Gantt is, with what it shows and the task that is open. */
export const writeGanttAddress = (path: string, { zoom, hasCriticalPath, hasAllLinks, ...open }: Shown & OpenTaskAddress) =>
  writeViewAddress(path, {
    zoom: zoom === "week" ? undefined : zoom,
    critical: hasCriticalPath ? undefined : "off",
    links: hasAllLinks ? "all" : undefined,
    ...open,
  });
