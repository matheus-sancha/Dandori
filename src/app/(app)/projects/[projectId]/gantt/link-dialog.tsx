import { useEffect, useRef } from "react";
import type { Dependency, Task } from "@/model";
import { Button } from "@/ui/button";
import dialogStyles from "@/ui/dialog.module.css";
import { Refusal } from "@/ui/refusal";
import { useSave } from "../../use-save";
import { LinkForm } from "../linked-tasks";
import styles from "./link-dialog.module.css";

type LinkDialogProps = {
  link: Dependency;
  /** The task that comes first, and the one that waits on it. */
  first: Task;
  second: Task;
  /** Each answers why it was refused, or null when it was saved. */
  change: (fields: Pick<Dependency, "type" | "delay">) => Promise<string | null>;
  remove: () => Promise<string | null>;
  onClose: () => void;
};

/** A link that was clicked on the Gantt, to change its delay or remove it. */
export function LinkDialog({ link, first, second, change, remove, onClose }: LinkDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current!.showModal(), []);
  const { isSaving, refusal, save, clearRefusal } = useSave();
  const close = () => dialog.current!.close();
  return (
    <dialog ref={dialog} className={`${dialogStyles.dialog} ${styles.dialog}`} aria-label="Link" onClose={onClose}>
      <h2>
        “{second.title}” waits on “{first.title}”
      </h2>
      <LinkForm link={link} first={first} second={second} save={change} onDone={close} />
      <Refusal reason={refusal} onClose={clearRefusal} />
      <Button type="button" disabled={isSaving} onClick={() => save(remove, close)}>
        Remove the link
      </Button>
    </dialog>
  );
}
