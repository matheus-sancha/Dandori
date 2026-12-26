"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useEffectEvent } from "react";
import { keepOneEntry } from "./keep-one-entry";

/**
 * Makes the views follow an address that changed while the page was starting. They react to a click a moment before
 * Next.js starts to watch the address, so a task that was clicked right then would be in the address and never open.
 */
export function FollowAddress() {
  const query = useSearchParams();
  const catchUp = useEffectEvent(() => {
    const isBehind = new URLSearchParams(window.location.search).toString() !== query.toString();
    if (isBehind) window.history.replaceState(null, "", window.location.href);
  });
  useEffect(() => {
    let stop: (() => void) | undefined;
    // Next.js starts to watch it right after this effect.
    const timer = setTimeout(() => {
      stop = keepOneEntry();
      catchUp();
    });
    return () => {
      clearTimeout(timer);
      stop?.();
    };
  }, []);
  return null;
}
