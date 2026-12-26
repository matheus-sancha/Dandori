"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import type { Outcome, Recurrence, Role, Task, TaskStatus } from "@/model";
import { listActivity } from "@/server/activity";
import * as commands from "@/server/commands";
import { requirePerson } from "@/server/people";
import type { ProjectFormState } from "./project-form";

/* What the screens can change. The rules are in commands.ts, and these only say who is asking and show the result. */

export async function createProject(_: ProjectFormState, form: FormData): Promise<ProjectFormState> {
  const fields = readProjectForm(form);
  const outcome = await commands.createProject(await requirePerson("/projects/new"), fields);
  if (!outcome.ok) return { ...fields, reason: outcome.reason };
  redirect(`/projects/${outcome.value.id}`);
}

export async function updateProject(projectId: string, _: ProjectFormState, form: FormData): Promise<ProjectFormState> {
  const fields = { ...readProjectForm(form), quietDays: Number(form.get("quietDays")) };
  const person = await requireSettingsUser(projectId);
  const outcome = await commands.updateProject(person, { projectId, ...fields });
  if (!outcome.ok) return { ...fields, reason: outcome.reason };
  refresh();
  return { ...fields, isSaved: true };
}

/** Leads to the other projects, because this one has no page any more. */
export async function deleteProject(projectId: string) {
  const outcome = await commands.deleteProject(await requireSettingsUser(projectId), { projectId });
  if (outcome.ok) redirect("/projects");
  return outcome;
}

export async function addRepo(projectId: string, repo: string) {
  return show(await commands.addRepo(await requireSettingsUser(projectId), { projectId, repo }));
}

export async function removeRepo(projectId: string, repo: string) {
  return show(await commands.removeRepo(await requireSettingsUser(projectId), { projectId, repo }));
}

export async function addMember(projectId: string, memberId: string, role: Role) {
  return show(await commands.addMember(await requireMembersUser(projectId), { projectId, memberId, role }));
}

export async function changeRole(projectId: string, memberId: string, role: Role) {
  return show(await commands.changeRole(await requireMembersUser(projectId), { projectId, memberId, role }));
}

export async function removeMember(projectId: string, memberId: string) {
  return show(await commands.removeMember(await requireMembersUser(projectId), { projectId, memberId }));
}

export async function addBucket(projectId: string, name: string) {
  return show(await commands.addBucket(await requireBoardUser(projectId), { projectId, name }));
}

export async function updateBucket(projectId: string, bucketId: string, fields: { name?: string; position?: number }) {
  return show(await commands.updateBucket(await requireBoardUser(projectId), { projectId, bucketId, ...fields }));
}

export async function removeBucket(projectId: string, bucketId: string) {
  return show(await commands.removeBucket(await requireBoardUser(projectId), { projectId, bucketId }));
}

export async function updateTag(projectId: string, tagId: string, fields: Pick<Parameters<typeof commands.updateTag>[1], "name" | "color">) {
  return show(await commands.updateTag(await requireBoardUser(projectId), { projectId, tagId, ...fields }));
}

export async function createTask(projectId: string, fields: Omit<Parameters<typeof commands.createTask>[1], "projectId">) {
  return show(await commands.createTask(await requireBoardUser(projectId), { projectId, ...fields }));
}

export async function updateTask(
  { projectId, id }: TaskAddress,
  fields: Omit<Parameters<typeof commands.updateTask>[1], "taskId">,
) {
  return show(await commands.updateTask(await requireBoardUser(projectId), { taskId: id, ...fields }));
}

export async function deleteTask({ projectId, id }: TaskAddress) {
  return show(await commands.deleteTask(await requireBoardUser(projectId), { taskId: id }));
}

/** Undoes a change of a task's duration, earliest start or links, given the id of its activity entry. */
export async function undoChange(projectId: string, entryId: string) {
  return show(await commands.undoChange(await requireBoardUser(projectId), { entryId }));
}

export async function setTaskStatus({ projectId, id }: TaskAddress, status: TaskStatus) {
  return show(await commands.setTaskStatus(await requireBoardUser(projectId), { taskId: id, status }));
}

export async function setReviewer({ projectId, id }: TaskAddress, reviewer: string | null) {
  return show(await commands.setReviewer(await requireBoardUser(projectId), { taskId: id, reviewer }));
}

export async function makeRecurring({ projectId, id }: TaskAddress, recurrence: Recurrence) {
  return show(await commands.makeRecurring(await requireBoardUser(projectId), { taskId: id, ...recurrence }));
}

export async function changeRecurrence({ projectId, id }: TaskAddress, recurrence: Recurrence) {
  return show(await commands.changeRecurrence(await requireBoardUser(projectId), { taskId: id, ...recurrence }));
}

export async function stopRecurrence({ projectId, id }: TaskAddress) {
  return show(await commands.stopRecurrence(await requireBoardUser(projectId), { taskId: id }));
}

export async function submitForReview({ projectId, id }: TaskAddress) {
  return show(await commands.submitForReview(await requireBoardUser(projectId), { taskId: id }));
}

export async function approve({ projectId, id }: TaskAddress) {
  return show(await commands.approve(await requireBoardUser(projectId), { taskId: id }));
}

export async function sendBack({ projectId, id }: TaskAddress) {
  return show(await commands.sendBack(await requireBoardUser(projectId), { taskId: id }));
}

