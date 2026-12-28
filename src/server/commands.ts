import type { PoolClient } from "pg";
import { z } from "zod";
import { isSameRepo, nameGitHubItem, readGitHubAddress, readRepo } from "@/github-address";
import {
  dependencyTypes,
  isMilestone,
  priorities,
  recurrenceUnits,
  roles,
  subtaskStatuses,
  tagColors,
  taskStatuses,
  weekdays,
  type Attachment,
  type Baseline,
  type Bucket,
  type Dependency,
  type Goal,
  type Member,
  type Milestone,
  type Outcome,
  type Participant,
  type Person,
  type Project,
  type Recurrence,
  type Repeat,
  type Sprint,
  type Subtask,
  type Tag,
  type Task,
  type TaskStatus,
} from "@/model";
import { findFirstDate, findNextDate } from "@/recurrence";
import { may, mayChangeRecurrence, mayChangeSubtask, mayReview, needsReviewer, type Action } from "@/rights";
import { copyPlan, scheduleTasks, waitsOn } from "@/schedule";
import { listCountedSubtasks, listOpenSubtasks } from "@/subtasks";
import { formatDay } from "@/ui/day";
import { isAllowed, today } from "./config";
import { database } from "./database";
import {
  dependencyColumns,
  findProjectId,
  goalColumns,
  listBaselines,
  listBuckets,
  listDependencies,
  listMembers,
  listPeopleToAdd,
  listSprints,
  listTasks,
  projectColumns,
  taskColumns,
} from "./projects";
import { addDueRepeatsIn, skipMissedDates } from "./repeats";

/*
 * Every change to a project goes through this file, whoever asks for it and from wherever. Each command checks the
 * rules, then writes the change and its activity entry together, or writes nothing and says why.
 */

/** A day to plan with. Dates only have four digits for the year, and a plan can go on for long after this one. */
const day = (missing: string) => z.iso.date(missing).refine((value) => value < "3000", "Pick a day before the year 3000.");
const projectName = z.string().trim().min(1, "Give the project a name.").max(200, "Keep the name under 200 characters.");
const startDate = day("Give the start date as a day, such as 2026-01-31.").describe("The day the project starts, YYYY-MM-DD");
const title = z.string().trim().min(1, "Give the task a title.").max(200, "Keep the title under 200 characters.");
const quietLimit = "The quiet limit has to be a whole number of days, from 1 to 365.";
const quietDays = z
  .number(quietLimit)
  .int(quietLimit)
  .min(1, quietLimit)
  .max(365, quietLimit)
  .describe("After how many days without an activity entry a running task shows Quiet");
const notes = z.string().max(20_000, "Keep the notes under 20,000 characters.");
const wholeDays = "The duration has to be a whole number of days, 1 or more.";
const duration = z
  .number(wholeDays)
  .int(wholeDays)
  .min(1, wholeDays)
  .max(10_000, "The duration can't be more than 10,000 days.")
  .describe("Whole calendar days");
const earliestStart = day("Give the earliest start as a day, such as 2026-01-31.").describe("YYYY-MM-DD");
const deadline = day("Give the deadline as a day, such as 2026-01-31.").describe("The day it has to be finished, YYYY-MM-DD");
const actualDate = day("Give the day as a date, such as 2026-01-31.").describe("YYYY-MM-DD");
const noSuchDependency = "There is no such link, or you aren't a member of its project.";
const dependencyId = z.uuid(noSuchDependency);
const dependencyType = z.enum(dependencyTypes, `A link can be ${dependencyTypes.join(" or ")}.`);
const wholeDelay = "The delay has to be a whole number of days, such as 2, 0 or -1.";
const farDelay = "The delay can't be more than 10,000 days.";
const delay = z
  .number(wholeDelay)
  .int(wholeDelay)
  .min(-10_000, farDelay)
  .max(10_000, farDelay)
  .describe("Whole calendar days. Below 0 the successor may start that many days early");
const percentage = "The progress has to be a whole number from 0 to 100.";
const progress = z.number(percentage).int(percentage).min(0, percentage).max(100, percentage).describe("A percentage");
const priority = z.enum(priorities, `A task's priority can be ${priorities.join(", ")}.`);
export const noSuchProject = "There is no such project, or you aren't a member of it.";
export const projectId = z.uuid(noSuchProject);
export const noSuchTask = "There is no such task, or you aren't a member of its project.";
export const taskId = z.uuid(noSuchTask);
const noSuchSubtask = "There is no such subtask, or you aren't a member of its project.";
const subtaskTitle = z.string().trim().min(1, "Give the subtask a title.").max(200, "Keep the title under 200 characters.");
const dueDate = day("Give the due date as a day, such as 2026-01-31.").describe("YYYY-MM-DD");
const noSuchMember = "There is no such member in this project.";
const memberId = z.uuid(noSuchMember);
const role = z.enum(roles, "There is no such role.");
const status = z.enum(taskStatuses, "There is no such status.");
const assignees = z.array(z.uuid("A task can only be assigned to members of its project.")).describe("The ids of members");
const noSuchChange = "There is no such change of yours that can be undone.";
const noSuchMilestone = "There is no such milestone in this project.";
const milestoneId = z.uuid(noSuchMilestone);
const milestoneTitle = z.string().trim().min(1, "Give the milestone a title.").max(200, "Keep the title under 200 characters.");
const noSuchGoal = "There is no such goal, or you aren't a member of its project.";
const goalId = z.uuid(noSuchGoal);
const statement = z.string().trim().min(1, "Say what the goal is.").max(300, "Keep the goal under 300 characters.");
const noSuchBaseline = "There is no such baseline, or you aren't a member of its project.";
const baselineId = z.uuid(noSuchBaseline);
const baselineName = z.string().trim().min(1, "Give the baseline a name.").max(100, "Keep the baseline's name under 100 characters.");
const noSuchBucket = "There is no such bucket in this project.";
const bucketId = z.uuid(noSuchBucket).describe("A bucket's id");
const noSuchPlace = "A bucket's place is a whole number, where 1 is the first.";
const bucketName = z.string().trim().min(1, "Give the bucket a name.").max(100, "Keep the bucket's name under 100 characters.");
const noSuchSprint = "There is no such sprint in this project.";
const sprint = z.uuid(noSuchSprint).describe("A sprint's id. The task isn't planned to start before the sprint does, and is Late when it is planned to finish after it ends");
const sprintName = z.string().trim().min(1, "Give the sprint a name.").max(100, "Keep the sprint's name under 100 characters.");
const sprintStart = day("Give the day the sprint starts, such as 2026-01-31.").describe("YYYY-MM-DD");
const sprintEnd = day("Give the day the sprint ends, such as 2026-01-31.").describe("Its last day, YYYY-MM-DD");
const unknownSprint = "There is no such sprint, or you aren't a member of its project.";
const sprintId = z.uuid(unknownSprint);
const wholeEvery = "How often it repeats has to be a whole number, 1 or more.";
const recurrence = z.object({
  every: z.number(wholeEvery).int(wholeEvery).min(1, wholeEvery).max(365, "A task can't repeat less often than every 365 days, weeks or months."),
  unit: z.enum(recurrenceUnits, `A task can repeat every ${recurrenceUnits.join(", ")}.`),
  /** Only used for weeks. */
  weekdays: z.array(z.enum(weekdays, "There is no such weekday.")),
  start: day("Give the day it repeats from, such as 2026-01-31."),
  end: day("Give the last day it can repeat on, such as 2026-01-31.").nullable(),
});
const tagName = z.string().trim().min(1, "Give the tag a name.").max(50, "Keep the tag under 50 characters.");
const tags = z.array(tagName).describe("Their names. An agent can only use tags that exist");
const noSuchTag = "There is no such tag.";
const attachment = z.object({
  name: z.string().trim().min(1, "Give the file a name.").max(200, "Keep the file's name under 200 characters."),
  url: z
    .url({ protocol: /^https?$/, normalize: true, error: "Give the file's address, starting with https:// or http://." })
    .max(2_000, "Keep the file's address under 2,000 characters."),
});
const noGitHubAddress = "Give the address of an issue or a pull request on GitHub, or write it as owner/repo#12.";
const githubAddress = z.string().trim().refine((text) => readGitHubAddress(text) !== null, noGitHubAddress);
const githubAddresses = z.array(githubAddress).describe("Issues and pull requests on GitHub that the task is about, each as its address or as owner/repo#12");
const repo = z.string().trim().refine((text) => readRepo(text) !== null, "Give the repo as owner/repo, or its address on GitHub.");

export const createProjectInput = z.object({ name: projectName, startDate });
export const updateProjectInput = z.object({ projectId, ...createProjectInput.partial().shape, quietDays: quietDays.optional() });
export const addRepoInput = z.object({ projectId, repo });
export const removeRepoInput = z.object({ projectId, repo });
export const addMemberInput = z.object({ projectId, memberId, role });
export const changeRoleInput = z.object({ projectId, memberId, role });
export const removeMemberInput = z.object({ projectId, memberId });
export const addBucketInput = z.object({ projectId, name: bucketName });
export const updateBucketInput = z.object({
  projectId,
  bucketId,
  name: bucketName.optional(),
  position: z.int(noSuchPlace).min(1, noSuchPlace).optional().describe("Its place in the order, where 1 is the first"),
});
export const removeBucketInput = z.object({ projectId, bucketId });
export const updateTagInput = z.object({
  projectId,
  tagId: z.uuid(noSuchTag),
  name: tagName.optional(),
  color: z.enum(tagColors, "There is no such colour for a tag.").optional(),
});
export const createTaskInput = z.object({
  projectId,
  title,
  ...z.object({ notes, duration, earliestStart, deadline, priority, assignees, bucket: bucketId, sprint, tags }).partial().shape,
  attachments: z.array(attachment).optional(),
  githubLinks: githubAddresses.optional(),
});
export const updateTaskInput = z.object({
  taskId,
  ...z.object({ title, notes, status, duration, progress, priority }).partial().shape,
  earliestStart: earliestStart.nullable().optional(),
  deadline: deadline.nullable().optional(),
  bucket: bucketId.nullable().optional(),
  sprint: sprint.nullable().optional(),
  // What to add and what to take off, not the whole list, so that two people who change it don't undo each other.
  ...z.object({ assign: assignees, unassign: assignees, tag: tags, untag: tags }).partial().shape,
  attach: z.array(attachment).optional(),
  detach: z.array(z.uuid("There is no such file on this task.")).optional().describe("The ids of files"),
  linkGithub: githubAddresses.optional(),
  unlinkGithub: z.array(z.uuid("There is no such GitHub link on this task.")).optional().describe("The ids of GitHub links"),
});
export const deleteTaskInput = z.object({ taskId });
export const deleteProjectInput = z.object({ projectId });
export const undoChangeInput = z.object({ entryId: z.string(noSuchChange).regex(/^\d{1,18}$/, noSuchChange) });
export const createMilestoneInput = z.object({ projectId, title: milestoneTitle, ...z.object({ notes, deadline, goals: z.array(statement) }).partial().shape });
export const createMilestoneTaskInput = z.object({ projectId, milestone: milestoneId, title, ...z.object({ duration, assignees }).partial().shape });
export const createGoalInput = z.object({ projectId, statement, milestone: milestoneId.describe("The milestone that reaches it") });
export const updateGoalInput = z.object({ goalId, statement: statement.optional(), milestone: milestoneId.optional() });
export const removeGoalInput = z.object({ goalId });
export const createSprintInput = z.object({ projectId, name: sprintName, start: sprintStart, end: sprintEnd });
export const updateSprintInput = z.object({ sprintId, ...createSprintInput.omit({ projectId: true }).partial().shape });
export const removeSprintInput = z.object({ sprintId });
export const takeBaselineInput = z.object({ projectId, name: baselineName });
export const renameBaselineInput = z.object({ baselineId, name: baselineName });
export const deleteBaselineInput = z.object({ baselineId });
export const pickBaselineInput = z.object({ baselineId });
export const claimTaskInput = z.object({ taskId });
export const setTaskStatusInput = z.object({ taskId, status });
export const setReviewerInput = z.object({ taskId, reviewer: z.uuid("A task's reviewer has to be a member of its project.").nullable() });
export const makeRecurringInput = z.object({ taskId, ...recurrence.shape, ...recurrence.pick({ weekdays: true, end: true }).partial().shape });
export const changeRecurrenceInput = z.object({ taskId, ...recurrence.partial().shape });
export const stopRecurrenceInput = z.object({ taskId });
export const reviewInput = z.object({ taskId });
export const correctActualDatesInput = z.object({ taskId, ...z.object({ actualStart: actualDate, actualFinish: actualDate }).partial().shape });
export const addDependencyInput = z.object({
  predecessor: taskId.describe("The task that comes first"),
  successor: taskId.describe("The task or milestone that waits on it"),
  type: dependencyType.default("Finish to Start"),
  delay: delay.default(0),
});
export const updateDependencyInput = z.object({ dependencyId, type: dependencyType.optional(), delay: delay.optional() });
export const removeDependencyInput = z.object({ dependencyId });
export const postNoteInput = z.object({
  taskId,
  text: z.string().trim().min(1, "Write something in the note.").max(5_000, "Keep the note under 5,000 characters."),
  isBlocked: z.boolean().optional().describe("Whether the task can't go on until someone helps"),
});
export const addSubtaskInput = z.object({
  taskId,
  title: subtaskTitle,
  ...z.object({ dueDate, assignees }).partial().shape,
});
export const updateSubtaskInput = z.object({
  subtaskId: z.uuid(noSuchSubtask),
  title: subtaskTitle.optional(),
  status: z.enum(subtaskStatuses, `A subtask can be ${subtaskStatuses.join(", ")}.`).optional(),
  progress: progress.optional(),
  dueDate: dueDate.nullable().optional(),
  ...z.object({ assign: assignees, unassign: assignees }).partial().shape,
});

