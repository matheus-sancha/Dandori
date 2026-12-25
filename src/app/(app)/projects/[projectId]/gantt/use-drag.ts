import { useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from "react";
import type { Grip } from "./drag";

/** A bar that someone holds, by its task's id. */
type Held = {
  task: string;
  grip: Grip;
  /** Where on the time line it was taken, in pixels. */
  from: number;
  /** How many days it has moved, or null until it is clear that this is a drag and not a click. */
  days: number | null;
};

/** How many pixels the mouse can slip during a click. */
const slip = 4;
/** The width that the style sheets take for a phone's, where a finger scrolls the time line instead. */
const phone = "(max-width: 700px)";

/** Lets the mouse drag bars over whole days, in a chart that may scroll meanwhile. */
export function useDrag(chart: RefObject<HTMLElement | null>, dayWidth: number, onDrop: (task: string, grip: Grip, days: number) => void) {
  const [held, setHeld] = useState<Held | null>(null);
  const hasJustDropped = useRef(false);
  const place = (event: PointerEvent) => event.clientX + chart.current!.scrollLeft;

  /** What makes an element the grip of a task's bar. */
  const hold = (task: string, grip: Grip) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || event.pointerType === "touch" || window.matchMedia(phone).matches) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setHeld({ task, grip, from: place(event), days: null });
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (!held) return;
      const moved = place(event) - held.from;
      if (held.days !== null || Math.abs(moved) >= slip) setHeld({ ...held, days: Math.round(moved / dayWidth) });
    },
    onPointerUp: () => {
      setHeld(null);
      if (!held || held.days === null) return;
      // The browser takes the end of a drag for a click, which comes right after this.
      hasJustDropped.current = true;
      setTimeout(() => (hasJustDropped.current = false));
      if (held.days !== 0) onDrop(task, grip, held.days);
    },
    onPointerCancel: () => setHeld(null),
  });

  /** Keeps the click that ends a drag from opening the task. */
  const onClickCapture = (event: MouseEvent) => {
    if (!hasJustDropped.current) return;
    event.preventDefault();
    event.stopPropagation();
  };

  return { held, hold, onClickCapture };
}
