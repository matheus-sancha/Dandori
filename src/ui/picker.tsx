import type { ComponentProps } from "react";
import styles from "./picker.module.css";

type PickerProps = { label: string } & Omit<ComponentProps<"select">, "className">;

/** Chooses what a view shows, in the line above it: a quiet label with the choice in bold beside it. */
export const Picker = ({ label, ...select }: PickerProps) => (
  <label className={styles.picker}>
    {label}
    <select {...select} />
  </label>
);
