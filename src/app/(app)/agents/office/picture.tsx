"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { agentIcons, type AgentIcon } from "@/model";
import { AgentPicture } from "@/ui/avatar";
import { readColours } from "./colours";
import type { Face } from "./figures";
import styles from "./office.module.css";
import type { Mark, Office, OfficeState } from "./scene";

type PictureProps = {
  state: OfficeState;
  /** The name of who is looking. */
  viewer: string;
  /** The words of the picture. Each goes to the place of which it has the name as its `data-mark`. */
  children: ReactNode;
};

/**
 * The office in 3D, with words on it that stay where they belong. On a phone they are a list below it, and that list is
 * also there when a browser can't draw it. What draws it is only fetched when the office is open.
 */
export function Picture({ state, viewer, children }: PictureProps) {
  const root = useRef<HTMLDivElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const office = useRef<Office>(null);
  const latest = useRef(state);
  const [isFailed, setIsFailed] = useState(false);
  const [isNarrow, setIsNarrow] = useState(false);
  const [look, setLook] = useState<string>();
  const [initial] = viewer;

  useEffect(() => {
    latest.current = state;
    office.current?.update(state);
  }, [state]);

  // It is drawn anew in other colours, or without motion.
  useEffect(() => {
    const questions = ["(prefers-color-scheme: dark)", "(prefers-reduced-motion: reduce)"].map((text) => matchMedia(text));
    const answer = () => setLook(questions.map(({ matches }) => matches).join());
    answer();
    for (const question of questions) question.addEventListener("change", answer);
    return () => questions.forEach((question) => question.removeEventListener("change", answer));
  }, []);

  useEffect(() => {
    const phone = matchMedia("(max-width: 700px)");
    const answer = () => setIsNarrow(phone.matches);
    answer();
    phone.addEventListener("change", answer);
    return () => phone.removeEventListener("change", answer);
  }, []);

  useEffect(() => {
    if (!look) return;
    const closed = new AbortController();
    const [isDark, isStill] = look.split(",").map((answer) => answer === "true");
    const whole = root.current!;
    // A new one each time, because a canvas can't be used again after its 3D was taken down.
    const canvas = place.current!.appendChild(document.createElement("canvas"));
    const open = async () => {
      const { createOffice } = await import("./scene");
      if (closed.signal.aborted) return;
      const drawn = createOffice(canvas, {
        colours: readColours(whole), isDark: isDark!, isStill: isStill!, faces: readFaces(whole), initial: initial?.toUpperCase() ?? "", onMarks: (marks) => moveWords(whole, marks),
      });
      office.current = drawn;
      drawn.update(latest.current);
      const watcher = new ResizeObserver(() => drawn.resize(canvas.clientWidth, canvas.clientHeight));
      watcher.observe(place.current!);
      document.addEventListener("visibilitychange", () => drawn.show(!document.hidden), { signal: closed.signal });
      closed.signal.addEventListener("abort", () => {
        watcher.disconnect();
        drawn.remove();
        office.current = null;
      });
      setIsFailed(false);
    };
    open().catch((error) => {
      console.error("Couldn't draw the office:", error);
      if (!closed.signal.aborted) setIsFailed(true);
    });
    return () => {
      closed.abort();
      canvas.remove();
    };
  }, [look, initial]);

  return (
    <div ref={root} className={styles.picture} data-words={isFailed || isNarrow ? "list" : "placed"}>
      <div ref={place} className={styles.canvas} aria-hidden="true" hidden={isFailed} />
      {children}
      <div hidden>
        {agentIcons.map((icon) => (
          <span key={icon} data-face={icon}>
            <AgentPicture icon={icon} />
          </span>
        ))}
      </div>
    </div>
  );
}

/** The icons of agents, as they are drawn elsewhere in Dandori. */
const readFaces = (whole: HTMLElement) =>
  Object.fromEntries(
    agentIcons.map((icon): [AgentIcon, Face] => {
      const drawing = whole.querySelector(`[data-face="${icon}"] svg:last-of-type`)!;
      return [icon, { path: drawing.querySelector("path")!.getAttribute("d")!, size: Number(drawing.getAttribute("viewBox")!.split(" ")[2]) }];
    }),
  ) as Record<AgentIcon, Face>;

function moveWords(whole: HTMLElement, marks: Mark[]) {
  const places = new Map(marks.map(({ name, x, y }) => [name, `${x.toFixed(1)}px ${y.toFixed(1)}px`]));
  for (const words of whole.querySelectorAll<HTMLElement>("[data-mark]")) {
    const place = places.get(words.dataset.mark!);
    words.style.translate = place ?? "";
    words.toggleAttribute("data-placed", place !== undefined);
  }
}
