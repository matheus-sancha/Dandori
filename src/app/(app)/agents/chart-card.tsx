import { useId, useState, type ReactNode } from "react";
import { ChevronDownIcon } from "@/ui/icons";
import styles from "./chart-card.module.css";
import inTouch from "./in-touch.module.css";

type ChartCardProps = {
  /** Someone who is stuck, or a card that isn't about an agent. */
  look?: "blocked" | "outside" | "in touch";
  picture: ReactNode;
  name: string;
  /** Whose it is, or where what it says comes from. */
  from?: string;
  status: ReactNode;
  /** What shows below that, also while it is closed. */
  more?: ReactNode;
  /** What shows when it is open. */
  children: ReactNode;
};

/** A card of the chart, which opens and closes when it is clicked. */
export function ChartCard({ look, picture, name, from, status, more, children }: ChartCardProps) {
  const [isOpen, setIsOpen] = useState(false);
  const inside = useId();
  return (
    <div className={look === "in touch" ? `${styles.card} ${inTouch.edge}` : styles.card} data-look={look}>
      <button type="button" aria-expanded={isOpen} aria-controls={inside} onClick={() => setIsOpen(!isOpen)}>
        {picture}
        <strong>{name}</strong>
        <ChevronDownIcon />
        {from && <small>{from}</small>}
        {status}
        {more}
      </button>
      <div id={inside} className={styles.inside} hidden={!isOpen}>
        {children}
      </div>
    </div>
  );
}

/** Where the strip with an agent's work goes in its card. */
export const BenchPlace = ({ children }: { children: ReactNode }) => <span className={styles.bench}>{children}</span>;

/** What someone is doing, in a few words that don't need their colour. */
export const Status = ({ look, icon, children }: { look?: "idle" | "blocked" | "warning"; icon?: ReactNode; children: ReactNode }) => (
  <span className={styles.status} data-look={look}>
    {icon}
    {children}
  </span>
);
