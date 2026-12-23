import styles from "./avatar.module.css";

/** A person, as a circle with the first letter of their name. Put the name itself beside it. */
export function Avatar({ name }: { name: string }) {
  const [initial] = name;
  return (
    <span className={styles.avatar} aria-hidden="true">
      {initial?.toUpperCase()}
    </span>
  );
}
