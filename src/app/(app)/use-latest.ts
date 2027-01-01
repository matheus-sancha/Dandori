import { useEffect, useState } from "react";

/** How often an open screen looks at GitHub, which answers a limited number of questions an hour. This still shows a change within a minute. */
export const githubPause = 45_000;

/** How long an open screen waits for an answer. */
const patience = 15_000;

/**
 * What an address of Dandori answers, for as long as the screen stays open. It is asked again after every pause, and at once
 * when the screen didn't get a first answer from the server, or when it calls `lookAgain` because it changed something itself.
 */
export function useLatest<T>(address: string, fromServer: T, pause: number): { latest: T; isBehind: boolean; lookAgain: () => void } {
  const [shown, setShown] = useState({ latest: fromServer, isBehind: false });
  const [turn, setTurn] = useState(0);
  const isMissing = fromServer === null;
  useEffect(() => {
    const closed = new AbortController();
    let last: AbortController | undefined;
    const lookAgain = async () => {
      // Nobody sees a page in the background, which looks again as soon as it is back.
      if (document.hidden) return;
      // An older answer could arrive after a newer one.
      last?.abort();
      const asked = (last = new AbortController());
      const answer = await ask<T>(address, AbortSignal.any([closed.signal, asked.signal, AbortSignal.timeout(patience)]));
      if (closed.signal.aborted || asked.signal.aborted) return;
      setShown((shown) => (answer ? { latest: answer, isBehind: false } : { ...shown, isBehind: true }));
    };
    const timer = setInterval(lookAgain, pause);
    document.addEventListener("visibilitychange", lookAgain, { signal: closed.signal });
    if (isMissing || turn > 0) lookAgain();
    return () => {
      closed.abort();
      clearInterval(timer);
    };
  }, [address, pause, isMissing, turn]);
  return { ...shown, lookAgain: () => setTurn((turn) => turn + 1) };
}

async function ask<T>(address: string, signal: AbortSignal): Promise<T | null> {
  try {
    const response = await fetch(address, { signal });
    // They were signed out, and the page itself knows where to send them.
    if (response.status === 401) window.location.reload();
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}
