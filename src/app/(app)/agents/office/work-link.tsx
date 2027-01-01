import Link from "next/link";
import { describeAge } from "@/ui/day";
import styles from "./office.module.css";
import type { Work } from "./rooms";

/** One thing that is being worked on, with how far it is. It opens where it is done. */
export function WorkLink({ work: { title, state, trouble, href, isOnGitHub, age } }: { work: Work }) {
  const words = (
    <>
      <span className={styles.title}>{title}</span>
      <span className={styles.state} data-trouble={trouble ?? undefined}>
        {state}
      </span>
      {age !== null && <small>Started {describeAge(age).toLowerCase()}</small>}
    </>
  );
  return isOnGitHub ? (
    <a className={styles.work} href={href} target="_blank" rel="noreferrer">
      {words}
    </a>
  ) : (
    <Link className={styles.work} href={href}>{words}</Link>
  );
}
