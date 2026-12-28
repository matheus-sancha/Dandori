"use client";

import { useState } from "react";
import { Button } from "@/ui/button";
import { ConfirmButton } from "@/ui/confirm-button";
import { Refusal } from "@/ui/refusal";
import { attempt } from "../projects/attempt";
import { useSave } from "../projects/use-save";
import { createScheduleKey, revokeScheduleKey } from "./actions";
import styles from "./agents.module.css";
import { TokenBox } from "./token-box";

/** The key with which someone's program reads what is due to start in the projects they lead. */
export function ScheduleKey({ hasKey }: { hasKey: boolean }) {
  const [newKey, setNewKey] = useState<string | null>(null);
  const { isSaving, refusal, save, clearRefusal } = useSave();

  /** Makes a key, which replaces the one there is, and shows it. */
  const create = () =>
    save(() =>
      attempt(
        createScheduleKey().then((outcome) => {
          if (outcome.ok) setNewKey(outcome.value);
          return outcome;
        }),
      ),
    );

  return (
    <section className={styles.card} aria-label="Schedule key">
      <h2>Schedule key</h2>
      <p>
        With this key a program can read which tasks with a GitHub issue are due to start in the projects you lead. It can’t change
        anything, and it opens nothing else.
      </p>
      {newKey && (
        <TokenBox key={newKey} label="Your schedule key" token={newKey} copy="Copy key" onClose={() => setNewKey(null)}>
          <strong>Copy the key now.</strong> It isn’t shown again. Whoever has it can read those tasks, so keep it out of files that others
          can see. The{" "}
          <a href="https://github.com/matheus-sancha/Dandori/blob/main/docs/connect.md#let-a-program-read-what-is-due" target="_blank" rel="noreferrer">
            guide
          </a>{" "}
          says how a program uses it.
        </TokenBox>
      )}
      <Refusal reason={refusal} onClose={clearRefusal} />
      <div className={styles.buttons}>
        {hasKey ? (
          <>
            <ConfirmButton
              action="New key"
              fullAction="Replace the schedule key"
              consequence="The key you have now stops working at once. Put the new one where your program runs."
              disabled={isSaving}
              onConfirm={create}
            />
            <ConfirmButton
              action="Revoke"
              fullAction="Revoke the schedule key"
              consequence="It stops working at once, and your program can’t read what is due until you give it a new key."
              disabled={isSaving}
              onConfirm={() =>
                save(
                  () => attempt(revokeScheduleKey()),
                  () => setNewKey(null),
                )
              }
            />
          </>
        ) : (
          <Button type="button" disabled={isSaving} onClick={create}>
            Create key
          </Button>
        )}
      </div>
    </section>
  );
}
