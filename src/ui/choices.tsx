import styles from "./choices.module.css";

type ChoicesProps<Value> = {
  /** What is chosen. */
  label: string;
  options: { name: string; value: Value }[];
  value: Value;
  onChange: (value: Value) => void;
};

/** A few options in a line, with the chosen one marked. */
export const Choices = <Value,>({ label, options, value: chosen, onChange }: ChoicesProps<Value>) => (
  <div className={styles.choices} role="group" aria-label={label}>
    {options.map(({ name, value }) => (
      <button key={name} type="button" aria-pressed={value === chosen} onClick={() => onChange(value)}>
        {name}
      </button>
    ))}
  </div>
);
