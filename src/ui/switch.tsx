import styles from "./switch.module.css";

type SwitchProps = { label: string; isOn: boolean; onChange: (isOn: boolean) => void };

/** Turns a part of what a view shows on or off, in the line above it. */
export const Switch = ({ label, isOn, onChange }: SwitchProps) => (
  <label className={styles.switch}>
    <input type="checkbox" role="switch" checked={isOn} onChange={({ target }) => onChange(target.checked)} />
    {label}
  </label>
);
