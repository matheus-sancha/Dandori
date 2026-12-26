/**
 * Keeps Next.js from adding an entry to the browser's history that nobody asked for. It takes the answer to a change for
 * a visit to the address that the page had when it arrived. A view that writes another address just before that shows
 * would get the old one pushed on top, and Back would do nothing the first time.
 *
 * It has to start after Next.js began to watch the address. Answers with how to stop it.
 */
export function keepOneEntry(): () => void {
  const { history } = window;
  const { pushState, replaceState } = history;
  /** The address before the views wrote theirs, until Next.js has caught up with them. */
  let left: string | null = null;

  const watch =
    (write: typeof pushState): typeof pushState =>
    (data, unused, url) => {
      if (!isFromNext(data)) {
        const { pathname, search, hash } = window.location;
        left ??= pathname + search + hash;
      } else if (url === left) {
        return replaceState.call(history, data, unused, url);
      } else {
        left = null;
      }
      write.call(history, data, unused, url);
    };
  history.pushState = watch(pushState);
  history.replaceState = watch(replaceState);
  return () => Object.assign(history, { pushState, replaceState });
}

/** Next.js marks what it writes itself. */
const isFromNext = (data: unknown) => typeof data === "object" && data !== null && "__NA" in data;
