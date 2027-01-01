"use client";

import { useEffect, useRef, useState } from "react";
import type { AgentWork } from "@/model";
import styles from "./signals.module.css";

type Point = [x: number, y: number];
type Signal = { key: string; path: string; length: number };

/** How far below the top of its place a card that hangs meets its line. */
const hook = 44;

/**
 * A pulse from each agent to those it was in touch with, along the lines of the chart that this is in. Two agents without a
 * line between them get none. It lies under the cards, so a pulse goes behind those it passes.
 */
export function Signals({ agents }: { agents: AgentWork[] }) {
  const root = useRef<SVGSVGElement>(null);
  const [signals, setSignals] = useState<Signal[]>([]);
  useEffect(() => {
    const sheet = root.current!.parentElement!;
    // The cards move when the window changes and when one of them opens.
    const watcher = new ResizeObserver(() => setSignals(listSignals(sheet, agents)));
    for (const element of [sheet, ...sheet.querySelectorAll("[data-agent] > div")]) watcher.observe(element);
    return () => watcher.disconnect();
  }, [agents]);
  return (
    <svg ref={root} className={styles.signals} aria-hidden="true">
      {signals.map(({ key, path, length }) => (
        <path key={key} d={path} style={{ "--length": length } as React.CSSProperties} />
      ))}
    </svg>
  );
}

function listSignals(sheet: HTMLElement, agents: AgentWork[]): Signal[] {
  return agents.flatMap(({ agent, contacts }) =>
    contacts.flatMap(({ to }) => {
      const points = route(sheet, listChiefs(agents, agent.id), listChiefs(agents, to));
      if (!points) return [];
      const length = points.reduce((sum, [x, y], index) => sum + Math.hypot(x - points[Math.max(index - 1, 0)]![0], y - points[Math.max(index - 1, 0)]![1]), 0);
      return [{ key: `${agent.id} ${to}`, path: `M${points.map((point) => point.join(" ")).join("L")}`, length: Math.round(length) }];
    }),
  );
}

/** An agent, the one it reports to, and so on to the top. */
function listChiefs(agents: AgentWork[], id: string): string[] {
  const chiefs: string[] = [];
  for (let next: string | null | undefined = id; next && !chiefs.includes(next); ) {
    chiefs.push(next);
    next = agents.find(({ agent }) => agent.id === next)?.reportsTo;
  }
  return chiefs;
}

/** The way between two agents: up to the first one that both are under, and down again. */
function route(sheet: HTMLElement, from: string[], to: string[]): Point[] | null {
  const meeting = from.find((id) => to.includes(id));
  if (!meeting) return null;
  const climb = (chiefs: string[]) => chiefs.slice(0, chiefs.indexOf(meeting)).flatMap((id) => followLine(sheet, id));
  const [up, down] = [climb(from), climb(to)];
  // Side by side under the same one, they don't go up to it.
  if (up.length > 0 && down.length > 0) {
    while (String(up.at(-1)) === String(down.at(-1))) {
      up.pop();
      down.pop();
    }
  }
  return [...up, ...down.reverse()];
}

/** The line from the card of an agent to the one it reports to, as `org-chart.module.css` draws it. */
function followLine(sheet: HTMLElement, id: string): Point[] {
  const place = sheet.querySelector(`[data-agent="${id}"]`);
  const list = place?.parentElement;
  if (!place || !list) return [];
  const origin = sheet.getBoundingClientRect();
  const at = (x: number, y: number): Point => [Math.round(x - origin.left), Math.round(y - origin.top)];
  const [card, branch] = [place.getBoundingClientRect(), list.getBoundingClientRect()];
  // A row stands below its line, and everything else hangs at the right of it.
  if (getComputedStyle(list).display === "flex") {
    const [middle, center] = [card.left + card.width / 2, branch.left + branch.width / 2];
    const top = place.firstElementChild!.getBoundingClientRect().top;
    return [at(middle, top), at(middle, card.top), at(center, card.top), at(center, branch.top)];
  }
  const line = (branch.left + card.left) / 2;
  return [at(card.left, card.top + hook), at(line, card.top + hook), at(line, branch.top)];
}
