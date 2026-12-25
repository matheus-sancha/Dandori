import { useEffect, useEffectEvent, useState } from "react";
import type { Outcome } from "@/model";

/**
 * Keeps how to undo the last thing that was done on the Gantt. It works once, by calling `undo` or with Ctrl+Z, and `undo`
 * is null when there is nothing to undo.
 */
export function useUndo() {
  const [last, setLast] = useState<{ undo: () => void } | null>(null);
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

  /** Waits for a change. Once it is saved, `undoIt` undoes it, given the id of its activity entry. */
  async function track<T>(change: Promise<Outcome<T>>, undoIt: (entry: string) => void): Promise<Outcome<T>> {
    setLast(null);
    let entry: string | undefined;
    try {
      const outcome = await change;
      if (outcome.ok) entry = outcome.entry;
      return outcome;
    } finally {
      // A change that wasn't made leaves the one before it to undo.
      setLast((latest) => (entry ? { undo: () => undoIt(entry!) } : (latest ?? last)));
    }
  }

  /** Makes this what undoing does, for when an undo never arrived. */
  const retry = (undo: () => void) => setLast((latest) => latest ?? { undo });

  return { undo, track, retry };
}
