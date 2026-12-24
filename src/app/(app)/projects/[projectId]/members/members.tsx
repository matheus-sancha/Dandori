"use client";

import { useState, useTransition } from "react";
import type { Member, Outcome, Role } from "@/model";
import { may } from "@/rights";
import { Avatar } from "@/ui/avatar";
import { Button } from "@/ui/button";
import { ConfirmButton } from "@/ui/confirm-button";
import { Field } from "@/ui/field";
import { Refusal } from "@/ui/refusal";
import { addMember, changeRole, removeMember } from "../../actions";
import { attempt } from "../../attempt";
import styles from "./members.module.css";

type MembersProps = {
  projectId: string;
  members: Member[];
  viewer: Member;
  /** Who isn't in the project and could be. Only its Lead gets to know. */
  peopleToAdd: Omit<Member, "role">[];
};

/** Who is in a project and as what. Its Lead can change that here. */
export function Members({ projectId, members, viewer, peopleToAdd }: MembersProps) {
  const [isSaving, startSaving] = useTransition();
  const [refusal, setRefusal] = useState<string | null>(null);
  const save = (change: () => Promise<Outcome<unknown>>) =>
    startSaving(async () => {
      const reason = await attempt(change());
      startSaving(() => setRefusal(reason));
    });

  const canManage = may(viewer, "manage the project");
  return (
    <div className={styles.members}>
      <Refusal reason={refusal} />
      <ul className={styles.list} aria-label="Members">
        {members.map((member) => (
          <li key={member.id}>
            <Avatar name={member.name} />
            <div className={styles.name}>
              <strong>{member.name}</strong>
              <span>{member.githubLogin} on GitHub</span>
            </div>
            {canManage && member.role !== "Lead" ? (
              <div className={styles.controls}>
                <Field label={`Role of ${member.name}`} hideLabel>
                  <select
                    value={member.role}
                    disabled={isSaving}
                    onChange={(event) => {
                      const role = event.target.value as Role;
                      save(() => changeRole(projectId, member.id, role));
                    }}
                  >
                    <RoleOptions />
                  </select>
                </Field>
                {member.kind === "person" && (
                  <ConfirmButton
                    action="Make Lead"
                    fullAction={`Make ${member.name} the Lead`}
                    consequence="You stay in the project as a Member. From then on, only the new Lead can change its settings and members."
                    disabled={isSaving}
                    onConfirm={() => save(() => changeRole(projectId, member.id, "Lead"))}
                  />
                )}
                <ConfirmButton
                  action="Remove"
                  fullAction={`Remove ${member.name}`}
                  consequence="They no longer see the project, and they are taken off its tasks."
                  disabled={isSaving}
                  onConfirm={() => save(() => removeMember(projectId, member.id))}
                />
              </div>
            ) : (
              <span className={styles.role}>{member.role}</span>
            )}
          </li>
        ))}
      </ul>
      {canManage && (
        <section className={styles.add} aria-label="Add someone">
          <h2>Add someone</h2>
          {peopleToAdd.length > 0 ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                save(() => addMember(projectId, String(form.get("person")), form.get("role") as Role));
              }}
            >
              <Field label="Person">
                <select name="person">
                  {peopleToAdd.map(({ id, name, githubLogin }) => (
                    <option key={id} value={id}>
                      {name} ({githubLogin})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Role">
                <select name="role">
                  <RoleOptions />
                </select>
              </Field>
              <Button primary disabled={isSaving}>
                Add
              </Button>
            </form>
          ) : (
            <p>
              Everyone who uses Dandori is already here. To add someone else, put their GitHub username in the setting
              ALLOWED_GITHUB_ACCOUNTS, and ask them to sign in once.
            </p>
          )}
        </section>
      )}
    </div>
  );
}

/** What the Lead can choose. Someone becomes the Lead only when the Lead hands the project over. */
const RoleOptions = () => (
  <>
    <option>Member</option>
    <option>Sponsor</option>
  </>
);
