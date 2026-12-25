import { useEffect, useEffectEvent, useOptimistic, useState } from "react";
import type { Outcome } from "@/model";

/**
 * Keeps how to undo the last thing that was done on the Gantt. It works once, by calling `undo` or with Ctrl+Z, and `undo`
 * is null when there is nothing to undo.
 */
export function useUndo() {
  const [saved, setLast] = useState<{ undo: () => void } | null>(null);
  const [last, showLast] = useOptimistic(saved);
  const undo =
    last &&
    (() => {
      setLast(null);
      last.undo();
    });

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const isCtrlZ = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "z";
    // In an open task it undoes what was typed there.
    if (!isCtrlZ || !undo || document.querySelector("dialog[open]")) return;
    event.preventDefault();
    undo();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, []);

  /**
   * Waits for a change, inside the transition that makes it. Once it is saved, `undoIt` undoes it, given the id of its
   * activity entry. Until then there is nothing to undo, and a change that wasn't made leaves the one before it.
   */
  async function track<T>(change: Promise<Outcome<T>>, undoIt: (entry: string) => void): Promise<Outcome<T>> {
    showLast(null);
    const outcome = await change;
    if (outcome.ok && outcome.entry) {
      const { entry } = outcome;
      setLast({ undo: () => undoIt(entry) });
    }
    return outcome;
  }

  /** Makes this what undoing does, for when an undo never arrived. */
  const retry = (undo: () => void) => setLast((latest) => latest ?? { undo });

  return { undo, track, retry };
}
