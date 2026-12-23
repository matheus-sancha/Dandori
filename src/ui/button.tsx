import Link from "next/link";
import type { ComponentProps } from "react";
import styles from "./button.module.css";

type Look = {
  /** The one action the screen is for. */
  primary?: boolean;
};

const look = ({ primary }: Look) => (primary ? `${styles.button} ${styles.primary}` : styles.button);

export function Button({ primary, ...props }: Look & Omit<ComponentProps<"button">, "className">) {
  return <button className={look({ primary })} {...props} />;
}

/** A link that looks like a button, for an action that opens another page. */
export function ButtonLink({ primary, ...props }: Look & Omit<ComponentProps<typeof Link>, "className">) {
  return <Link className={look({ primary })} {...props} />;
}
