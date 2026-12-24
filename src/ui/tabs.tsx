"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "./tabs.module.css";

type TabsProps = {
  label: string;
  tabs: { name: string; path: string }[];
  /** The path of the open one, when that is more than the page's own. */
  openPath?: string;
  /** Opens a view that is already here, instead of asking the server for it. */
  onOpen?: (path: string) => void;
};

/** Links between the views of one thing, with the open one marked. */
export function Tabs({ label, tabs, openPath, onOpen }: TabsProps) {
  const pathname = usePathname();
  return (
    <nav className={styles.tabs} aria-label={label}>
      {tabs.map(({ name, path }) => (
        <Link
          key={path}
          href={path}
          prefetch={onOpen ? false : undefined}
          aria-current={(openPath ?? pathname) === path ? "page" : undefined}
          onNavigate={(event) => {
            if (!onOpen) return;
            event.preventDefault();
            onOpen(path);
          }}
        >
          {name}
        </Link>
      ))}
    </nav>
  );
}
