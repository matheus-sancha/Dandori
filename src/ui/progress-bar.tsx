import styles from "./progress-bar.module.css";

/** How far something is, as a thin line that takes the width it is given. Say the percentage itself in words nearby. */
export const ProgressBar = ({ progress }: { progress: number }) => (
  <span className={styles.track}>
    <span style={{ width: `${progress}%` }} />
  </span>
);
