import { useEffect, useEffectEvent, useState } from "react";

/** Keeps how to undo the last drag. It works once, by calling `undo` or with Ctrl+Z, and `undo` is null when there is nothing to undo. */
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

  return {
    undo,
    /** Makes this what undoing does from now on. */
    remember: (undo: () => void) => setLast({ undo }),
    forget: () => setLast(null),
  };
}
