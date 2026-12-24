"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import type { Outcome, Task, TaskStatus } from "@/model";
import * as commands from "@/server/commands";
import { requirePerson } from "@/server/people";
import type { ProjectFormState } from "./project-form";

/* What the screens can change. The rules are in commands.ts, and these only say who is asking and show the result. */

export async function createProject(_: ProjectFormState, form: FormData): Promise<ProjectFormState> {
  const fields = readProjectForm(form);
  const outcome = await commands.createProject(await requirePerson("/projects/new"), fields);
  if (!outcome.ok) return { ...fields, reason: outcome.reason };
  redirect(`/projects/${outcome.value.id}/board`);
}

export async function updateProject(projectId: string, _: ProjectFormState, form: FormData): Promise<ProjectFormState> {
  const fields = readProjectForm(form);
  const person = await requirePerson(`/projects/${projectId}/settings`);
  const outcome = await commands.updateProject(person, { projectId, ...fields });
  if (!outcome.ok) return { ...fields, reason: outcome.reason };
  refresh();
  return { ...fields, isSaved: true };
}

export async function createTask(projectId: string, title: string) {
  return show(await commands.createTask(await requireBoardUser(projectId), { projectId, title }));
}

export async function updateTask(
  { projectId, id }: TaskAddress,
  fields: Partial<Pick<Task, "title" | "notes" | "duration" | "progress">>,
) {
  return show(await commands.updateTask(await requireBoardUser(projectId), { taskId: id, ...fields }));
}

export async function setTaskStatus({ projectId, id }: TaskAddress, status: TaskStatus) {
  return show(await commands.setTaskStatus(await requireBoardUser(projectId), { taskId: id, status }));
}

type TaskAddress = Pick<Task, "projectId" | "id">;

const requireBoardUser = (projectId: string) => requirePerson(`/projects/${projectId}/board`);

/** Shows the change on the screen it was made from. */
function show(outcome: Outcome<Task>): Outcome<Task> {
  if (outcome.ok) refresh();
  return outcome;
}

const readProjectForm = (form: FormData) => ({
  name: String(form.get("name") ?? ""),
  startDate: String(form.get("startDate") ?? ""),
});
