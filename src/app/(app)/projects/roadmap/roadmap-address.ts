import type { Zoom } from "../[projectId]/gantt/time-line";
import { writeViewAddress } from "../[projectId]/task-address";

export const zooms = ["week", "month", "quarter"] as const satisfies Zoom[];
export type RoadmapZoom = (typeof zooms)[number];

/** Reads what a column stands for from the address. It starts with months, because projects take longer than tasks. */
export const readZoom = (zoom: unknown): RoadmapZoom => zooms.find((known) => known === zoom) ?? "month";

export const writeRoadmapAddress = (zoom: RoadmapZoom) => writeViewAddress("/projects/roadmap", { zoom: zoom === "month" ? undefined : zoom });
