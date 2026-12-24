"use client";

import { useActionState } from "react";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { Refusal } from "@/ui/refusal";
import styles from "./projects.module.css";

export type ProjectFormState = {
  name: string;
  startDate: string;
  /** Why the last try was refused. */
  reason?: string;
  isSaved?: boolean;
};

type ProjectFormProps = {
  /** What the form starts with. */
  project: { name: string; startDate: string };
  save: (state: ProjectFormState, form: FormData) => Promise<ProjectFormState>;
  saveLabel: string;
};

/** A project's name and start date, for a new project or one that exists. */
export function ProjectForm({ project, save, saveLabel }: ProjectFormProps) {
  const [{ name, startDate, reason, isSaved }, submit, isSaving] = useActionState<ProjectFormState, FormData>(save, project);
  return (
    <form action={submit} className={styles.form}>
      <Field label="Name">
        <input name="name" defaultValue={name} required autoComplete="off" />
      </Field>
      <Field label="Start date">
        <input name="startDate" type="date" defaultValue={startDate} required />
      </Field>
      <Refusal reason={reason} />
      <div className={styles.save}>
        <Button primary disabled={isSaving}>
          {saveLabel}
        </Button>
        <span role="status">{isSaved && !isSaving && "Saved"}</span>
      </div>
    </form>
  );
}
