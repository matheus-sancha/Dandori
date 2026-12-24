"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "./tabs.module.css";

/** Links between the views of one thing, with the open one marked. */
export function Tabs({ label, tabs }: { label: string; tabs: { name: string; path: string }[] }) {
  const pathname = usePathname();
  return (
    <nav className={styles.tabs} aria-label={label}>
      {tabs.map(({ name, path }) => (
        <Link key={path} href={path} aria-current={pathname === path ? "page" : undefined}>
          {name}
        </Link>
      ))}
    </nav>
  );
}
