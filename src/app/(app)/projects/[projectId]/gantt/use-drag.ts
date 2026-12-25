import { useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from "react";

/** A place on the time line, in pixels from its corner. */
export type Point = { x: number; y: number };

/** Something that the mouse holds, where it was taken and where it is now. */
export type Held<Item> = { item: Item; from: Point; to: Point };

/** How many pixels the mouse can slip during a click. */
const slip = 4;
/** The width that the style sheets take for a phone's, where a finger scrolls the time line instead. */
const phone = "(max-width: 700px)";

/** Lets the mouse drag what is on the time line, which may scroll meanwhile. */
export function useDrag<Item>(timeLine: RefObject<HTMLElement | null>) {
  const [held, setHeld] = useState<(Held<Item> & { isMoving: boolean }) | null>(null);
  const hasJustDropped = useRef(false);
  const locate = ({ clientX, clientY }: PointerEvent): Point => {
    const { left, top } = timeLine.current!.getBoundingClientRect();
    return { x: clientX - left, y: clientY - top };
  };

  /** What makes an element something to hold, and what happens when it is dropped after a drag. */
  const hold = (item: Item, onDrop: (dropped: Held<Item>) => void) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || event.pointerType === "touch" || window.matchMedia(phone).matches) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      const place = locate(event);
      setHeld({ item, from: place, to: place, isMoving: false });
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (!held) return;
      const to = locate(event);
      setHeld({ ...held, to, isMoving: held.isMoving || Math.hypot(to.x - held.from.x, to.y - held.from.y) >= slip });
    },
    onPointerUp: () => {
      setHeld(null);
      if (!held?.isMoving) return;
      // The browser takes the end of a drag for a click, which comes right after this.
      hasJustDropped.current = true;
      setTimeout(() => (hasJustDropped.current = false));
      onDrop(held);
    },
    onPointerCancel: () => setHeld(null),
  });

  /** Keeps the click that ends a drag from opening the task. */
  const onClickCapture = (event: MouseEvent) => {
    if (!hasJustDropped.current) return;
    event.preventDefault();
    event.stopPropagation();
  };

  return { dragged: held?.isMoving ? held : null, hold, onClickCapture };
}