/** Creates a project, with its author as the Lead, which an agent can't be. */
export function createProject(author: Person, input: z.input<typeof createProjectInput>): Promise<Outcome<Project>> {
  return change(author, createProjectInput, input, async (db, { name, startDate }) => {
    const { rows } = await db.query<Project>(
      `insert into dandori.projects (name, start_date) values ($1, $2) returning ${projectColumns}`,
      [name, startDate],
    );
    const project = rows[0]!;
    await db.query("insert into dandori.memberships (project_id, person_id, role) values ($1, $2, 'Lead')", [
      project.id,
      author.id,
    ]);
    const changes = differences({}, { name: project.name, startDate: project.startDate });
    return { value: project, entries: [{ projectId: project.id, action: "created the project", changes }] };
  });
}

export function updateProject(author: Participant, input: z.input<typeof updateProjectInput>): Promise<Outcome<Project>> {
  return change(author, updateProjectInput, input, async (db, { projectId, name, startDate, quietDays }) => {
    const before = await enterProject(db, author, projectId, "manage the project");
    const { rows } = await db.query<Project>(
      `update dandori.projects set name = coalesce($2, name), start_date = coalesce($3, start_date),
         quiet_days = coalesce($4, quiet_days)
       where id = $1 returning ${projectColumns}`,
      [projectId, name, startDate, quietDays],
    );
    const project = rows[0]!;
    const changes = differences(before, project);
    return { value: project, entries: [{ projectId, action: "changed the project", changes }] };
  });
}

/** Deletes a project for good, with everything in it and all that is written about it, and answers what it was. */
export function deleteProject(author: Participant, input: z.input<typeof deleteProjectInput>): Promise<Outcome<Project>> {
  return change(author, deleteProjectInput, input, async (db, { projectId }) => {
    const project = await enterProject(db, author, projectId, "manage the project");
    await db.query("update dandori.projects set picked_baseline_id = null where id = $1", [projectId]);
    const { rows: tasks } = await db.query<Pick<Task, "id">>("select id from dandori.tasks where project_id = $1", [projectId]);
    await db.query("delete from dandori.activity_entries where project_id = $1", [projectId]);
    await deleteTasks(db, tasks.map(({ id }) => id));
    for (const table of ["recurrences", "baselines", "sprints", "buckets", "memberships"]) {
      await db.query(`delete from dandori.${table} where project_id = $1`, [projectId]);
    }
    await db.query("delete from dandori.projects where id = $1", [projectId]);
    return { value: project, entries: [] };
  });
}

/** Lists a GitHub repo that the project is about. */
export function addRepo(author: Participant, input: z.input<typeof addRepoInput>): Promise<Outcome<Project>> {
  return changeRepos(author, addRepoInput, input, (repos, repo) => {
    const listed = repos.find((other) => isSameRepo(other, repo));
    if (listed) throw new Refusal(`${listed} is already in the list.`);
    return [...repos, repo];
  });
}

/** Takes a repo off that list. The links that tasks have to it stay. */
export const removeRepo = (author: Participant, input: z.input<typeof removeRepoInput>): Promise<Outcome<Project>> =>
  changeRepos(author, removeRepoInput, input, (repos, repo) => repos.filter((other) => !isSameRepo(other, repo)));

function changeRepos(
  author: Participant,
  schema: typeof addRepoInput,
  input: z.input<typeof addRepoInput>,
  rewrite: (repos: string[], repo: string) => string[],
): Promise<Outcome<Project>> {
  return change(author, schema, input, async (db, { projectId, repo }) => {
    const before = await enterProject(db, author, projectId, "manage the project");
    const project = { ...before, repos: rewrite(before.repos, readRepo(repo)!) };
    await db.query("update dandori.projects set repos = $2 where id = $1", [projectId, project.repos]);
    return { value: project, entries: [{ projectId, action: "changed the project", changes: differences(before, project) }] };
  });
}

/** Adds someone who has signed in before, or an agent. Only handing it over makes someone the Lead. */
export function addMember(author: Participant, input: z.input<typeof addMemberInput>): Promise<Outcome<Member>> {
  return change(author, addMemberInput, input, async (db, { projectId, memberId, role }) => {
    await enterProject(db, author, projectId, "manage the project");
    const members = await listMembers(author, projectId, db);
    const known = members.find(({ id }) => id === memberId);
    if (known) throw new Refusal(`${known.name} is already in this project.`);
    if (!(await listPeopleToAdd(author, projectId, db)).some(({ id }) => id === memberId)) {
      throw new Refusal("Only someone who may use Dandori and has signed in once can be added, or an agent of theirs that isn't revoked.");
    }
    if (role === "Lead") throw new Refusal("A project has one Lead. Add them as a Member first, and then make them the Lead.");
    if (role === "Sponsor") refuseSecondSponsor(members);

    await db.query("insert into dandori.memberships (project_id, person_id, role) values ($1, $2, $3)", [projectId, memberId, role]);
    const member = (await listMembers(author, projectId, db)).find(({ id }) => id === memberId)!;
    return { value: member, entries: [describeRoleChange(projectId, "added a member", member, null, role)] };
  });
}

/** Gives a member another role. Making someone the Lead hands the project over, and the Lead until then stays as a Member. */
export function changeRole(author: Participant, input: z.input<typeof changeRoleInput>): Promise<Outcome<Member>> {
  return change(author, changeRoleInput, input, async (db, { projectId, memberId, role }) => {
    await enterProject(db, author, projectId, "manage the project");
    const members = await listMembers(author, projectId, db);
    const member = findMember(members, memberId);
    const lead = members.find(({ role }) => role === "Lead")!;
    if (member.role === role) return { value: member, entries: [] };
    if (member === lead) throw new Refusal("A project always has a Lead. Make someone else the Lead first.");
    if (role === "Lead") {
      if (member.kind === "agent") throw new Refusal("An agent can't be the Lead. The Lead is always a person.");
      if (!isAllowed(member.githubLogin)) throw new Refusal(`${member.name} may no longer use Dandori, so they can't be the Lead.`);
    }
    if (role === "Sponsor") {
      refuseSecondSponsor(members);
      const theirs = await listTasksOf(db, projectId, memberId);
      if (theirs.length > 0) throw new Refusal(`The Sponsor holds no tasks or subtasks, and reviews none. Take ${member.name} off theirs first.`);
    }

    const setRole = async (member: Member, role: Member["role"]) => {
      await db.query("update dandori.memberships set role = $3 where project_id = $1 and person_id = $2", [projectId, member.id, role]);
      return describeRoleChange(projectId, "changed a role", member, member.role, role);
    };
    // The old Lead goes first, because there are never two.
    const entries = role === "Lead" ? [await setRole(lead, "Member")] : [];
    entries.push(await setRole(member, role));
    return { value: { ...member, role }, entries };
  });
}

/** Takes someone out of a project, and off its tasks, so that others can take those. What they had to review has no reviewer then. */
export function removeMember(author: Participant, input: z.input<typeof removeMemberInput>): Promise<Outcome<Member>> {
  return change(author, removeMemberInput, input, async (db, { projectId, memberId }) => {
    await enterProject(db, author, projectId, "manage the project");
    const member = findMember(await listMembers(author, projectId, db), memberId);
    if (member.role === "Lead") throw new Refusal("A project always has a Lead. Make someone else the Lead first.");

    const tasks = await listTasksOf(db, projectId, memberId);
    await db.query("delete from dandori.task_assignees where project_id = $1 and person_id = $2", [projectId, memberId]);
    await db.query("delete from dandori.subtask_assignees where project_id = $1 and person_id = $2", [projectId, memberId]);
    await db.query("update dandori.tasks set reviewer_id = null where project_id = $1 and reviewer_id = $2", [projectId, memberId]);
    await db.query("delete from dandori.memberships where project_id = $1 and person_id = $2", [projectId, memberId]);
    const withoutThem = <T extends Task | Subtask>(work: T): T => ({ ...work, assignees: work.assignees.filter((id) => id !== memberId) });
    const entries = tasks.flatMap((task) => [
      describeTaskChange("changed the task", task, { ...withoutThem(task), reviewer: task.reviewer === memberId ? null : task.reviewer }),
      ...task.subtasks.map((subtask) => describeSubtaskChange(task, "changed the subtask", subtask, withoutThem(subtask))),
    ]);
    return { value: member, entries: [describeRoleChange(projectId, "removed a member", member, member.role, null), ...entries] };
  });
}

/** Adds a bucket after the others. Each of these commands answers all buckets of the project. */
export function addBucket(author: Participant, input: z.input<typeof addBucketInput>): Promise<Outcome<Bucket[]>> {
  return change(author, addBucketInput, input, async (db, { projectId, name }) => {
    await enterProject(db, author, projectId, "manage the project");
    const before = await listBuckets(author, projectId, db);
    await db.query(
      `insert into dandori.buckets (project_id, name, position)
       select $1, $2, coalesce(max(position), 0) + 1 from dandori.buckets where project_id = $1`,
      [projectId, name],
    );
    const buckets = await listBuckets(author, projectId, db);
    return { value: buckets, entries: [describeBucketChange(projectId, before, buckets)] };
  });
}

