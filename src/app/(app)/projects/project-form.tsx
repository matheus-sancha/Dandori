"use client";

import { useActionState, useState } from "react";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { Refusal } from "@/ui/refusal";
import styles from "./projects.module.css";

export type ProjectFormState = {
  name: string;
  startDate: string;
  /** Only a project that exists has one to change. */
  quietDays?: number;
  /** Why the last try was refused. */
  reason?: string;
  isSaved?: boolean;
};

type ProjectFormProps = {
  /** What the form starts with. */
  project: Pick<ProjectFormState, "name" | "startDate" | "quietDays">;
  save: (state: ProjectFormState, form: FormData) => Promise<ProjectFormState>;
  saveLabel: string;
};

/** A project's name, start date and quiet limit, for a new project or one that exists. */
export function ProjectForm({ project, save, saveLabel }: ProjectFormProps) {
  const [state, submit, isSaving] = useActionState<ProjectFormState, FormData>(save, project);
  const { name, startDate, quietDays, reason, isSaved } = state;
  /** The try whose refusal was closed. */
  const [closed, setClosed] = useState<ProjectFormState | null>(null);
  return (
    <form action={submit} className={styles.form}>
      <Field label="Name">
        <input name="name" defaultValue={name} required autoComplete="off" />
      </Field>
      <div className={styles.short}>
        <Field label="Start date">
          <input name="startDate" type="date" defaultValue={startDate} required />
        </Field>
        {quietDays !== undefined && (
          <Field label="Days without activity until a running task shows Quiet">
            <input name="quietDays" type="number" min={1} max={365} defaultValue={quietDays} required />
          </Field>
        )}
      </div>
      <Refusal reason={state === closed ? null : reason} onClose={() => setClosed(state)} />
      <div className={styles.save}>
        <Button primary disabled={isSaving}>
          {saveLabel}
        </Button>
        <span role="status">{isSaved && !isSaving && "Saved"}</span>
      </div>
    </form>
  );
}
