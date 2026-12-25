"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

const Count = createContext(0);
const Report = createContext<(count: number) => void>(() => {});

/**
 * Keeps how many tasks need this person, for the navigation. The frame stays as it is while they go from screen to screen,
 * so its count can be older than what My brief has just read. That one counts until the frame is read again.
 */
export function NeedsYouCount({ fromServer, children }: { fromServer: { count: number }; children: ReactNode }) {
  const [reported, setReported] = useState<{ count: number; over: object } | null>(null);
  const report = useCallback((count: number) => setReported({ count, over: fromServer }), [fromServer]);
  return (
    <Count value={reported?.over === fromServer ? reported.count : fromServer.count}>
      <Report value={report}>{children}</Report>
    </Count>
  );
}

export const useNeedsYouCount = () => useContext(Count);

/** Makes the navigation show this count, from the screen that lists what is counted. */
export function useReportNeedsYou(count: number) {
  const report = useContext(Report);
  useEffect(() => report(count), [report, count]);
}