/** Gives a bucket another name, another place in the order, or both. */
export function updateBucket(author: Participant, input: z.input<typeof updateBucketInput>): Promise<Outcome<Bucket[]>> {
  return change(author, updateBucketInput, input, async (db, { projectId, bucketId, name, position }) => {
    await enterProject(db, author, projectId, "manage the project");
    const before = await listBuckets(author, projectId, db);
    const bucket = findBucket(before, bucketId);
    if (name !== undefined) await db.query("update dandori.buckets set name = $2 where id = $1", [bucketId, name]);
    if (position !== undefined) {
      const order = before.filter((other) => other !== bucket).toSpliced(position - 1, 0, bucket);
      await db.query("update dandori.buckets set position = array_position($2::uuid[], id) where project_id = $1", [
        projectId,
        order.map(({ id }) => id),
      ]);
    }
    const buckets = await listBuckets(author, projectId, db);
    return { value: buckets, entries: [describeBucketChange(projectId, before, buckets)] };
  });
}

/** Removes a bucket. Its tasks stay, without one. */
export function removeBucket(author: Participant, input: z.input<typeof removeBucketInput>): Promise<Outcome<Bucket[]>> {
  return change(author, removeBucketInput, input, async (db, { projectId, bucketId }) => {
    await enterProject(db, author, projectId, "manage the project");
    const before = await listBuckets(author, projectId, db);
    findBucket(before, bucketId);
    const { rows: tasks } = await db.query<Task>(
      `select ${taskColumns} from dandori.tasks where bucket_id = $1 order by created_at, id`,
      [bucketId],
    );
    await db.query("update dandori.tasks set bucket_id = null where bucket_id = $1", [bucketId]);
    await db.query("delete from dandori.buckets where id = $1", [bucketId]);
    const buckets = await listBuckets(author, projectId, db);
    const entries = tasks.map((task) => describeTaskChange("changed the task", task, { ...task, bucket: null }));
    return { value: buckets, entries: [describeBucketChange(projectId, before, buckets), ...entries] };
  });
}

/**
 * Gives a tag another name, another colour, or both. All projects share the tag, so it changes in each of them. It is
 * changed from one of them, by someone who may do so there.
 */
export function updateTag(author: Participant, input: z.input<typeof updateTagInput>): Promise<Outcome<Tag>> {
  return change(author, updateTagInput, input, async (db, { projectId, tagId, name, color }) => {
    await enterProject(db, author, projectId, "change tags");
    if (author.kind !== "person") throw new Refusal("Only a person can change a tag.");
    // Tags can still be read and put on tasks, but none is created or changed until this command is done.
    await db.query("lock table dandori.tags in share row exclusive mode");
    const { rows: tags } = await db.query<Tag>("select id, name, color from dandori.tags where id = $1 or lower(name) = lower($2)", [
      tagId,
      name,
    ]);
    const before = tags.find(({ id }) => id === tagId);
    if (!before) throw new Refusal(noSuchTag);
    const namesake = tags.find(({ id }) => id !== tagId);
    if (namesake) throw new Refusal(`There is already a tag "${namesake.name}".`);
    const tag = { ...before, ...(name !== undefined && { name }), ...(color && { color }) };
    await db.query("update dandori.tags set name = $2, color = $3 where id = $1", [tagId, tag.name, tag.color]);
    const { rows: others } = await db.query<Pick<Task, "projectId">>(
      `select distinct project_id as "projectId" from dandori.tasks
       join dandori.task_tags on task_id = tasks.id where tag_id = $1 and project_id <> $2`,
      [tagId, projectId],
    );
    const changes = differences({ tag: before }, { tag });
    return { value: tag, entries: [{ projectId }, ...others].map(({ projectId }) => ({ projectId, action: "changed the tag", changes })) };
  });
}

/** Adds a task. Whoever adds it may fill it in at once, also when it isn't theirs to change afterwards. */
export function createTask(author: Participant, input: z.input<typeof createTaskInput>): Promise<Outcome<Task>> {
  return change(author, createTaskInput, input, async (db, { projectId, ...fields }) => {
    await enterProject(db, author, projectId, "add tasks");
    const { task, entry } = await insertTask(db, author, projectId, fields);
    return { value: task, entries: [entry] };
  });
}

/** Writes a new task, and answers it with the entry about it. */
async function insertTask(db: PoolClient, author: Participant, projectId: string, fields: Omit<z.output<typeof createTaskInput>, "projectId">) {
  const { title, notes, duration, earliestStart, deadline, priority, assignees = [], bucket, sprint, tags = [] } = fields;
  const { attachments = [], githubLinks = [] } = fields;
  const { rows } = await db.query<{ id: string }>(
    `insert into dandori.tasks (project_id, title, notes, duration, priority, earliest_start, deadline)
     values ($1, $2, coalesce($3, ''), coalesce($4, 1), coalesce($5, 'Medium'), $6, $7) returning id`,
    [projectId, title, notes, duration, priority, earliestStart, deadline],
  );
  const { id } = rows[0]!;
  await setAssignees(db, author, "task", { id, projectId, assignees: [] }, assignees);
  if (bucket) await setBucket(db, author, { id, projectId }, bucket);
  if (sprint) await setSprint(db, author, { id, projectId }, sprint);
  await addTags(db, author, id, tags);
  await addAttachments(db, id, attachments);
  await addGitHubLinks(db, id, githubLinks);
  const task = await readTask(db, id);
  const given = Object.fromEntries(Object.entries(task).filter(([field]) => fields[field as keyof typeof fields] !== undefined));
  const entry: NewEntry = { projectId, taskId: id, action: "added the task", changes: differences({}, given) };
  return { task, entry };
}

/**
 * Changes a task's fields. With a status it also moves the task, by the rules of setTaskStatus. A reviewer who may not
 * change the task gives a verdict with `approve` or `sendBack` instead.
 */
export function updateTask(author: Participant, input: z.input<typeof updateTaskInput>): Promise<Outcome<Task>> {
  return change(author, updateTaskInput, input, async (db, { taskId, status, ...fields }) => {
    const { title, notes, duration, progress, priority, bucket, sprint } = fields;
    const { assign = [], unassign = [], tag = [], untag = [], attach = [], detach = [], linkGithub = [], unlinkGithub = [] } = fields;
    const move = status && (await enterMove(db, author, taskId));
    const moved = move && (await moveByHand(db, author, move.role, move.task, status));
    const before = await enterTask(db, author, taskId, "change a task");
    const { earliestStart = before.earliestStart, deadline = before.deadline } = fields;
    if ([duration, progress, fields.earliestStart, sprint, fields.assign].some((given) => given !== undefined)) refuseMilestone(before);
    if (before.repeat && [fields.earliestStart, fields.deadline, sprint].some(Boolean)) throw new Refusal(onFixedDates);
    if (progress !== undefined && before.status === "Completed") {
      throw new Refusal("A Completed task is always at 100%. Move it to another status to change its progress.");
    }
    if (progress !== undefined && listCountedSubtasks(before).length > 0) {
      throw new Refusal("This task's progress is the mean of its subtasks. Change theirs instead.");
    }
    await db.query(
      `update dandori.tasks set title = coalesce($2, title), notes = coalesce($3, notes),
         duration = coalesce($4, duration), progress = coalesce($5, progress),
         priority = coalesce($6, priority), earliest_start = $7, deadline = $8
       where id = $1`,
      [taskId, title, notes, duration, progress, priority, earliestStart, deadline],
    );
    await setAssignees(db, author, "task", before, [...before.assignees.filter((id) => !unassign.includes(id)), ...assign]);
    if (bucket !== undefined) await setBucket(db, author, before, bucket);
    if (sprint !== undefined) await setSprint(db, author, before, sprint);
    await db.query(
      `delete from dandori.task_tags using dandori.tags
       where tags.id = tag_id and task_id = $1 and lower(name) in (select lower(untag) from unnest($2::text[]) as untag)`,
      [taskId, untag],
    );
    await addTags(db, author, taskId, tag);
    await db.query("delete from dandori.attachments where task_id = $1 and id = any ($2)", [taskId, detach]);
    await addAttachments(db, taskId, attach);
    await db.query("delete from dandori.github_links where task_id = $1 and id = any ($2)", [taskId, unlinkGithub]);
    await addGitHubLinks(db, taskId, linkGithub);
    const task = await readTask(db, taskId);
    return { value: task, entries: [...(moved?.entries ?? []), describeTaskChange("changed the task", before, task)] };
  });
}

/**
 * Deletes a task or a milestone for good, with all that is written about it, and answers what it was. What waited on it
 * stops waiting. A recurring task doesn't come back once its latest repeat is deleted.
 */
export function deleteTask(author: Participant, input: z.input<typeof deleteTaskInput>): Promise<Outcome<Task>> {
  return change(author, deleteTaskInput, input, async (db, { taskId }) => {
    const { task, role } = await enterMove(db, author, taskId);
    if (!may({ id: author.id, role }, "delete tasks")) throw new Refusal(refusals["delete tasks"]);
    const { projectId, title, repeat } = task;
    const entries: NewEntry[] = [{ projectId, action: "deleted the task", changes: { task: { from: title, to: null } } }];
    for (const link of await listDependencies(author, projectId, db)) {
      if (link.predecessor === taskId) entries.push((await deleteLink(db, projectId, link)).entry);
    }
    if (repeat) {
      await db.query(
        `update dandori.recurrences set next_on = null
         where id = $1 and not exists (select from dandori.tasks where recurrence_id = $1 and repeats_on > $2)`,
        [repeat.series, repeat.date],
      );
    }
    await deleteTasks(db, [taskId]);
    if (repeat) {
      await db.query("delete from dandori.recurrences where id = $1 and not exists (select from dandori.tasks where recurrence_id = $1)", [
        repeat.series,
      ]);
    }
    return { value: task, entries: [...entries, ...(await settleMilestones(db, author, projectId))] };
  });
}

/** Deletes tasks with everything that hangs on them. */
async function deleteTasks(db: PoolClient, ids: string[]) {
  await db.query("delete from dandori.activity_entries where task_id = any ($1)", [ids]);
  await db.query("delete from dandori.subtask_assignees where subtask_id in (select id from dandori.subtasks where task_id = any ($1))", [ids]);
  await db.query("delete from dandori.dependencies where predecessor_id = any ($1) or successor_id = any ($1)", [ids]);
  await db.query("delete from dandori.goals where milestone_id = any ($1)", [ids]);
  for (const table of ["subtasks", "task_assignees", "task_tags", "attachments", "github_links", "pauses", "baseline_tasks"]) {
    await db.query(`delete from dandori.${table} where task_id = any ($1)`, [ids]);
  }
  await db.query("delete from dandori.tasks where id = any ($1)", [ids]);
}

/** What dragging a bar on the Gantt changes. */
const draggedFields = ["duration", "earliestStart"] as const;

/**
 * Undoes what someone did on the Gantt: a change of a task's duration or earliest start, or of a link. The activity entry
 * of the change says what was there before. Only whoever made the change can undo it, and only while nobody else has
 * changed the task since.
 */
