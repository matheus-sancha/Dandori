"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ActivityFilledIcon,
  ActivityIcon,
  AgentsFilledIcon,
  AgentsIcon,
  BriefFilledIcon,
  BriefIcon,
  ProjectsFilledIcon,
  ProjectsIcon,
} from "@/ui/icons";
import styles from "./frame.module.css";
import { useNeedsYouCount } from "./needs-you-count";

const places = [
  { path: "/activity", name: "Activity", Icon: ActivityIcon, CurrentIcon: ActivityFilledIcon },
  { path: "/brief", name: "My brief", Icon: BriefIcon, CurrentIcon: BriefFilledIcon },
  { path: "/agents", name: "Agents", Icon: AgentsIcon, CurrentIcon: AgentsFilledIcon },
  { path: "/projects", name: "Projects", Icon: ProjectsIcon, CurrentIcon: ProjectsFilledIcon },
];

/** The way between Dandori's main screens: a rail on the left, or a bar at the bottom of a phone. */
export function Navigation() {
  const pathname = usePathname();
  const needsYou = useNeedsYouCount();
  return (
    <nav className={styles.navigation} aria-label="Main">
      {places.map(({ path, name, Icon, CurrentIcon }) => {
        const isCurrent = pathname === path || pathname.startsWith(`${path}/`);
        return (
          <Link key={path} href={path} aria-current={isCurrent ? "page" : undefined}>
            {isCurrent ? <CurrentIcon /> : <Icon />}
            {name}
            {path === "/brief" && needsYou > 0 && (
              <span className={styles.count} role="img" aria-label={needsYou === 1 ? "1 task needs you" : `${needsYou} tasks need you`}>
                {needsYou}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