export async function correctActualDates(
  { projectId, id }: TaskAddress,
  dates: Omit<Parameters<typeof commands.correctActualDates>[1], "taskId">,
) {
  return show(await commands.correctActualDates(await requireBoardUser(projectId), { taskId: id, ...dates }));
}

export async function addDependency(projectId: string, link: Parameters<typeof commands.addDependency>[1]) {
  return show(await commands.addDependency(await requireBoardUser(projectId), link));
}

export async function updateDependency(
  projectId: string,
  dependencyId: string,
  fields: Omit<Parameters<typeof commands.updateDependency>[1], "dependencyId">,
) {
  return show(await commands.updateDependency(await requireBoardUser(projectId), { dependencyId, ...fields }));
}

export async function removeDependency(projectId: string, dependencyId: string) {
  return show(await commands.removeDependency(await requireBoardUser(projectId), { dependencyId }));
}

export async function postNote({ projectId, id }: TaskAddress, fields: Omit<Parameters<typeof commands.postNote>[1], "taskId">) {
  return show(await commands.postNote(await requireBoardUser(projectId), { taskId: id, ...fields }));
}

/** Reads a task's activity, newest first, or what came before one of its entries. */
export async function readActivity({ projectId, id }: TaskAddress, before?: string) {
  return listActivity(await requireBoardUser(projectId), { projectId, taskId: id, before });
}

export async function createMilestone(projectId: string, fields: Omit<Parameters<typeof commands.createMilestone>[1], "projectId">) {
  return show(await commands.createMilestone(await requireMilestonesUser(projectId), { projectId, ...fields }));
}

export async function createMilestoneTask(projectId: string, fields: Omit<Parameters<typeof commands.createMilestoneTask>[1], "projectId">) {
  return show(await commands.createMilestoneTask(await requireMilestonesUser(projectId), { projectId, ...fields }));
}

export async function createGoal(projectId: string, fields: Omit<Parameters<typeof commands.createGoal>[1], "projectId">) {
  return show(await commands.createGoal(await requireMilestonesUser(projectId), { projectId, ...fields }));
}

export async function updateGoal(projectId: string, goalId: string, fields: Omit<Parameters<typeof commands.updateGoal>[1], "goalId">) {
  return show(await commands.updateGoal(await requireMilestonesUser(projectId), { goalId, ...fields }));
}

export async function removeGoal(projectId: string, goalId: string) {
  return show(await commands.removeGoal(await requireMilestonesUser(projectId), { goalId }));
}

export async function createSprint(projectId: string, fields: Omit<Parameters<typeof commands.createSprint>[1], "projectId">) {
  return show(await commands.createSprint(await requireSettingsUser(projectId), { projectId, ...fields }));
}

export async function updateSprint(projectId: string, sprintId: string, fields: Omit<Parameters<typeof commands.updateSprint>[1], "sprintId">) {
  return show(await commands.updateSprint(await requireSettingsUser(projectId), { sprintId, ...fields }));
}

export async function removeSprint(projectId: string, sprintId: string) {
  return show(await commands.removeSprint(await requireSettingsUser(projectId), { sprintId }));
}

export async function takeBaseline(projectId: string, name: string) {
  return show(await commands.takeBaseline(await requireSettingsUser(projectId), { projectId, name }));
}

export async function renameBaseline(projectId: string, baselineId: string, name: string) {
  return show(await commands.renameBaseline(await requireSettingsUser(projectId), { baselineId, name }));
}

export async function deleteBaseline(projectId: string, baselineId: string) {
  return show(await commands.deleteBaseline(await requireSettingsUser(projectId), { baselineId }));
}

export async function pickBaseline(projectId: string, baselineId: string) {
  return show(await commands.pickBaseline(await requireSettingsUser(projectId), { baselineId }));
}

export async function claimTask({ projectId, id }: TaskAddress) {
  return show(await commands.claimTask(await requireBoardUser(projectId), { taskId: id }));
}

export async function addSubtask({ projectId, id }: TaskAddress, fields: Omit<Parameters<typeof commands.addSubtask>[1], "taskId">) {
  return show(await commands.addSubtask(await requireBoardUser(projectId), { taskId: id, ...fields }));
}

export async function updateSubtask(
  { projectId }: Pick<Task, "projectId">,
  subtaskId: string,
  fields: Omit<Parameters<typeof commands.updateSubtask>[1], "subtaskId">,
) {
  return show(await commands.updateSubtask(await requireBoardUser(projectId), { subtaskId, ...fields }));
}

type TaskAddress = Pick<Task, "projectId" | "id">;

const requireBoardUser = (projectId: string) => requirePerson(`/projects/${projectId}/board`);
const requireMilestonesUser = (projectId: string) => requirePerson(`/projects/${projectId}/milestones`);
const requireSettingsUser = (projectId: string) => requirePerson(`/projects/${projectId}/settings`);
const requireMembersUser = (projectId: string) => requirePerson(`/projects/${projectId}/members`);

/** Shows the change on the screen it was made from. */
function show<T>(outcome: Outcome<T>): Outcome<T> {
  if (outcome.ok) refresh();
  return outcome;
}

const readProjectForm = (form: FormData) => ({
  name: String(form.get("name") ?? ""),
  startDate: String(form.get("startDate") ?? ""),
});
