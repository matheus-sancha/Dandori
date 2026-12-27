"use client";

import { useState } from "react";
import { agentIcons, type AgentIcon, type Outcome } from "@/model";
import type { OwnedAgent } from "@/server/agents";
import { AgentPicture, Avatar } from "@/ui/avatar";
import { Button } from "@/ui/button";
import { ConfirmButton } from "@/ui/confirm-button";
import { Field } from "@/ui/field";
import { Refusal } from "@/ui/refusal";
import { attempt } from "../projects/attempt";
import { useSave } from "../projects/use-save";
import { createAgent, deleteAgent, replaceToken, revokeToken, updateAgent } from "./actions";
import styles from "./agents.module.css";

/** An agent's new token, for as long as this page shows it. */
type NewToken = { agentId: string; agentName: string; token: string };

/** The agents that someone owns, with everything only they can do with them. */
export function Agents({ agents }: { agents: OwnedAgent[] }) {
  const [newToken, setNewToken] = useState<NewToken | null>(null);
  const [editedId, setEditedId] = useState<string | null>(null);
  const { isSaving, refusal, save, clearRefusal } = useSave();

  /** Makes a change that answers a token, and shows that token. */
  const saveToken = (agentName: string, change: Promise<Outcome<{ id: string; token: string }>>) =>
    attempt(
      change.then((outcome) => {
        if (outcome.ok) setNewToken({ agentId: outcome.value.id, agentName, token: outcome.value.token });
        return outcome;
      }),
    );

  /** Another agent's token stays, because it can't be shown again. */
  const forgetToken = (agentId: string) => setNewToken((shown) => (shown?.agentId === agentId ? null : shown));

  return (
    <section className={styles.card} aria-label="Agents">
      <h2>Agents</h2>
      <p>An agent works in your projects under its own name. It signs in with a token, which you give to the app it runs in.</p>
      {newToken && <TokenBox key={newToken.token} agentName={newToken.agentName} token={newToken.token} onClose={() => setNewToken(null)} />}
      <Refusal reason={refusal} onClose={clearRefusal} />
      {agents.length > 0 && (
        <ul aria-label="Your agents">
          {agents.map((agent) => (
            <li key={agent.id}>
              <Avatar who={agent} />
              <div className={styles.name}>
                <strong>{agent.name}</strong>
                <span>
                  {agent.reportsTo && `Reports to ${agents.find(({ id }) => id === agent.reportsTo)?.name} · `}
                  {agent.isRevoked ? "Revoked, so it can’t sign in" : "Can sign in with its token"}
                </span>
              </div>
              {editedId === agent.id ? (
                <AgentForm
                  agent={agent}
                  others={agents.filter(({ id }) => id !== agent.id)}
                  save={(look) => attempt(updateAgent(agent.id, look))}
                  remove={() => attempt(deleteAgent(agent.id))}
                  onRemoved={() => forgetToken(agent.id)}
                  onDone={() => setEditedId(null)}
                />
              ) : (
                <div className={styles.buttons}>
                  <Button type="button" aria-label={`Change ${agent.name}`} onClick={() => setEditedId(agent.id)}>
                    Change
                  </Button>
                  <ConfirmButton
                    action="New token"
                    fullAction={`Give ${agent.name} a new token`}
                    consequence={
                      agent.isRevoked
                        ? "It can then sign in again, and works in the projects it is still in."
                        : "The token it has now stops working at once. Put the new one in the app it runs in."
                    }
                    disabled={isSaving}
                    onConfirm={() => save(() => saveToken(agent.name, replaceToken(agent.id)))}
                  />
                  {!agent.isRevoked && (
                    <ConfirmButton
                      action="Revoke"
                      fullAction={`Revoke ${agent.name}`}
                      consequence="Its token stops working at once. It keeps its tasks, and its name on what it did."
                      disabled={isSaving}
                      onConfirm={() =>
                        save(
                          () => attempt(revokeToken(agent.id)),
                          () => forgetToken(agent.id),
                        )
                      }
                    />
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <AgentForm others={agents} save={(look) => saveToken(look.name.trim(), createAgent(look))} />
    </section>
  );
}

function TokenBox({ agentName, token, onClose }: Omit<NewToken, "agentId"> & { onClose: () => void }) {
  const [isCopied, setIsCopied] = useState(false);
  return (
    <div className={styles.token} role="group" aria-label={`Token of ${agentName}`}>
      <p>
        <strong>Copy {agentName}’s token now.</strong> It isn’t shown again. Whoever has it can work as {agentName}, so keep it
        out of files that others can see. The{" "}
        <a href="https://github.com/matheus-sancha/Dandori#connect-an-agent" target="_blank" rel="noreferrer">
          README
        </a>{" "}
        says how to connect Claude Code with it.
      </p>
      <Field label={`Token of ${agentName}`} hideLabel>
        <input value={token} readOnly autoFocus onFocus={(event) => event.target.select()} />
      </Field>
      <div className={styles.buttons}>
        <Button
          type="button"
          primary
          // Where the browser doesn't allow it, the token can still be selected and copied by hand.
          onClick={() => navigator.clipboard.writeText(token).then(() => setIsCopied(true), () => setIsCopied(false))}
        >
          Copy token
        </Button>
        <Button type="button" onClick={onClose}>
          Done
        </Button>
        <span role="status">{isCopied && "Copied"}</span>
      </div>
    </div>
  );
}

type Look = { name: string; icon: AgentIcon; reportsTo: string | null };

type AgentFormProps = {
  /** The agent to change, or none for a new one. */
  agent?: OwnedAgent;
  /** The agents that it can report to. */
  others: OwnedAgent[];
  /** Answers why it was refused, or null when it was saved. */
  save: (look: Look) => Promise<string | null>;
  /** Deletes it, and answers in the same way. */
  remove?: () => Promise<string | null>;
  onRemoved?: () => void;
  onDone?: () => void;
};

/** An agent's name, icon and whom it reports to, for a new agent or one that exists. */
function AgentForm({ agent, others, save: saveAgent, remove, onRemoved, onDone }: AgentFormProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  return (
    <form
      className={styles.form}
      aria-label={agent ? `Change ${agent.name}` : "Create an agent"}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        const look = {
          name: String(fields.get("name")),
          icon: fields.get("icon") as AgentIcon,
          reportsTo: String(fields.get("reportsTo") ?? "") || null,
        };
        save(
          () => saveAgent(look),
          () => (onDone ? onDone() : form.reset()),
        );
      }}
    >
      <div className={styles.fields}>
        <Field label={agent ? "Name" : "New agent"}>
          <input name="name" defaultValue={agent?.name} autoComplete="off" autoFocus={agent !== undefined} required />
        </Field>
        {others.length > 0 && (
          <Field label="Reports to">
            <select name="reportsTo" defaultValue={agent?.reportsTo ?? ""}>
              <option value="">Nobody</option>
              {others.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      <Refusal reason={refusal} onClose={clearRefusal} />
      <fieldset className={styles.icons}>
        <legend>Icon</legend>
        {agentIcons.map((icon) => (
          <label key={icon} title={icon}>
            <input type="radio" name="icon" value={icon} aria-label={icon} defaultChecked={icon === (agent?.icon ?? agentIcons[0])} />
            <AgentPicture icon={icon} />
          </label>
        ))}
      </fieldset>
      <div className={styles.buttons}>
        <Button primary disabled={isSaving}>
          {agent ? "Save" : "Create agent"}
        </Button>
        {agent && (
          <Button type="button" onClick={onDone}>
            Cancel
          </Button>
        )}
        {agent && remove && (
          <ConfirmButton
            action="Delete"
            fullAction={`Delete ${agent.name}`}
            consequence="Its token stops working at once, and it is gone from this list for good. Its name stays on what it did."
            disabled={isSaving}
            onConfirm={() => save(remove, onRemoved)}
          />
        )}
      </div>
    </form>
  );
}