export function undoChange(author: Participant, input: z.input<typeof undoChangeInput>): Promise<Outcome<Task>> {
  return change(author, undoChangeInput, input, async (db, { entryId }) => {
    const { rows } = await db.query<{ taskId: string; changes: Changes }>(
      `select task_id as "taskId", changes from dandori.activity_entries
       where id = $1 and author_id = $2 and task_id is not null and subtask_id is null and note is null`,
      [entryId, author.id],
    );
    const { taskId, changes } = rows[0] ?? { taskId: "", changes: {} };
    const fields = Object.keys(changes);
    const { waitsOn } = changes;
    if (waitsOn) {
      const entries = await undoLink(db, author, entryId, taskId, waitsOn as LinkChange);
      return { value: await readTask(db, taskId), entries };
    }
    if (fields.length === 0 || !fields.every((field) => draggedFields.some((dragged) => dragged === field))) throw new Refusal(noSuchChange);

    const before = await enterTask(db, author, taskId, "change a task");
    await refuseChangedByOthers(db, author, entryId, taskId);
    if (draggedFields.some((field) => changes[field] && changes[field].to !== before[field])) {
      throw new Refusal("The task's duration or earliest start has changed again since, so that can't be undone any more.");
    }
    if (before.repeat && changes.earliestStart) throw new Refusal(onFixedDates);
    const { duration, earliestStart } = { ...before, ...Object.fromEntries(Object.entries(changes).map(([field, { from }]) => [field, from])) };
    await db.query("update dandori.tasks set duration = $2, earliest_start = $3 where id = $1", [taskId, duration, earliestStart]);
    const task = await readTask(db, taskId);
    return { value: task, entries: [describeTaskChange("changed the task", before, task)] };
  });
}

/** Puts a link into a task back as it was before a change, or takes it away when it wasn't there. */
async function undoLink(db: PoolClient, author: Participant, entryId: string, successor: string, { from, to }: LinkChange): Promise<NewEntry[]> {
  const projectId = await findProjectOf(db, author, successor);
  await enterProject(db, author, projectId, "change the plan");
  await refuseChangedByOthers(db, author, entryId, successor);
  // An entry from before undo existed doesn't say which task the link came from.
  const predecessor = (from ?? to)!.id;
  if (!predecessor) throw new Refusal(noSuchChange);
  if (!(await findProjectId(author, predecessor, db))) throw new Refusal("The task that it was linked to is deleted, so that can't be undone any more.");
  const link = (await listDependencies(author, projectId, db)).find((link) => link.predecessor === predecessor && link.successor === successor);
  if (link?.type !== to?.type || link?.delay !== to?.delay) {
    throw new Refusal("The link has changed again since, so that can't be undone any more.");
  }
  const { entry } = !link
    ? await insertLink(db, author, projectId, { predecessor, successor, type: from!.type, delay: from!.delay })
    : from
      ? await rewriteLink(db, projectId, link, from)
      : await deleteLink(db, projectId, link);
  return [entry, ...(await settleMilestones(db, author, projectId))];
}

/** For undoing a change of a task, which would hide what others did after it. A note changes nothing. */
async function refuseChangedByOthers(db: PoolClient, author: Participant, entryId: string, taskId: string) {
  const { rows } = await db.query<Pick<Participant, "name">>(
    `select name from dandori.activity_entries entries join dandori.people on people.id = author_id
     where task_id = $1 and entries.id > $2 and author_id <> $3 and note is null order by entries.id desc limit 1`,
    [taskId, entryId, author.id],
  );
  if (rows[0]) throw new Refusal(`${rows[0].name} has changed this task since, so that can't be undone any more.`);
}

/** Adds a milestone, with the goals it reaches. It completes by itself, once tasks are linked to it and all of them are done. */
export function createMilestone(author: Participant, input: z.input<typeof createMilestoneInput>): Promise<Outcome<Milestone>> {
  return change(author, createMilestoneInput, input, async (db, { projectId, title, notes, deadline, goals = [] }) => {
    await enterProject(db, author, projectId, "change the plan");
    const { rows } = await db.query<Milestone>(
      `insert into dandori.tasks (project_id, title, notes, duration, deadline) values ($1, $2, coalesce($3, ''), 0, $4) returning ${taskColumns}`,
      [projectId, title, notes, deadline],
    );
    const milestone = rows[0]!;
    const changes = differences({}, { title, ...(notes && { notes }), ...(deadline && { deadline }) });
    const entries: NewEntry[] = [{ projectId, taskId: milestone.id, action: "added the milestone", changes }];
    for (const statement of goals) entries.push(...describeGoalChange(projectId, null, await insertGoal(db, projectId, milestone.id, statement)));
    return { value: milestone, entries };
  });
}

/** Adds a task that a milestone waits on, which opens the milestone again when it was reached. */
export function createMilestoneTask(author: Participant, input: z.input<typeof createMilestoneTaskInput>): Promise<Outcome<Task>> {
  return change(author, createMilestoneTaskInput, input, async (db, { projectId, milestone, ...fields }) => {
    await enterProject(db, author, projectId, "change the plan");
    await findMilestone(db, projectId, milestone);
    const { task, entry } = await insertTask(db, author, projectId, fields);
    const link = await insertLink(db, author, projectId, { predecessor: task.id, successor: milestone, type: "Finish to Start", delay: 0 });
    return { value: task, entries: [entry, link.entry, ...(await settleMilestones(db, author, projectId))] };
  });
}

/** Ties what a project is for to one of its milestones. A goal's changes are written on its milestone. */
export function createGoal(author: Participant, input: z.input<typeof createGoalInput>): Promise<Outcome<Goal>> {
  return change(author, createGoalInput, input, async (db, { projectId, statement, milestone }) => {
    await enterProject(db, author, projectId, "change the plan");
    await findMilestone(db, projectId, milestone);
    const goal = await insertGoal(db, projectId, milestone, statement);
    return { value: goal, entries: describeGoalChange(projectId, null, goal) };
  });
}

/** Gives a goal other words, another milestone, or both. */
export function updateGoal(author: Participant, input: z.input<typeof updateGoalInput>): Promise<Outcome<Goal>> {
  return change(author, updateGoalInput, input, async (db, { goalId, statement, milestone }) => {
    const { projectId, goal: before } = await enterGoal(db, author, goalId);
    if (milestone) await findMilestone(db, projectId, milestone);
    const { rows } = await db.query<Goal>(
      `update dandori.goals set statement = coalesce($2, statement), milestone_id = coalesce($3, milestone_id)
       where id = $1 returning ${goalColumns}`,
      [goalId, statement, milestone],
    );
    const goal = rows[0]!;
    return { value: goal, entries: describeGoalChange(projectId, before, goal) };
  });
}

/** Removes a goal, and answers what it was. Its milestone stays. */
export function removeGoal(author: Participant, input: z.input<typeof removeGoalInput>): Promise<Outcome<Goal>> {
  return change(author, removeGoalInput, input, async (db, { goalId }) => {
    const { projectId, goal } = await enterGoal(db, author, goalId);
    await db.query("delete from dandori.goals where id = $1", [goalId]);
    return { value: goal, entries: describeGoalChange(projectId, goal, null) };
  });
}

/** Adds a time box to the plan. Tasks are put in it one by one. */
export function createSprint(author: Participant, input: z.input<typeof createSprintInput>): Promise<Outcome<Sprint>> {
  return change(author, createSprintInput, input, async (db, { projectId, ...planned }) => {
    await enterProject(db, author, projectId, "change the plan");
    refuseMisplaced(planned, await listSprints(author, projectId, db));
    const { rows } = await db.query<Pick<Sprint, "id">>(
      "insert into dandori.sprints (project_id, name, starts_on, ends_on) values ($1, $2, $3, $4) returning id",
      [projectId, planned.name, planned.start, planned.end],
    );
    const sprint = { ...rows[0]!, ...planned };
    return { value: sprint, entries: [describeSprintChange(projectId, "added a sprint", null, sprint)] };
  });
}

/** Gives a sprint another name or other days, which moves the planned dates of its tasks that haven't started. */
export function updateSprint(author: Participant, input: z.input<typeof updateSprintInput>): Promise<Outcome<Sprint>> {
  return change(author, updateSprintInput, input, async (db, { sprintId, ...fields }) => {
    const { projectId, sprint: before, sprints } = await enterSprint(db, author, sprintId);
    const { name = before.name, start = before.start, end = before.end } = fields;
    const sprint = { id: sprintId, name, start, end };
    refuseMisplaced(sprint, sprints.filter((other) => other !== before));
    await db.query("update dandori.sprints set name = $2, starts_on = $3, ends_on = $4 where id = $1", [sprintId, name, start, end]);
    return { value: sprint, entries: [describeSprintChange(projectId, "changed a sprint", before, sprint)] };
  });
}

/** Removes a sprint, and answers what it was. Its tasks stay, without one. */
export function removeSprint(author: Participant, input: z.input<typeof removeSprintInput>): Promise<Outcome<Sprint>> {
  return change(author, removeSprintInput, input, async (db, { sprintId }) => {
    const { projectId, sprint } = await enterSprint(db, author, sprintId);
    const { rows: tasks } = await db.query<Task>(
      `select ${taskColumns} from dandori.tasks where sprint_id = $1 order by created_at, id`,
      [sprintId],
    );
    await db.query("update dandori.tasks set sprint_id = null where sprint_id = $1", [sprintId]);
    await db.query("delete from dandori.sprints where id = $1", [sprintId]);
    const entries = tasks.map((task) => describeTaskChange("changed the task", task, { ...task, sprint: null }));
    return { value: sprint, entries: [describeSprintChange(projectId, "removed a sprint", sprint, null), ...entries] };
  });
}

/** Keeps the plan as it is now: when each task is planned, and for how long. */
export function takeBaseline(author: Participant, input: z.input<typeof takeBaselineInput>): Promise<Outcome<Baseline>> {
  return change(author, takeBaselineInput, input, async (db, { projectId, name }) => {
    const project = await enterProject(db, author, projectId, "change the plan");
    const [tasks, dependencies] = [await listTasks(author, projectId, db), await listDependencies(author, projectId, db)];
    const plan = Object.entries(copyPlan(tasks, scheduleTasks(project, tasks, dependencies, today())));
    const { rows } = await db.query<Pick<Baseline, "id">>(
      "insert into dandori.baselines (project_id, name, taken_on) values ($1, $2, $3) returning id",
      [projectId, name, today()],
    );
    const { id } = rows[0]!;
    await db.query(
      `insert into dandori.baseline_tasks (baseline_id, project_id, task_id, planned_start, planned_finish, duration)
       select $1, $2, * from unnest($3::uuid[], $4::date[], $5::date[], $6::integer[])`,
      [id, projectId, plan.map(([task]) => task), ...(["start", "finish", "duration"] as const).map((field) => plan.map(([, planned]) => planned[field]))],
    );
    const baseline = findBaseline(await listBaselines(author, projectId, db), id);
    return { value: baseline, entries: [describeBaselineChange(projectId, "took a baseline", null, baseline)] };
  });
}

/** Gives a baseline another name, which is all that can change about it. */
export function renameBaseline(author: Participant, input: z.input<typeof renameBaselineInput>): Promise<Outcome<Baseline>> {
  return change(author, renameBaselineInput, input, async (db, { baselineId, name }) => {
    const { projectId, baseline: before } = await enterBaseline(db, author, baselineId);
    await db.query("update dandori.baselines set name = $2 where id = $1", [baselineId, name]);
    const baseline = { ...before, name };
    return { value: baseline, entries: [describeBaselineChange(projectId, "renamed a baseline", before, baseline)] };
  });
}

/** Deletes a baseline, and answers what it was. When it was the picked one, the oldest that is left takes its place. */
export function deleteBaseline(author: Participant, input: z.input<typeof deleteBaselineInput>): Promise<Outcome<Baseline>> {
  return change(author, deleteBaselineInput, input, async (db, { baselineId }) => {
    const { projectId, baseline } = await enterBaseline(db, author, baselineId);
    await db.query("update dandori.projects set picked_baseline_id = null where picked_baseline_id = $1", [baselineId]);
    await db.query("delete from dandori.baseline_tasks where baseline_id = $1", [baselineId]);
    await db.query("delete from dandori.baselines where id = $1", [baselineId]);
    return { value: baseline, entries: [describeBaselineChange(projectId, "deleted a baseline", baseline, null)] };
  });
}

