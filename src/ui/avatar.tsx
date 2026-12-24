import styles from "./avatar.module.css";

/** A person, as a circle with the first letter of their name. Put the name itself beside it. */
export function Avatar({ name, small }: { name: string; small?: boolean }) {
  const [initial] = name;
  return (
    <span className={small ? `${styles.avatar} ${styles.small}` : styles.avatar} aria-hidden="true">
      {initial?.toUpperCase()}
    </span>
  );
}
