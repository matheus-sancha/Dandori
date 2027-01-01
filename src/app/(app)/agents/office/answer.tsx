import { useState } from "react";
import type { AgentWork } from "@/model";
import { may } from "@/rights";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { SendIcon } from "@/ui/icons";
import { postNote } from "../../projects/actions";
import { attempt } from "../../projects/attempt";
import { useSave } from "../../projects/use-save";
import styles from "./answer.module.css";

type AnswerProps = {
  task: AgentWork["tasks"][number];
  /** The name of the agent that it is for. */
  to: string;
  draft: string;
  onDraft: (text: string) => void;
  /** Whether one was posted since this panel opened, and what to do then. */
  isPosted: boolean;
  onPosted: () => void;
};

/** Writes a note on the task of an agent. When it waits for an answer, the place for that is open, and the note ends the wait. */
export function Answer({ task: { id, project, role, isBlocked }, to, draft, onDraft, isPosted, onPosted }: AnswerProps) {
  const [isAskedFor, setIsAskedFor] = useState(false);
  const { isSaving, refusal, save, clearRefusal } = useSave();
  if (!may({ id: "", role }, "post notes")) return null;

  if (!isBlocked && !isAskedFor && !draft) {
    return (
      <div className={styles.closed}>
        {/* The focus was in what this takes the place of. */}
        <button type="button" autoFocus={isPosted} onClick={() => setIsAskedFor(true)}>
          Write a note
        </button>
        <small role="status">{isPosted && `Posted. ${to} sees it when it next reads the task.`}</small>
      </div>
    );
  }
  return (
    <form
      className={styles.answer}
      onSubmit={(event) => {
        event.preventDefault();
        if (isSaving) return;
        save(() => attempt(postNote({ projectId: project.id, id }, { text: draft })), () => {
          onDraft("");
          setIsAskedFor(false);
          onPosted();
        });
      }}
    >
      <Field label={isBlocked ? `Answer ${to}` : `Note for ${to}`} refusal={{ reason: refusal, onClose: clearRefusal }}>
        <textarea
          value={draft}
          // Also when the agent goes somewhere else while someone writes, and this is drawn anew there.
          autoFocus={isAskedFor || draft !== ""}
          onChange={({ target }) => onDraft(target.value)}
          // A note can't be taken back, so Enter alone only starts a new line.
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) event.currentTarget.form!.requestSubmit();
          }}
          required
        />
      </Field>
      <small>{isBlocked ? "This also ends Blocked. " : ""}{to} sees it when it next reads the task.</small>
      <Button primary disabled={isSaving}>
        <SendIcon />
        Post
      </Button>
    </form>
  );
}
