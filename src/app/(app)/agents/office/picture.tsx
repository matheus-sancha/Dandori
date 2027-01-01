"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { readColours } from "./colours";
import styles from "./office.module.css";
import type { Mark, Office, OfficeState } from "./scene";

type PictureProps = {
  state: OfficeState;
  /** The words of the picture. Each goes to the place of which it has the name as its `data-mark`. */
  children: ReactNode;
};

/**
 * The office in 3D, with words on it that stay where they belong. On a phone they are a list below it, and that list is
 * also there when a browser can't draw it. What draws it is only fetched when the office is open.
 */
export function Picture({ state, children }: PictureProps) {
  const root = useRef<HTMLDivElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const office = useRef<Office>(null);
  const latest = useRef(state);
  const [isFailed, setIsFailed] = useState(false);
  const [isNarrow, setIsNarrow] = useState(false);
  const [look, setLook] = useState<string>();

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
      const [{ createOffice }, { openCharacters }] = await Promise.all([import("./scene"), import("./characters")]);
      const characters = await openCharacters();
      if (closed.signal.aborted) return;
      const drawn = createOffice(canvas, {
        colours: readColours(whole), characters, isDark: isDark!, isStill: isStill!, onMarks: (marks) => moveWords(whole, marks),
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
  }, [look]);

  return (
    <div ref={root} className={styles.picture} data-words={isFailed || isNarrow ? "list" : "placed"}>
      <div ref={place} className={styles.canvas} aria-hidden="true" hidden={isFailed} />
      {children}
    </div>
  );
}

function moveWords(whole: HTMLElement, marks: Mark[]) {
  const places = new Map(marks.map((mark) => [mark.name, mark]));
  for (const words of whole.querySelectorAll<HTMLElement>("[data-mark]")) {
    const place = places.get(words.dataset.mark!);
    words.style.translate = place ? `${place.x.toFixed(1)}px ${place.y.toFixed(1)}px` : "";
    if (place?.height) words.style.setProperty("--height", `${place.height.toFixed(1)}px`);
    words.toggleAttribute("data-placed", place !== undefined);
  }
  // What is about a person is beside them, on the side with the most place and never outside the picture.
  for (const words of whole.querySelectorAll<HTMLElement>("[data-beside]")) {
    const place = places.get(words.dataset.beside!);
    if (place) {
      const gap = (place.height ?? 0) * 0.35;
      const isLeft = place.x > whole.clientWidth / 2;
      const across = isLeft ? `calc(${(place.x - gap).toFixed(1)}px - 100%)` : `${(place.x + gap).toFixed(1)}px`;
      words.style.translate = `${across} clamp(8px, ${place.y.toFixed(1)}px, calc(100cqh - 100% - 8px))`;
    }
    words.toggleAttribute("data-placed", place !== undefined);
  }
}