/** Measures the project against another baseline. */
export function pickBaseline(author: Participant, input: z.input<typeof pickBaselineInput>): Promise<Outcome<Baseline>> {
  return change(author, pickBaselineInput, input, async (db, { baselineId }) => {
    const { projectId, baseline, picked } = await enterBaseline(db, author, baselineId);
    if (baseline === picked) return { value: baseline, entries: [] };
    await db.query("update dandori.projects set picked_baseline_id = $2 where id = $1", [projectId, baselineId]);
    const changes = { pickedBaseline: { from: picked.name, to: baseline.name } };
    return { value: { ...baseline, isPicked: true }, entries: [{ projectId, action: "picked a baseline", changes }] };
  });
}

/** Assigns a task to whoever asks, when nobody holds it. Of two who ask at the same moment, the second is refused. */
export function claimTask(author: Participant, input: z.input<typeof claimTaskInput>): Promise<Outcome<Task>> {
  return change(author, claimTaskInput, input, async (db, { taskId }) => {
    const before = await enterTask(db, author, taskId, "take a task");
    refuseMilestone(before);
    if (before.assignees.includes(author.id)) throw new Refusal("This task is already yours.");
    if (before.assignees.length > 0) {
      const holders = (await listMembers(author, before.projectId, db)).filter(({ id }) => before.assignees.includes(id));
      throw new Refusal(`This task is already taken by ${nameAll(holders)}.`);
    }
    await setAssignees(db, author, "task", before, [author.id]);
    const task = await readTask(db, taskId);
    return { value: task, entries: [describeTaskChange("took the task", before, task)] };
  });
}

/** Picks who has to approve a task before it is Completed, or lets it be completed directly again. */
export function setReviewer(author: Participant, input: z.input<typeof setReviewerInput>): Promise<Outcome<Task>> {
  return change(author, setReviewerInput, input, async (db, { taskId, reviewer }) => {
    const before = await enterTask(db, author, taskId, "pick a reviewer");
    refuseMilestone(before);
    const member = (await listMembers(author, before.projectId, db)).find(({ id }) => id === reviewer);
    if (reviewer && !member) throw new Refusal("A task's reviewer has to be a member of its project.");
    if (member?.role === "Sponsor") throw new Refusal(`${member.name} is the Sponsor, who can't review tasks.`);
    if (member && before.assignees.includes(member.id)) {
      throw new Refusal(`${member.name} is assigned to this task, and nobody reviews their own work.`);
    }
    await db.query("update dandori.tasks set reviewer_id = $2 where id = $1", [taskId, reviewer]);
    const task = await readTask(db, taskId);
    return { value: task, entries: [describeTaskChange("picked the reviewer", before, task)] };
  });
}

/** Hands a task over to its reviewer. */
export const submitForReview = (author: Participant, { taskId }: z.input<typeof reviewInput>): Promise<Outcome<Task>> =>
  setTaskStatus(author, { taskId, status: "In Review" });

/** Completes a task that its reviewer finds good. */
export const approve = (author: Participant, input: z.input<typeof reviewInput>): Promise<Outcome<Task>> => review(author, input, "Completed");

/** Gives a task back to whoever it is assigned to, because its reviewer wants something changed. */
export const sendBack = (author: Participant, input: z.input<typeof reviewInput>): Promise<Outcome<Task>> => review(author, input, "On Going");

function review(author: Participant, input: z.input<typeof reviewInput>, verdict: "Completed" | "On Going"): Promise<Outcome<Task>> {
  return change(author, reviewInput, input, async (db, { taskId }) => {
    const { task, role } = await enterMove(db, author, taskId);
    if (!task.reviewer) throw new Refusal("This task has no reviewer.");
    if (task.status !== "In Review") throw new Refusal(`This task isn't In Review. It is ${task.status}.`);
    return moveByHand(db, author, role, task, verdict);
  });
}

/**
 * Moves a task to another status. A task that leaves Completed is no longer finished, so it loses its finish day. For the
 * reviewer of a task that is In Review, moving it to Completed or On Going approves it or sends it back.
 */
export function setTaskStatus(author: Participant, input: z.input<typeof setTaskStatusInput>): Promise<Outcome<Task>> {
  return change(author, setTaskStatusInput, input, async (db, { taskId, status }) => {
    const { task, role } = await enterMove(db, author, taskId);
    return moveByHand(db, author, role, task, status);
  });
}

/** Makes a move that a member asked for, when they may, with what enterMove answered. */
async function moveByHand(db: PoolClient, author: Participant, role: Member["role"], before: Task, status: TaskStatus) {
  const isVerdict = before.reviewer !== null && before.status === "In Review" && (status === "Completed" || status === "On Going");
  if (isVerdict && !mayReview(author, before)) {
    throw new Refusal(`Only ${await nameReviewer(db, author, before)}, this task's reviewer, can approve it or send it back.`);
  }
  if (!isVerdict && !may({ id: author.id, role }, "change a task", before)) throw new Refusal(refusals["change a task"]);
  if (before.reviewer && status === "Completed" && before.status !== "Completed" && !isVerdict) {
    throw new Refusal(`${await nameReviewer(db, author, before)} has to approve this task first. Move it to In Review to hand it over.`);
  }
  if (before.repeat && isClosed(before.status) && !isClosed(status)) await refuseSecondOpenRepeat(db, before.id, before.repeat);
  const isReplanned = status === "Not Started" && before.status !== "Completed";
  if (isMilestone(before) && status !== "Cancelled" && !isReplanned) {
    throw new Refusal("A milestone completes by itself, once everything before it is done. By hand it can only be cancelled and planned again.");
  }
  if (isWorkDone(status)) {
    if (needsReviewer(before, await listMembers(author, before.projectId, db))) {
      throw new Refusal("This task needs a reviewer first, because an agent works on it. The project's Lead picks one.");
    }
    refuseOpenSubtasks(before);
  }
  const task = await moveTask(db, before, status);
  const entries = [describeTaskChange(nameMove(before, status), before, task), ...(await settleMilestones(db, author, task.projectId))];
  if (before.repeat && isClosed(status) && !isClosed(before.status)) {
    entries.push(describeSkippedDates(task, await skipMissedDates(db, before.repeat)));
  }
  return { value: await readTask(db, before.id), entries };
}

async function nameReviewer(db: PoolClient, author: Participant, task: Task): Promise<string> {
  return findMember(await listMembers(author, task.projectId, db), task.reviewer!).name;
}

/** What a move is called in the activity. Between a task and its reviewer it is more than another status. */
function nameMove({ status: from, reviewer }: Task, to: TaskStatus): string {
  if (reviewer && to === "In Review") return "handed the task over for review";
  if (reviewer && from === "In Review" && to === "Completed") return "approved the task";
  if (reviewer && from === "In Review" && to === "On Going") return "sent the task back";
  return "moved the task";
}

/**
 * Makes a task the first repeat of a recurring one. From then on it sits beside the plan, on fixed dates. The next repeat
 * is there from the first fixed date after this one is closed.
 */
export function makeRecurring(author: Participant, input: z.input<typeof makeRecurringInput>): Promise<Outcome<Task>> {
  return change(author, makeRecurringInput, input, async (db, { taskId, ...rule }) => {
    const { task: before, role } = await enterMove(db, author, taskId);
    if (!may({ id: author.id, role }, "add tasks")) throw new Refusal(refusals["add tasks"]);
    if (isMilestone(before)) throw new Refusal("A milestone is a moment in the plan, so it can't repeat.");
    if (before.repeat) throw new Refusal("This task already repeats.");
    if (isClosed(before.status)) throw new Refusal(`This task is ${before.status}. Move it to another status first.`);
    const links = await listDependencies(author, before.projectId, db);
    if (links.some(({ predecessor, successor }) => predecessor === taskId || successor === taskId)) {
      throw new Refusal("A linked task moves with the plan, so it can't repeat on fixed dates. Remove its links first.");
    }
    const recurrence = checkRecurrence({ weekdays: [], end: null, ...rule });
    const date = findFirstDate(recurrence);
    if (!date) throw new Refusal(endsTooEarly);
    const { rows } = await db.query<{ id: string }>(
      `insert into dandori.recurrences (project_id, every, unit, weekdays, starts_on, ends_on, next_on, created_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [before.projectId, ...listRule(recurrence), findNextDate(recurrence, date), author.id],
    );
    await db.query(
      `update dandori.tasks set recurrence_id = $2, repeats_on = $3, earliest_start = null, deadline = null, sprint_id = null where id = $1`,
      [taskId, rows[0]!.id, date],
    );
    const task = await readTask(db, taskId);
    return { value: task, entries: [describeTaskChange("made the task recurring", before, task)] };
  });
}

/**
 * Changes how often a task repeats, from tomorrow on. The repeat that is open keeps its date, unless that is still to come
 * and nobody has started on it. A task that was stopped repeats again.
 */
export function changeRecurrence(author: Participant, input: z.input<typeof changeRecurrenceInput>): Promise<Outcome<Task>> {
  return change(author, changeRecurrenceInput, input, async (db, { taskId, ...fields }) => {
    const { task: before, repeat, open, entries } = await enterRecurrence(db, author, taskId);
    const recurrence = checkRecurrence({ ...repeat.recurrence, ...fields });
    let last = today();
    if (open?.repeat && open.repeat.date > last) {
      const date = open.status === "Not Started" ? findNextDate(recurrence, last) : open.repeat.date;
      if (!date) throw new Refusal(endsTooEarly);
      await db.query("update dandori.tasks set repeats_on = $2 where id = $1", [open.id, date]);
      last = date;
    }
    await db.query(
      `update dandori.recurrences set every = $2, unit = $3, weekdays = $4, starts_on = $5, ends_on = $6, next_on = $7 where id = $1`,
      [repeat.series, ...listRule(recurrence), findNextDate(recurrence, last)],
    );
    const task = await readTask(db, taskId);
    return { value: task, entries: [describeTaskChange("changed how the task repeats", before, task), ...entries] };
  });
}

/** Lets no more repeats come. Those that are there stay beside the plan, also one that is still open. */
export function stopRecurrence(author: Participant, input: z.input<typeof stopRecurrenceInput>): Promise<Outcome<Task>> {
  return change(author, stopRecurrenceInput, input, async (db, { taskId }) => {
    const { task: before, repeat, entries } = await enterRecurrence(db, author, taskId);
    await db.query("update dandori.recurrences set next_on = null where id = $1", [repeat.series]);
    const task = await readTask(db, taskId);
    return { value: task, entries: [describeTaskChange("stopped the task from repeating", before, task), ...entries] };
  });
}

/** Corrects the days a task really started and finished, when its status was changed on another day. */
export function correctActualDates(author: Participant, input: z.input<typeof correctActualDatesInput>): Promise<Outcome<Task>> {
  return change(author, correctActualDatesInput, input, async (db, { taskId, ...dates }) => {
    const before = await enterTask(db, author, taskId, "change the plan");
    const { actualStart = before.actualStart, actualFinish = before.actualFinish } = dates;
    if (isMilestone(before) && (dates.actualStart || before.status !== "Completed")) {
      throw new Refusal("A milestone only has the day it was reached, which can be corrected once it is.");
    }
    if (before.status === "Not Started") throw new Refusal("This task hasn't started. Move it to On Going first.");
    if (dates.actualFinish && before.status !== "Completed") throw new Refusal("This task isn't finished. Move it to Completed first.");
    if ([actualStart, actualFinish].some((day) => day !== null && day > today())) {
      throw new Refusal("A task can't have started or finished on a day that is still to come.");
    }
    if (actualStart && actualFinish && actualStart > actualFinish) throw new Refusal("A task can't finish before it started.");
    await db.query("update dandori.tasks set actual_start = $2, actual_finish = $3 where id = $1", [taskId, actualStart, actualFinish]);
    const task = await readTask(db, taskId);
    return { value: task, entries: [describeTaskChange("corrected the dates", before, task)] };
  });
}

/** Makes one task wait on another. A link's changes are written on the task that waits, because its dates follow from it. */
export function addDependency(author: Participant, input: z.input<typeof addDependencyInput>): Promise<Outcome<Dependency>> {
  return change(author, addDependencyInput, input, async (db, { predecessor, successor, type, delay }) => {
    const projectId = await findProjectOf(db, author, successor);
    const isSameProject = (await findProjectOf(db, author, predecessor)) === projectId;
    await enterProject(db, author, projectId, "change the plan");
    if (!isSameProject) throw new Refusal("A task can only be linked to tasks of its own project.");
    if (predecessor === successor) throw new Refusal("A task can't wait on itself.");
    const { dependency, entry } = await insertLink(db, author, projectId, { predecessor, successor, type, delay });
    return { value: dependency, entries: [entry, ...(await settleMilestones(db, author, projectId))] };
  });
}

/*
 * What writes a link, for the commands on links and for undoing them. The project is locked by then, and each answers the
 * link with the entry about it.
 */

async function insertLink(db: PoolClient, author: Participant, projectId: string, link: Omit<Dependency, "id">) {
  const { predecessor, successor, type, delay } = link;
  await refuseStartOfMilestone(db, successor, type);
  for (const { title, repeat } of [await readTask(db, predecessor), await readTask(db, successor)]) {
    if (repeat) throw new Refusal(`"${title}" repeats on fixed dates, so it can't be linked to other tasks.`);
  }
  const dependencies = await listDependencies(author, projectId, db);
  if (dependencies.some((link) => [link.predecessor, link.successor].every((id) => id === predecessor || id === successor))) {
    throw new Refusal("These two tasks are already linked. Change that link instead.");
  }
  if (waitsOn(predecessor, successor, dependencies)) {
    const [first, second] = [await readTask(db, predecessor), await readTask(db, successor)];
    throw new Refusal(`That would close a loop, because "${first.title}" already waits on "${second.title}" through other tasks.`);
  }
  const { rows } = await db.query<Dependency>(
    `insert into dandori.dependencies (project_id, predecessor_id, successor_id, type, delay)
     values ($1, $2, $3, $4, $5) returning ${dependencyColumns}`,
    [projectId, predecessor, successor, type, delay],
  );
  const dependency = rows[0]!;
  return { dependency, entry: await describeDependencyChange(db, projectId, "added a link", null, dependency) };
}

async function rewriteLink(db: PoolClient, projectId: string, before: Dependency, { type, delay }: Partial<Pick<Dependency, "type" | "delay">>) {
  await refuseStartOfMilestone(db, before.successor, type);
  const { rows } = await db.query<Dependency>(
    `update dandori.dependencies set type = coalesce($2, type), delay = coalesce($3, delay) where id = $1 returning ${dependencyColumns}`,
    [before.id, type, delay],
  );
  const dependency = rows[0]!;
  return { dependency, entry: await describeDependencyChange(db, projectId, "changed a link", before, dependency) };
}

async function deleteLink(db: PoolClient, projectId: string, dependency: Dependency) {
  await db.query("delete from dandori.dependencies where id = $1", [dependency.id]);
  return { dependency, entry: await describeDependencyChange(db, projectId, "removed a link", dependency, null) };
}

/** Gives a link another type, another delay, or both. */
export function updateDependency(author: Participant, input: z.input<typeof updateDependencyInput>): Promise<Outcome<Dependency>> {
  return change(author, updateDependencyInput, input, async (db, { dependencyId, type, delay }) => {
    const { projectId, dependency: before } = await enterDependency(db, author, dependencyId);
    const { dependency, entry } = await rewriteLink(db, projectId, before, { type, delay });
    return { value: dependency, entries: [entry] };
  });
}

/** Removes a link, and answers what it was. */
export function removeDependency(author: Participant, input: z.input<typeof removeDependencyInput>): Promise<Outcome<Dependency>> {
  return change(author, removeDependencyInput, input, async (db, { dependencyId }) => {
    const { projectId, dependency } = await enterDependency(db, author, dependencyId);
    const { entry } = await deleteLink(db, projectId, dependency);
    return { value: dependency, entries: [entry, ...(await settleMilestones(db, author, projectId))] };
  });
}

/** Says something on a task's activity. A Blocked note flags the task until a later note or a move to another status. */
export function postNote(author: Participant, input: z.input<typeof postNoteInput>): Promise<Outcome<Task>> {
  return change(author, postNoteInput, input, async (db, { taskId, text, isBlocked = false }) => {
    const task = await enterTask(db, author, taskId, "post notes");
    const entry = { projectId: task.projectId, taskId, action: "posted a note", changes: {}, note: { text, isBlocked } };
    return { value: task, entries: [entry] };
  });
}

/** Adds a subtask after the others. This command and the next answer the task it is part of. */
export function addSubtask(author: Participant, input: z.input<typeof addSubtaskInput>): Promise<Outcome<Task>> {
  return change(author, addSubtaskInput, input, async (db, { taskId, title, dueDate, assignees = [] }) => {
    const before = await enterTask(db, author, taskId, "add tasks");
    const { projectId, status } = before;
    refuseMilestone(before);
    refuseOpenSubtaskIn(status);
    const { rows } = await db.query<{ id: string }>(
      "insert into dandori.subtasks (task_id, project_id, title, due_date) values ($1, $2, $3, $4) returning id",
      [taskId, projectId, title, dueDate],
    );
    const { id } = rows[0]!;
    await setAssignees(db, author, "subtask", { id, projectId, assignees: [] }, assignees);
    const task = await readTask(db, taskId);
    const given = { title, ...(dueDate && { dueDate }), ...(assignees.length > 0 && { assignees }) };
    const entry = { projectId, taskId, subtaskId: id, action: "added the subtask", changes: differences({}, given) };
    return { value: task, entries: [entry] };
  });
}

/** Changes a subtask. Starting it also starts its task, when that is Not Started. */
export function updateSubtask(author: Participant, input: z.input<typeof updateSubtaskInput>): Promise<Outcome<Task>> {
  return change(author, updateSubtaskInput, input, async (db, { subtaskId, ...fields }) => {
    const { task: before, subtask } = await enterSubtask(db, author, subtaskId);
    const { title, progress, assign = [], unassign = [] } = fields;
    const { status = subtask.status, dueDate = subtask.dueDate } = fields;
    if (progress !== undefined && status === "Completed") {
      throw new Refusal("A Completed subtask is always at 100%. Move it to another status to change its progress.");
    }
    const actualFinish = status === "Completed" ? (subtask.actualFinish ?? today()) : null;
    await db.query(
      `update dandori.subtasks set title = coalesce($2, title), progress = coalesce($3, progress), status = $4, due_date = $5,
         actual_finish = $6
       where id = $1`,
      [subtaskId, title, progress, status, dueDate, actualFinish],
    );
    const holder = { ...subtask, projectId: before.projectId };
    await setAssignees(db, author, "subtask", holder, [...subtask.assignees.filter((id) => !unassign.includes(id)), ...assign]);

    const task = await readTask(db, before.id);
    if (listOpenSubtasks(task).length > listOpenSubtasks(before).length) refuseOpenSubtaskIn(before.status);
    const entries = [describeSubtaskChange(task, "changed the subtask", subtask, findSubtask(task, subtaskId))];
    if (status !== "On Going" || subtask.status === "On Going" || task.status !== "Not Started") return { value: task, entries };
    const started = await moveTask(db, task, "On Going");
    return { value: started, entries: [...entries, describeTaskChange("moved the task", task, started)] };
  });
}

type Changes = Record<string, { from: unknown; to: unknown }>;
/** A link as an entry on the task that waits keeps it, with the id and the title of the task that comes first. */
type WrittenLink = Pick<Dependency, "type" | "delay"> & { id?: string; title: string };
/** Without a `from` the link was added, and without a `to` it was removed. */
type LinkChange = { from: WrittenLink | null; to: WrittenLink | null };
type NewEntry = {
  projectId: string;
  taskId?: string;
  subtaskId?: string;
  memberId?: string;
  action: string;
  changes: Changes;
  note?: { text: string; isBlocked: boolean };
};

/** Thrown inside a command to undo it and tell whoever asked why. */
class Refusal extends Error {}

/** Checks the input, then writes what `write` does and the entries it returns, all or nothing. */
async function change<Schema extends z.ZodType, T>(
  author: Participant,
  schema: Schema,
  input: z.input<Schema>,
  write: (db: PoolClient, input: z.output<Schema>) => Promise<{ value: T; entries: NewEntry[] }>,
): Promise<Outcome<T>> {
  const checked = schema.safeParse(input);
  if (!checked.success) return { ok: false, reason: checked.error.issues[0]!.message };

  const db = await database().connect();
  let broken: unknown;
  try {
    await db.query("begin");
    const { value, entries } = await write(db, checked.data);
    const written: string[] = [];
    for (const entry of entries) {
      // Saving something as it already was isn't a change.
      if (entry.note || Object.keys(entry.changes).length > 0) written.push(await addEntry(db, author, entry));
    }
    await db.query("commit");
    // What else follows from the change, such as a milestone that is reached, comes after its own entry.
    return { ok: true, value, entry: written[0] };
  } catch (error) {
    await db.query("rollback").catch((failure) => (broken = failure));
    if (error instanceof Refusal) return { ok: false, reason: error.message };
    throw error;
  } finally {
    // A connection that couldn't roll back is closed instead of being used again.
    db.release(broken !== undefined);
  }
}

/** Writes an entry, and answers its id. */
async function addEntry(db: PoolClient, author: Participant, entry: NewEntry): Promise<string> {
  const { projectId, taskId, subtaskId, memberId, action, changes, note } = entry;
  const app = author.kind === "person" ? author.app : null;
  const { rows } = await db.query<{ id: string }>(
    `insert into dandori.activity_entries (project_id, task_id, subtask_id, member_id, author_id, app, action, changes, note, is_blocked)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id::text`,
    [projectId, taskId, subtaskId, memberId, author.id, app, action, changes, note?.text, note?.isBlocked ?? false],
  );
  return rows[0]!.id;
}

function differences(before: Record<string, unknown>, after: Record<string, unknown>): Changes {
  const changed = Object.entries(after).filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(before[field]));
  return Object.fromEntries(changed.map(([field, to]) => [field, { from: before[field] ?? null, to }]));
}

const describeTaskChange = (action: string, before: Task, after: Task): NewEntry => ({
  projectId: after.projectId,
  taskId: after.id,
  action,
  changes: differences(before, after),
});

/** On the repeat that was open on those dates. */
const describeSkippedDates = ({ projectId, id }: Task, dates: string[]): NewEntry => ({
  projectId,
  taskId: id,
  action: "skipped repeats",
  changes: dates.length > 0 ? { skippedDates: { from: null, to: dates } } : {},
});

const describeSubtaskChange = (task: Task, action: string, before: Subtask, after: Subtask): NewEntry => ({
  projectId: task.projectId,
  taskId: task.id,
  subtaskId: after.id,
  action,
  changes: differences(before, after),
});

function describeRoleChange(projectId: string, action: string, { id }: Member, from: string | null, to: string | null): NewEntry {
  return { projectId, memberId: id, action, changes: { role: { from, to } } };
}

const describeBucketChange = (projectId: string, before: Bucket[], after: Bucket[]): NewEntry => ({
  projectId,
  action: "changed the buckets",
  changes: differences({ buckets: before.map(({ name }) => name) }, { buckets: after.map(({ name }) => name) }),
});

/** The link is named by the title of the task that comes first. Without a `before` it is new, and without an `after` it is gone. */
async function describeDependencyChange(
  db: PoolClient,
  projectId: string,
  action: string,
  before: Dependency | null,
  after: Dependency | null,
): Promise<NewEntry> {
  const { predecessor, successor } = (after ?? before)!;
  const { title } = await readTask(db, predecessor);
  const write = (link: Dependency | null) => ({
    waitsOn: link && ({ id: predecessor, title, type: link.type, delay: link.delay } satisfies WrittenLink),
  });
  return { projectId, taskId: successor, action, changes: differences(write(before), write(after)) };
}

async function insertGoal(db: PoolClient, projectId: string, milestone: string, statement: string): Promise<Goal> {
  const { rows } = await db.query<Goal>(
    `insert into dandori.goals (project_id, milestone_id, statement) values ($1, $2, $3) returning ${goalColumns}`,
    [projectId, milestone, statement],
  );
  return rows[0]!;
}

/** A goal's entries are on its milestone, and on both when it moves from one to another. */
function describeGoalChange(projectId: string, before: Goal | null, after: Goal | null): NewEntry[] {
  const describe = (milestone: string, action: string, from: Goal | null, to: Goal | null): NewEntry => ({
    projectId,
    taskId: milestone,
    action,
    changes: differences({ goal: from?.statement ?? null }, { goal: to?.statement ?? null }),
  });
  if (before && before.milestone === after?.milestone) return [describe(after.milestone, "changed a goal", before, after)];
  return [
    ...(before ? [describe(before.milestone, "removed a goal", before, null)] : []),
    ...(after ? [describe(after.milestone, "added a goal", null, after)] : []),
  ];
}

const describeBaselineChange = (projectId: string, action: string, before: Baseline | null, after: Baseline | null): NewEntry => ({
  projectId,
  action,
  changes: differences({ baseline: before?.name ?? null }, { baseline: after?.name ?? null }),
});

const describeSprintChange = (projectId: string, action: string, before: Sprint | null, after: Sprint | null): NewEntry => ({
  projectId,
  action,
  changes: differences({ sprint: before }, { sprint: after }),
});

export const refusals: Record<Action, string> = {
  "manage the project": "Only the project's Lead can change its settings, members and buckets.",
  "change the plan": "Only the project's Lead can change its links, sprints, milestones, goals and baselines, and correct the days that tasks started and finished.",
  "pick a reviewer": "Only the project's Lead can pick a task's reviewer.",
  "change tags": "The Sponsor can see a project but not change tags.",
  "add tasks": "The Sponsor can see a project but not add tasks to it.",
  "post notes": "The Sponsor can see a project but not post notes on its tasks.",
  "delete tasks": "Only the project's Lead can delete a task.",
  "take a task": "The Sponsor can see a project but not take its tasks.",
  "change a task": "Only the Lead and whoever a task is assigned to can change it.",
};

/*
 * Every command first locks the project: alone to manage it, and together with others to work on its tasks. So nobody's
 * role or membership changes halfway through a command. What is read after the lock is how things are now.
 */

/** The project as it is now, kept from changing until this command is done. Refuses whoever may not do `action` in it. */
async function enterProject(
  db: PoolClient,
  person: Participant,
  id: string,
  action: "manage the project" | "change the plan" | "add tasks" | "change tags",
): Promise<Project> {
  const isAlone = action === "manage the project" || action === "change the plan";
  const { project, role } = await lockProject(db, person, id, isAlone ? "update" : "share");
  if (!may({ id: person.id, role }, action)) throw new Refusal(refusals[action]);
  return project;
}

async function lockProject(db: PoolClient, person: Participant, id: string, strength: "update" | "share") {
  await db.query(`select from dandori.projects where id = $1 for ${strength}`, [id]);
  const { rows } = await db.query<Project & Pick<Member, "role">>(
    `select ${projectColumns}, memberships.role from dandori.projects
     join dandori.memberships on memberships.project_id = projects.id
     where projects.id = $1 and memberships.person_id = $2`,
    [id, person.id],
  );
  if (!rows[0]) throw new Refusal(noSuchProject);
  const { role, ...project } = rows[0];
  return { project, role };
}

/** The task as it is now, kept from changing until this command is done. Refuses whoever may not do `action` with it. */
async function enterTask(
  db: PoolClient,
  person: Participant,
  id: string,
  action: Exclude<Action, "manage the project" | "change tags">,
): Promise<Task> {
  const { task, role } = await lockTask(db, person, await findProjectOf(db, person, id), id);
  if (!may({ id: person.id, role }, action, task)) throw new Refusal(refusals[action]);
  return task;
}

/**
 * A task to move to another status, with the whole project locked, because that can settle its milestones and decides when
 * a recurring one comes back. Whoever calls it checks the rights, as `moveByHand` does.
 */
async function enterMove(db: PoolClient, person: Participant, id: string) {
  const projectId = await findProjectOf(db, person, id);
  await lockProject(db, person, projectId, "update");
  // The page that this is asked from can be from yesterday.
  await addDueRepeatsIn(db, projectId);
  return lockTask(db, person, projectId, id, "update");
}

/**
 * One of the repeats of a recurring task, to change how often it comes, with the repeat that is open now. The dates that
 * passed until now are skipped, because what comes next no longer follows from them, with an entry that says so.
 */
async function enterRecurrence(db: PoolClient, person: Participant, id: string) {
  const { task, role } = await enterMove(db, person, id);
  if (!task.repeat) throw new Refusal("This task doesn't repeat.");
  if (!mayChangeRecurrence({ id: person.id, role }, task.repeat)) {
    throw new Refusal("Only the project's Lead and whoever made this task repeat can change or stop that.");
  }
  const { rows } = await db.query<Task>(
    `select ${taskColumns} from dandori.tasks where recurrence_id = $1 and status not in ('Completed', 'Cancelled')`,
    [task.repeat.series],
  );
  const open = rows[0];
  const entries = open ? [describeSkippedDates(open, await skipMissedDates(db, task.repeat))] : [];
  return { task, repeat: task.repeat, open, entries };
}

async function findProjectOf(db: PoolClient, person: Participant, taskId: string): Promise<string> {
  const projectId = await findProjectId(person, taskId, db);
  if (!projectId) throw new Refusal(noSuchTask);
  return projectId;
}

/** A link to change, with its whole project locked, because every task after it moves along. */
async function enterDependency(db: PoolClient, person: Participant, id: string): Promise<{ projectId: string; dependency: Dependency }> {
  const { rows } = await db.query<{ projectId: string }>(
    `select dependencies.project_id as "projectId" from dandori.dependencies
     join dandori.memberships on memberships.project_id = dependencies.project_id
     where dependencies.id = $1 and memberships.person_id = $2`,
    [id, person.id],
  );
  if (!rows[0]) throw new Refusal(noSuchDependency);
  const { projectId } = rows[0];
  await enterProject(db, person, projectId, "change the plan");
  const dependency = (await listDependencies(person, projectId, db)).find((dependency) => dependency.id === id);
  // Someone else removed it a moment ago.
  if (!dependency) throw new Refusal(noSuchDependency);
  return { projectId, dependency };
}

/** A goal to change, with its whole project locked, like what else is planned. */
async function enterGoal(db: PoolClient, person: Participant, id: string): Promise<{ projectId: string; goal: Goal }> {
  const read = async () => {
    const { rows } = await db.query<Goal & { projectId: string }>(
      `select ${goalColumns}, goals.project_id as "projectId" from dandori.goals
       join dandori.memberships on memberships.project_id = goals.project_id
       where goals.id = $1 and memberships.person_id = $2`,
      [id, person.id],
    );
    if (!rows[0]) throw new Refusal(noSuchGoal);
    const { projectId, ...goal } = rows[0];
    return { projectId, goal };
  };
  await enterProject(db, person, (await read()).projectId, "change the plan");
  return read();
}

/** A sprint to change, and all those of its project, with the whole project locked, because its tasks move along. */
async function enterSprint(db: PoolClient, person: Participant, id: string): Promise<{ projectId: string; sprint: Sprint; sprints: Sprint[] }> {
  const { rows } = await db.query<{ projectId: string }>(
    `select sprints.project_id as "projectId" from dandori.sprints
     join dandori.memberships on memberships.project_id = sprints.project_id
     where sprints.id = $1 and memberships.person_id = $2`,
    [id, person.id],
  );
  if (!rows[0]) throw new Refusal(unknownSprint);
  const { projectId } = rows[0];
  await enterProject(db, person, projectId, "change the plan");
  const sprints = await listSprints(person, projectId, db);
  const sprint = sprints.find((sprint) => sprint.id === id);
  // Someone else removed it a moment ago.
  if (!sprint) throw new Refusal(unknownSprint);
  return { projectId, sprint, sprints };
}

/** A baseline to change, and the project's picked one, with the whole project locked. */
async function enterBaseline(db: PoolClient, person: Participant, id: string): Promise<{ projectId: string; baseline: Baseline; picked: Baseline }> {
  const { rows } = await db.query<{ projectId: string }>(
    `select baselines.project_id as "projectId" from dandori.baselines
     join dandori.memberships on memberships.project_id = baselines.project_id
     where baselines.id = $1 and memberships.person_id = $2`,
    [id, person.id],
  );
  if (!rows[0]) throw new Refusal(noSuchBaseline);
  const { projectId } = rows[0];
  await enterProject(db, person, projectId, "change the plan");
  // Read after the lock, because someone else may have deleted it a moment ago.
  const baselines = await listBaselines(person, projectId, db);
  return { projectId, baseline: findBaseline(baselines, id), picked: baselines.find(({ isPicked }) => isPicked)! };
}

/** A subtask to change, and its task. The whole task is locked, because its progress and status depend on every subtask. */
async function enterSubtask(db: PoolClient, person: Participant, id: string): Promise<{ task: Task; subtask: Subtask }> {
  const { rows } = await db.query<{ projectId: string; taskId: string }>(
    `select subtasks.project_id as "projectId", subtasks.task_id as "taskId" from dandori.subtasks
     join dandori.memberships on memberships.project_id = subtasks.project_id
     where subtasks.id = $1 and memberships.person_id = $2`,
    [id, person.id],
  );
  if (!rows[0]) throw new Refusal(noSuchSubtask);
  const { task, role } = await lockTask(db, person, rows[0].projectId, rows[0].taskId);
  const subtask = findSubtask(task, id);
  if (!mayChangeSubtask({ id: person.id, role }, task, subtask)) {
    throw new Refusal("Only the Lead and whoever the subtask or its task is assigned to can change it.");
  }
  return { task, subtask };
}

async function lockTask(db: PoolClient, person: Participant, projectId: string, id: string, strength: "update" | "share" = "share") {
  const { role } = await lockProject(db, person, projectId, strength);
  await db.query("select from dandori.tasks where id = $1 for update", [id]);
  return { task: await readTask(db, id), role };
}

async function readTask(db: PoolClient, id: string): Promise<Task> {
  const { rows } = await db.query<Task>(`select ${taskColumns} from dandori.tasks where id = $1`, [id]);
  return rows[0]!;
}

/** The tasks that a member reviews or holds, or holds a subtask of, oldest first. */
async function listTasksOf(db: PoolClient, projectId: string, memberId: string): Promise<Task[]> {
  const { rows } = await db.query<Task>(
    `select ${taskColumns} from dandori.tasks
     where id in (
       select id from dandori.tasks where project_id = $1 and reviewer_id = $2
       union select task_id from dandori.task_assignees where project_id = $1 and person_id = $2
       union select task_id from dandori.subtasks join dandori.subtask_assignees on subtask_id = subtasks.id
       where subtasks.project_id = $1 and person_id = $2
     ) order by created_at, id`,
    [projectId, memberId],
  );
  return rows;
}

/** Writes a task's new status with the days that follow from it. */
async function moveTask(db: PoolClient, before: Task, status: TaskStatus): Promise<Task> {
  const actualStart = before.actualStart ?? (status === "On Going" ? today() : null);
  const actualFinish = status === "Completed" ? (before.actualFinish ?? today()) : null;
  const wasPaused = before.status === "Paused";
  if (!wasPaused || status !== "Paused") {
    // Nobody knows when a pause ended that is still open although the task isn't Paused, so it counts for no days.
    await db.query("update dandori.pauses set ended_on = coalesce($2, began_on) where task_id = $1 and ended_on is null", [
      before.id,
      wasPaused ? today() : null,
    ]);
  }
  if (!wasPaused && status === "Paused") {
    await db.query("insert into dandori.pauses (task_id, began_on) values ($1, $2)", [before.id, today()]);
  }
  const { rows } = await db.query<Task>(
    `update dandori.tasks set status = $2, actual_start = $3, actual_finish = $4 where id = $1 returning ${taskColumns}`,
    [before.id, status, actualStart, actualFinish],
  );
  return rows[0]!;
}

/**
 * Completes each milestone that has nothing open before it any more, and reopens one that has. It needs the whole project
 * locked, because two tasks that are completed at the same moment can be the last two before one milestone.
 */
async function settleMilestones(db: PoolClient, author: Participant, projectId: string): Promise<NewEntry[]> {
  const linksInto = Map.groupBy(await listDependencies(author, projectId, db), ({ successor }) => successor);
  const { rows } = await db.query<Task>(`select ${taskColumns} from dandori.tasks where project_id = $1 order by created_at, id`, [projectId]);
  const tasks = new Map(rows.map((task) => [task.id, task]));
  const isDone = (task: Task): boolean => {
    if (!isMilestone(task) || task.status === "Cancelled") return isClosed(task.status);
    const before = linksInto.get(task.id) ?? [];
    return before.length > 0 && before.every(({ predecessor }) => isDone(tasks.get(predecessor)!));
  };
  const entries: NewEntry[] = [];
  for (const milestone of rows.filter(isMilestone)) {
    if (milestone.status === "Cancelled" || isDone(milestone) === (milestone.status === "Completed")) continue;
    const settled = await moveTask(db, milestone, isDone(milestone) ? "Completed" : "Not Started");
    const action = settled.status === "Completed" ? "reached the milestone" : "reopened the milestone";
    entries.push(describeTaskChange(action, milestone, settled));
  }
  return entries;
}

/** Whether nothing is left to do on a task. The next repeat of a recurring one can come then. */
const isClosed = (status: TaskStatus) => status === "Completed" || status === "Cancelled";

const onFixedDates = "A recurring task starts and is due on fixed dates, so it has no earliest start, deadline or sprint.";
const endsTooEarly = "It would end before the first date it repeats on. Pick a later last day.";

/** Puts a recurrence in the shape that the model has, or refuses it. */
function checkRecurrence(recurrence: Recurrence): Recurrence {
  if (recurrence.unit !== "week") return { ...recurrence, weekdays: [] };
  if (recurrence.weekdays.length === 0) throw new Refusal("Pick at least one weekday to repeat on.");
  return { ...recurrence, weekdays: weekdays.filter((day) => recurrence.weekdays.includes(day)) };
}

/** What a recurrence is saved as, in the order that both queries write it in. */
const listRule = ({ every, unit, weekdays, start, end }: Recurrence) => [every, unit, weekdays, start, end];

/** For opening a repeat again. */
async function refuseSecondOpenRepeat(db: PoolClient, id: string, { series }: Repeat) {
  const { rowCount } = await db.query(
    "select from dandori.tasks where recurrence_id = $1 and repeats_on > (select repeats_on from dandori.tasks where id = $2)",
    [series, id],
  );
  if (rowCount) throw new Refusal("The next repeat of this task is already there, and only one is open at a time.");
}

/** Whether the work on a task is done, which it can't be while a subtask is open. */
const isWorkDone = (status: TaskStatus) => status === "In Review" || status === "Completed";

/** For whatever says that the work on a task is done. */
function refuseOpenSubtasks(task: Task) {
  const open = listOpenSubtasks(task).map(({ title }) => `"${title}"`);
  if (open.length > 0) throw new Refusal(`Complete or cancel what is still open first: ${listInWords(open)}.`);
}

/** For whatever only fits work. A milestone is a moment. */
function refuseMilestone(task: Task) {
  if (isMilestone(task)) {
    throw new Refusal("A milestone isn't work, so it has no assignees, reviewer, subtasks, sprint, duration, progress or earliest start.");
  }
}

/** For a link into a task. A milestone waits until the work before it finishes, whenever that starts. */
async function refuseStartOfMilestone(db: PoolClient, successor: string, type: Dependency["type"] | undefined) {
  if (type === "Start to Start" && isMilestone(await readTask(db, successor))) {
    throw new Refusal("A milestone waits for a task to finish, so a link into it is always Finish to Start.");
  }
}

/** The other way around, for a subtask that is about to be open. */
function refuseOpenSubtaskIn(status: TaskStatus) {
  if (isWorkDone(status)) {
    throw new Refusal(`A task that is ${status} can't have open subtasks. Move the task to another status first.`);
  }
}

/** Makes these members, and nobody else, the ones a task or subtask is assigned to. */
async function setAssignees(
  db: PoolClient,
  author: Participant,
  kind: "task" | "subtask",
  work: { id: string; projectId: string; assignees: string[]; reviewer?: string | null },
  assignees: string[],
) {
  const members = await listMembers(author, work.projectId, db);
  for (const assignee of assignees) {
    const member = members.find(({ id }) => id === assignee);
    if (!member) throw new Refusal("A task can only be assigned to members of its project.");
    if (member.role === "Sponsor") throw new Refusal(`${member.name} is the Sponsor, who can't work on tasks.`);
    if (assignee === work.reviewer) throw new Refusal(`${member.name} is this task's reviewer, and nobody reviews their own work.`);
  }
  await db.query(`delete from dandori.${kind}_assignees where ${kind}_id = $1 and person_id <> all ($2)`, [work.id, assignees]);
  for (const assignee of new Set(assignees).difference(new Set(work.assignees))) {
    await db.query(`insert into dandori.${kind}_assignees (${kind}_id, project_id, person_id) values ($1, $2, $3)`, [
      work.id,
      work.projectId,
      assignee,
    ]);
  }
}

async function setBucket(db: PoolClient, author: Participant, task: Pick<Task, "id" | "projectId">, bucket: string | null) {
  if (bucket) findBucket(await listBuckets(author, task.projectId, db), bucket);
  await db.query("update dandori.tasks set bucket_id = $2 where id = $1", [task.id, bucket]);
}

async function setSprint(db: PoolClient, author: Participant, task: Pick<Task, "id" | "projectId">, sprint: string | null) {
  if (sprint && !(await listSprints(author, task.projectId, db)).some(({ id }) => id === sprint)) throw new Refusal(noSuchSprint);
  await db.query("update dandori.tasks set sprint_id = $2 where id = $1", [task.id, sprint]);
}

/** Puts tags on a task. A person who names one that doesn't exist creates it. */
async function addTags(db: PoolClient, author: Participant, taskId: string, names: string[]) {
  // In one order for everyone, so that two commands with the same new tags never wait for each other.
  for (const name of names.toSorted((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1))) {
    const known = await db.query("select from dandori.tags where lower(name) = lower($1)", [name]);
    if (known.rowCount === 0) {
      if (author.kind !== "person") throw new Refusal(`There is no tag "${name}", and only a person can create one.`);
      // It gets the colour that the fewest tags have, so that colours only repeat when they have to. Someone else may be
      // creating the same tag right now.
      await db.query(
        `insert into dandori.tags (name, color)
         select $1, color from unnest($2::text[]) with ordinality as colors (color, place)
         order by (select count(*) from dandori.tags where tags.color = colors.color), place limit 1
         on conflict do nothing`,
        [name, tagColors],
      );
    }
  }
  for (const name of names) {
    await db.query(
      `insert into dandori.task_tags (task_id, tag_id) select $1, id from dandori.tags where lower(name) = lower($2)
       on conflict do nothing`,
      [taskId, name],
    );
  }
}

async function addAttachments(db: PoolClient, taskId: string, attachments: Omit<Attachment, "id">[]) {
  for (const { name, url } of attachments) {
    await db.query("insert into dandori.attachments (task_id, name, url) values ($1, $2, $3)", [taskId, name, url]);
  }
}

/** Their titles and states are read when someone opens the task. */
async function addGitHubLinks(db: PoolClient, taskId: string, addresses: string[]) {
  for (const address of addresses) {
    const { repo, number, isPullRequest } = readGitHubAddress(address)!;
    const { rowCount } = await db.query(
      "insert into dandori.github_links (task_id, repo, number, is_pull_request) values ($1, $2, $3, $4) on conflict do nothing",
      [taskId, repo, number, isPullRequest],
    );
    if (rowCount === 0) throw new Refusal(`This task already has the link to ${nameGitHubItem({ repo, number })}.`);
  }
}

function findBaseline(baselines: Baseline[], id: string): Baseline {
  const baseline = baselines.find((baseline) => baseline.id === id);
  if (!baseline) throw new Refusal(noSuchBaseline);
  return baseline;
}

function findBucket(buckets: Bucket[], id: string): Bucket {
  const bucket = buckets.find((bucket) => bucket.id === id);
  if (!bucket) throw new Refusal(noSuchBucket);
  return bucket;
}

/** For the days of a sprint, given the other sprints of its project. */
function refuseMisplaced({ start, end }: Pick<Sprint, "start" | "end">, others: Sprint[]) {
  if (end < start) throw new Refusal("A sprint can't end before it starts.");
  const other = others.find((other) => start <= other.end && other.start <= end);
  if (other) {
    throw new Refusal(`Sprints can't overlap, and "${other.name}" is from ${formatDay(other.start)} to ${formatDay(other.end)}.`);
  }
}

async function findMilestone(db: PoolClient, projectId: string, id: string): Promise<void> {
  const { rowCount } = await db.query("select from dandori.tasks where id = $1 and project_id = $2 and duration = 0", [id, projectId]);
  if (rowCount === 0) throw new Refusal(noSuchMilestone);
}

const findSubtask = (task: Task, id: string): Subtask => task.subtasks.find((subtask) => subtask.id === id)!;

function findMember(members: Member[], id: string): Member {
  const member = members.find((member) => member.id === id);
  if (!member) throw new Refusal(noSuchMember);
  return member;
}

function refuseSecondSponsor(members: Member[]) {
  const sponsor = members.find(({ role }) => role === "Sponsor");
  if (sponsor) throw new Refusal(`A project has at most one Sponsor, and this one has ${sponsor.name}.`);
}

const listInWords = (words: string[]) => new Intl.ListFormat("en").format(words);
const nameAll = (members: Member[]) => listInWords(members.map(({ name }) => name));
