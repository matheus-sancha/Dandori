import { afterAll, beforeAll, beforeEach, expect, onTestFinished, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { subtaskStatuses, tagColors, taskStatuses, type Outcome, type Participant, type Project, type Role, type Task } from "../src/model.ts";
import {
  addBucket,
  addDependency,
  addMember,
  addRepo,
  addSubtask,
  approve,
  changeRole,
  claimTask,
  correctActualDates,
  createGoal,
  createMilestone,
  createMilestoneTask,
  createProject,
  createSprint,
  createTask,
  deleteBaseline,
  makeRecurring,
  pickBaseline,
  postNote,
  removeBucket,
  removeDependency,
  removeGoal,
  removeMember,
  removeRepo,
  removeSprint,
  renameBaseline,
  sendBack,
  setReviewer,
  setTaskStatus,
  submitForReview,
  takeBaseline,
  undoChange,
  updateBucket,
  updateDependency,
  updateGoal,
  updateProject,
  updateSprint,
  updateSubtask,
  updateTag,
  updateTask,
} from "../src/server/commands.ts";
import { createAgent, getAgent } from "../src/server/agents.ts";
import { listActivity, summarizeActivity } from "../src/server/activity.ts";
import { today } from "../src/server/config.ts";
import { database } from "../src/server/database.ts";
import {
  getProject,
  listBaselines,
  listBuckets,
  listDependencies,
  listGoals,
  listMembers,
  listPeopleToAdd,
  listPlans,
  listProjects,
  listSprints,
  listTasks,
} from "../src/server/projects.ts";
import { listTags } from "../src/server/tags.ts";
import { scheduleTasks } from "../src/schedule.ts";
import { createDatabase } from "./support/database.ts";

const ada = { id: "0b0e7a52-6a0f-4f0e-9a55-3f1f5e3c9a01", kind: "person" as const, githubLogin: "ada-l", name: "Ada Lovelace" };
const grace = { id: "7c1d2f43-2b9e-4c58-8d17-9e2a4b6c8d02", kind: "person" as const, githubLogin: "grace-h", name: "Grace Hopper" };
const alan = { id: "9d3e5f64-7a1b-4c2d-8e3f-4a5b6c7d8e03", kind: "person" as const, githubLogin: "alan-t", name: "Alan Turing" };
const mary = { id: "5b6c7d8e-9f01-4a2b-8c3d-4e5f6a7b8c04", kind: "person" as const, githubLogin: "mary-s", name: "Mary Somerville" };
const nobodysId = "3f2a1b4c-5d6e-4f70-8a91-b2c3d4e5f607";
const noSuchProject = "There is no such project, or you aren't a member of it.";
const noSuchTask = "There is no such task, or you aren't a member of its project.";

let testDatabase: Awaited<ReturnType<typeof createDatabase>>;
let project: Project;
let task: Task;

beforeAll(async () => {
  testDatabase = await createDatabase();
  await migrate(testDatabase.url);
  process.env.DATABASE_URL = testDatabase.url;
  // Mary signed in once, and has been taken off the list since.
  process.env.ALLOWED_GITHUB_ACCOUNTS = "ada-l,grace-h,alan-t";
  for (const { id, githubLogin, name } of [ada, grace, alan, mary]) {
    await database().query("insert into dandori.people (id, github_login, name) values ($1, $2, $3)", [id, githubLogin, name]);
  }
});

afterAll(async () => {
  await database().end();
  await testDatabase.drop();
});

beforeEach(async () => {
  project = done(await createProject(ada, { name: "Spring fair", startDate: "2026-03-01" }));
  task = done(await createTask(ada, { projectId: project.id, title: "Book the hall" }));
});

function done<T>(outcome: Outcome<T>): T {
  if (!outcome.ok) throw new Error(`Refused: ${outcome.reason}`);
  return outcome.value;
}

const add = async (person: Pick<Participant, "id">, role: Role = "Member") =>
  done(await addMember(ada, { projectId: project.id, memberId: person.id, role }));
/** An agent of Ada's in the project. */
async function addAgent() {
  const { token } = done(await createAgent(ada, { name: "Engineer", icon: "Engineer" }));
  const agent = (await getAgent(token))!;
  await add(agent);
  return agent;
}
const readRoles = async () => (await listMembers(ada, project.id)).map(({ name, role }) => [name, role]);
const readTask = async () => (await listTasks(ada, project.id)).find(({ id }) => id === task.id);

async function listEntries() {
  const { rows } = await database().query(
    `select task_id as "taskId", author_id as "authorId", now() - at < '1 minute' as "isRecent", action, changes
     from dandori.activity_entries where project_id = $1 order by id`,
    [project.id],
  );
  return rows;
}

/** What was written about the members and their tasks. */
async function listMemberEntries() {
  const { rows } = await database().query(
    `select action, member_id as "memberId", task_id as "taskId", changes from dandori.activity_entries
     where project_id = $1 and (member_id is not null or changes ? 'assignees') order by id`,
    [project.id],
  );
  return rows;
}

test("whoever creates a project leads it, and can change its name and start date", async () => {
  expect(project).toEqual({ id: expect.any(String), name: "Spring fair", startDate: "2026-03-01", quietDays: 3, repos: [] });
  const { rows } = await database().query("select person_id, role from dandori.memberships where project_id = $1", [project.id]);
  expect(rows).toEqual([{ person_id: ada.id, role: "Lead" }]);

  done(await updateProject(ada, { projectId: project.id, name: "Summer fair" }));
  done(await updateProject(ada, { projectId: project.id, startDate: "2026-06-01" }));
  expect(await getProject(ada, project.id)).toEqual({ ...project, name: "Summer fair", startDate: "2026-06-01" });
});

test("a task needs only a title", async () => {
  expect(await readTask()).toEqual({
    id: task.id,
    projectId: project.id,
    title: "Book the hall",
    notes: "",
    duration: 1,
    earliestStart: null,
    deadline: null,
    status: "Not Started",
    progress: 0,
    priority: "Medium",
    assignees: [],
    bucket: null,
    sprint: null,
    tags: [],
    attachments: [],
    githubLinks: [],
    subtasks: [],
    reviewer: null,
    actualStart: null,
    actualFinish: null,
    pauses: [],
    repeat: null,
  });
});

test("a task keeps the title, notes, duration and progress it is given", async () => {
  const fields = { title: "Book the town hall", notes: "Ask for the big room.", duration: 3, progress: 40, priority: "Urgent" as const };
  expect(done(await updateTask(ada, { taskId: task.id, ...fields }))).toEqual({ ...task, ...fields });
  done(await updateTask(ada, { taskId: task.id, notes: "" }));
  expect(await readTask()).toEqual({ ...task, ...fields, notes: "" });
});

test.each([
  [{ duration: 0 }, "The duration has to be a whole number of days, 1 or more."],
  [{ duration: -2 }, "The duration has to be a whole number of days, 1 or more."],
  [{ duration: 1.5 }, "The duration has to be a whole number of days, 1 or more."],
  [{ duration: NaN }, "The duration has to be a whole number of days, 1 or more."],
  [{ duration: 10_001 }, "The duration can't be more than 10,000 days."],
  [{ progress: 101 }, "The progress has to be a whole number from 0 to 100."],
  [{ title: "  " }, "Give the task a title."],
  [{ priority: "High" as "Urgent" }, "A task's priority can be Urgent, Important, Medium, Low."],
])("%o is refused with the reason", async (fields, reason) => {
  expect(await updateTask(ada, { taskId: task.id, ...fields })).toEqual({ ok: false, reason });
  expect(await readTask()).toEqual(task);
});

test("a project needs a name and a real day to start", async () => {
  expect(await createProject(ada, { name: " ", startDate: "2026-03-01" })).toEqual({ ok: false, reason: "Give the project a name." });
  expect(await createProject(ada, { name: "Fair", startDate: "2026-02-30" })).toEqual({
    ok: false,
    reason: "Give the start date as a day, such as 2026-01-31.",
  });
});

test("a task can move to every status", async () => {
  for (const status of [...taskStatuses].reverse()) {
    done(await setTaskStatus(ada, { taskId: task.id, status }));
    expect(await readTask()).toMatchObject({ status });
  }
});

test("the first day On Going and the day it is Completed are recorded", async () => {
  // These two zones are 26 hours apart, so it is never the same day in both.
  const inZone = (timeZone: string) => {
    process.env.TIME_ZONE = timeZone;
    return new Intl.DateTimeFormat("fr-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  };
  onTestFinished(() => void delete process.env.TIME_ZONE);
  const move = async (status: Task["status"]) => {
    const { actualStart, actualFinish } = done(await setTaskStatus(ada, { taskId: task.id, status }));
    return [actualStart, actualFinish];
  };

  const firstDay = inZone("Etc/GMT+12");
  expect(await move("Paused")).toEqual([null, null]);
  expect(await move("On Going")).toEqual([firstDay, null]);

  const laterDay = inZone("Pacific/Kiritimati");
  expect(laterDay).not.toBe(firstDay);
  await move("Paused");
  expect(await move("On Going")).toEqual([firstDay, null]);
  expect(await move("Completed")).toEqual([firstDay, laterDay]);

  inZone("Etc/GMT+12");
  expect(await move("Completed")).toEqual([firstDay, laterDay]);
  expect(await move("On Going")).toEqual([firstDay, null]);
});

test("a Completed task counts as 100%, and gets its own progress back when it is reopened", async () => {
  done(await updateTask(ada, { taskId: task.id, progress: 40 }));
  expect(done(await setTaskStatus(ada, { taskId: task.id, status: "Completed" })).progress).toBe(100);
  expect((await updateTask(ada, { taskId: task.id, progress: 60 })).ok).toBe(false);
  done(await updateTask(ada, { taskId: task.id, title: "Book a hall" }));
  expect(done(await setTaskStatus(ada, { taskId: task.id, status: "On Going" })).progress).toBe(40);
});

test("every change writes one entry, with who made it, when and what changed", async () => {
  done(await updateProject(ada, { projectId: project.id, name: "Summer fair" }));
  done(await updateTask(ada, { taskId: task.id, title: "Book a hall", duration: 2 }));
  done(await setTaskStatus(ada, { taskId: task.id, status: "Paused" }));

  const byAda = { authorId: ada.id, isRecent: true };
  expect(await listEntries()).toEqual([
    {
      ...byAda,
      taskId: null,
      action: "created the project",
      changes: { name: { from: null, to: "Spring fair" }, startDate: { from: null, to: "2026-03-01" } },
    },
    { ...byAda, taskId: task.id, action: "added the task", changes: { title: { from: null, to: "Book the hall" } } },
    { ...byAda, taskId: null, action: "changed the project", changes: { name: { from: "Spring fair", to: "Summer fair" } } },
    {
      ...byAda,
      taskId: task.id,
      action: "changed the task",
      changes: { title: { from: "Book the hall", to: "Book a hall" }, duration: { from: 1, to: 2 } },
    },
    { ...byAda, taskId: task.id, action: "moved the task", changes: { status: { from: "Not Started", to: "Paused" }, pauses: { from: [], to: [{ from: expect.any(String), to: null }] } } },
  ]);
});

test("a refused change and one that changes nothing write no entry", async () => {
  const before = await listEntries();
  await updateTask(ada, { taskId: task.id, duration: 0 });
  await setTaskStatus(grace, { taskId: task.id, status: "Paused" });
  await updateTask(ada, { taskId: task.id, title: task.title });
  await setTaskStatus(ada, { taskId: task.id, status: task.status });
  await updateProject(ada, { projectId: project.id, name: project.name });
  expect(await listEntries()).toEqual(before);
});

test("a change whose entry can't be written is undone", async () => {
  await database().query("alter table dandori.activity_entries rename to entries_away");
  onTestFinished(async () => void (await database().query("alter table dandori.entries_away rename to activity_entries")));
  await expect(updateTask(ada, { taskId: task.id, title: "Lost" })).rejects.toThrow("activity_entries");
  expect(await readTask()).toEqual(task);
});

test("someone who isn't a member can't read or change a project", async () => {
  expect(await listProjects(grace)).toEqual([]);
  expect(await getProject(grace, project.id)).toBeNull();
  expect(await listTasks(grace, project.id)).toEqual([]);
  expect(await listMembers(grace, project.id)).toEqual([]);
  expect(await listPeopleToAdd(grace, project.id)).toEqual([]);
  const [food] = done(await addBucket(ada, { projectId: project.id, name: "Food" }));
  expect(await listBuckets(grace, project.id)).toEqual([]);

  const refusals = [
    [await addBucket(grace, { projectId: project.id, name: "Mine" }), noSuchProject],
    [await updateBucket(grace, { projectId: project.id, bucketId: food!.id, name: "Mine" }), noSuchProject],
    [await removeBucket(grace, { projectId: project.id, bucketId: food!.id }), noSuchProject],
    [await updateProject(grace, { projectId: project.id, name: "Mine" }), noSuchProject],
    [await createTask(grace, { projectId: project.id, title: "Mine" }), noSuchProject],
    [await updateTask(grace, { taskId: task.id, title: "Mine" }), noSuchTask],
    [await setTaskStatus(grace, { taskId: task.id, status: "Cancelled" }), noSuchTask],
    [await claimTask(grace, { taskId: task.id }), noSuchTask],
    [await addMember(grace, { projectId: project.id, memberId: grace.id, role: "Member" }), noSuchProject],
    [await changeRole(grace, { projectId: project.id, memberId: ada.id, role: "Member" }), noSuchProject],
    [await removeMember(grace, { projectId: project.id, memberId: ada.id }), noSuchProject],
  ] as const;
  for (const [outcome, reason] of refusals) expect(outcome).toEqual({ ok: false, reason });
  expect(await getProject(ada, project.id)).toEqual(project);
  expect(await listTasks(ada, project.id)).toEqual([task]);
});

test("a project or task that doesn't exist answers the same as one that isn't yours", async () => {
  for (const id of [nobodysId, "not-an-id"]) {
    expect(await getProject(ada, id)).toBeNull();
    expect(await updateProject(ada, { projectId: id, name: "New" })).toEqual({ ok: false, reason: noSuchProject });
    expect(await setTaskStatus(ada, { taskId: id, status: "Paused" })).toEqual({ ok: false, reason: noSuchTask });
  }
});

test("two changes to one task at the same moment both hold", async () => {
  // With one open connection, the second change would only start when the first is done.
  await Promise.all([1, 2].map(() => database().query("select pg_sleep(0.1)")));
  const [notes, duration] = await Promise.all([
    updateTask(ada, { taskId: task.id, notes: "Ask for the big room." }),
    updateTask(ada, { taskId: task.id, duration: 5 }),
  ]);
  done(notes);
  done(duration);
  expect(await readTask()).toMatchObject({ notes: "Ask for the big room.", duration: 5 });
  // Each entry holds only what its own change did.
  const changed = (await listEntries()).slice(2).map(({ changes }) => Object.keys(changes));
  expect(changed).toHaveLength(2);
  expect(changed).toEqual(expect.arrayContaining([["notes"], ["duration"]]));
});

/* Members and rights */

const onlyTheLead = "Only the project's Lead can change its settings, members and buckets.";
const notYourTask = "Only the Lead and whoever a task is assigned to can change it.";

test.each([
  ["Lead", { manage: null, add: null, changeTags: null, take: null, changeOthers: null, changeOwn: null }],
  ["Member", { manage: onlyTheLead, add: null, changeTags: null, take: null, changeOthers: notYourTask, changeOwn: null }],
  [
    "Sponsor",
    {
      manage: onlyTheLead,
      add: "The Sponsor can see a project but not add tasks to it.",
      changeTags: "The Sponsor can see a project but not change tags.",
      take: "The Sponsor can see a project but not take its tasks.",
      changeOthers: notYourTask,
      changeOwn: notYourTask,
    },
  ],
] as const)("a %s can do what the role allows, and nothing else", async (role, expected) => {
  await add(grace);
  await add(alan);
  if (role !== "Member") done(await changeRole(ada, { projectId: project.id, memberId: grace.id, role }));
  // Whoever leads the project now gives out the tasks. The Sponsor can't hold one.
  const lead = role === "Lead" ? grace : ada;
  const giveTask = async (assignees: string[]) => done(await createTask(lead, { projectId: project.id, title: "Print", assignees })).id;
  const [alansTask, gracesTask, freeTask] = [await giveTask([alan.id]), await giveTask(role === "Sponsor" ? [] : [grace.id]), await giveTask([])];
  const reason = (outcome: Outcome<unknown>) => (outcome.ok ? null : outcome.reason);

  expect(await getProject(grace, project.id)).toEqual(project);
  expect(await listTasks(grace, project.id)).toHaveLength(4);
  expect(await listMembers(grace, project.id)).toHaveLength(3);
  expect(await listPeopleToAdd(grace, project.id)).toEqual([]);

  const inProject = { projectId: project.id };
  const [food] = done(await addBucket(lead, { ...inProject, name: "Food" }));
  expect(reason(await addBucket(grace, { ...inProject, name: "Stage" }))).toBe(expected.manage);
  expect(reason(await updateBucket(grace, { ...inProject, bucketId: food!.id, name: "Drinks" }))).toBe(expected.manage);
  expect(reason(await updateBucket(grace, { ...inProject, bucketId: food!.id, position: 1 }))).toBe(expected.manage);
  expect(reason(await claimTask(grace, { taskId: freeTask }))).toBe(expected.take);
  expect(reason(await createTask(grace, { ...inProject, title: "Buy tape" }))).toBe(expected.add);
  expect(reason(await addSubtask(grace, { taskId: alansTask, title: "Buy ink" }))).toBe(expected.add);
  const [paper] = done(await updateTask(lead, { taskId: alansTask, tag: ["paper"] })).tags;
  expect(reason(await updateTag(grace, { ...inProject, tagId: paper!.id, color: "teal" }))).toBe(expected.changeTags);
  for (const [taskId, answer] of [[alansTask, expected.changeOthers], [gracesTask, expected.changeOwn]] as const) {
    expect(reason(await updateTask(grace, { taskId, title: "Print more" }))).toBe(answer);
    expect(reason(await updateTask(grace, { taskId, assign: [alan.id] }))).toBe(answer);
    expect(reason(await updateTask(grace, { taskId, bucket: food!.id, tag: ["paper"] }))).toBe(answer);
    expect(reason(await setTaskStatus(grace, { taskId, status: "On Going" }))).toBe(answer);
  }
  expect(reason(await removeBucket(grace, { ...inProject, bucketId: food!.id }))).toBe(expected.manage);
  expect(reason(await updateProject(grace, { ...inProject, name: "Summer fair" }))).toBe(expected.manage);
  expect(reason(await removeMember(grace, { ...inProject, memberId: alan.id }))).toBe(expected.manage);
  expect(reason(await addMember(grace, { ...inProject, memberId: alan.id, role: "Member" }))).toBe(expected.manage);
  expect(reason(await changeRole(grace, { ...inProject, memberId: alan.id, role: "Member" }))).toBe(expected.manage);
});

test("the Lead adds people who have signed in and may use Dandori", async () => {
  const found = await listPeopleToAdd(ada, project.id);
  expect(found.map(({ name }) => name)).toEqual(["Alan Turing", "Grace Hopper"]);

  expect(await add(grace)).toEqual({ ...grace, role: "Member" });
  expect((await listPeopleToAdd(ada, project.id)).map(({ name }) => name)).toEqual(["Alan Turing"]);
  expect(await listProjects(grace)).toContainEqual(project);

  const refused = async (memberId: string, role: Role = "Member") => {
    const outcome = await addMember(ada, { projectId: project.id, memberId, role });
    return outcome.ok ? null : outcome.reason;
  };
  const notHere = "Only someone who may use Dandori and has signed in once can be added, or an agent of theirs that isn't revoked.";
  expect(await refused(nobodysId)).toBe(notHere);
  expect(await refused(mary.id)).toBe(notHere);
  expect(await refused(grace.id)).toBe("Grace Hopper is already in this project.");
  expect(await refused(alan.id, "Lead")).toMatch("A project has one Lead.");
  expect(await readRoles()).toEqual([["Ada Lovelace", "Lead"], ["Grace Hopper", "Member"]]);
});

test("a project always has one Lead, and handing it over keeps the old one as a Member", async () => {
  await add(grace);
  const onAda = { projectId: project.id, memberId: ada.id };
  const alwaysOne = { ok: false, reason: "A project always has a Lead. Make someone else the Lead first." };
  expect(await changeRole(ada, { ...onAda, role: "Member" })).toEqual(alwaysOne);
  expect(await changeRole(ada, { ...onAda, role: "Sponsor" })).toEqual(alwaysOne);
  expect(await removeMember(ada, onAda)).toEqual(alwaysOne);

  done(await changeRole(ada, { projectId: project.id, memberId: grace.id, role: "Lead" }));
  expect(await readRoles()).toEqual([["Grace Hopper", "Lead"], ["Ada Lovelace", "Member"]]);
  expect(await updateProject(ada, { projectId: project.id, name: "Mine" })).toEqual({ ok: false, reason: onlyTheLead });
});

test("a project has at most one Sponsor", async () => {
  await add(grace, "Sponsor");
  const full = { ok: false, reason: "A project has at most one Sponsor, and this one has Grace Hopper." };
  expect(await addMember(ada, { projectId: project.id, memberId: alan.id, role: "Sponsor" })).toEqual(full);
  await add(alan);
  expect(await changeRole(ada, { projectId: project.id, memberId: alan.id, role: "Sponsor" })).toEqual(full);

  done(await changeRole(ada, { projectId: project.id, memberId: grace.id, role: "Member" }));
  done(await changeRole(ada, { projectId: project.id, memberId: alan.id, role: "Sponsor" }));
  expect(await readRoles()).toEqual([["Ada Lovelace", "Lead"], ["Alan Turing", "Sponsor"], ["Grace Hopper", "Member"]]);
});

test("the Sponsor holds no tasks", async () => {
  await add(grace);
  await add(alan, "Sponsor");
  const isSponsor = { ok: false, reason: "Alan Turing is the Sponsor, who can't work on tasks." };
  expect(await updateTask(ada, { taskId: task.id, assign: [alan.id] })).toEqual(isSponsor);
  done(await changeRole(ada, { projectId: project.id, memberId: alan.id, role: "Member" }));

  done(await claimTask(grace, { taskId: task.id }));
  const toSponsor = { projectId: project.id, memberId: grace.id, role: "Sponsor" } as const;
  expect(await changeRole(ada, toSponsor)).toEqual({ ok: false, reason: "The Sponsor holds no tasks or subtasks, and reviews none. Take Grace Hopper off theirs first." });
  done(await updateTask(ada, { taskId: task.id, unassign: [grace.id] }));
  done(await changeRole(ada, toSponsor));
});

test("someone who may no longer use Dandori can't be made the Lead", async () => {
  await add(grace);
  process.env.ALLOWED_GITHUB_ACCOUNTS = "ada-l,alan-t";
  onTestFinished(() => void (process.env.ALLOWED_GITHUB_ACCOUNTS = "ada-l,grace-h,alan-t"));
  expect(await changeRole(ada, { projectId: project.id, memberId: grace.id, role: "Lead" })).toEqual({
    ok: false,
    reason: "Grace Hopper may no longer use Dandori, so they can't be the Lead.",
  });
});

test("of two hand-overs at the same moment, the second is refused because the Lead has changed", async () => {
  await add(grace);
  await add(alan);
  await Promise.all([1, 2].map(() => database().query("select pg_sleep(0.1)")));
  const handOver = (memberId: string) => changeRole(ada, { projectId: project.id, memberId, role: "Lead" });
  const outcomes = await Promise.all([handOver(grace.id), handOver(alan.id)]);
  expect(outcomes.filter(({ ok }) => !ok)).toEqual([{ ok: false, reason: onlyTheLead }]);
  expect((await readRoles()).filter(([, role]) => role === "Lead")).toHaveLength(1);
});

test("two people who assign a task at the same moment don't undo each other", async () => {
  await add(grace);
  await add(alan);
  await Promise.all([1, 2].map(() => database().query("select pg_sleep(0.1)")));
  const assign = (memberId: string) => updateTask(ada, { taskId: task.id, assign: [memberId] });
  for (const outcome of await Promise.all([assign(grace.id), assign(alan.id)])) done(outcome);
  expect(new Set((await readTask())!.assignees)).toEqual(new Set([grace.id, alan.id]));
});

test("an agent can't be the Lead", async () => {
  const agent = await addAgent();
  expect(await changeRole(ada, { projectId: project.id, memberId: agent.id, role: "Lead" })).toEqual({
    ok: false,
    reason: "An agent can't be the Lead. The Lead is always a person.",
  });
  expect(await readRoles()).toEqual([["Ada Lovelace", "Lead"], ["Engineer", "Member"]]);
});

test("a task is assigned to members of its project only", async () => {
  await add(grace);
  const outsider = { ok: false, reason: "A task can only be assigned to members of its project." };
  expect(await updateTask(ada, { taskId: task.id, assign: [grace.id, alan.id] })).toEqual(outsider);
  expect(await createTask(ada, { projectId: project.id, title: "Print", assignees: [alan.id] })).toEqual(outsider);
  expect(await listTasks(ada, project.id)).toEqual([task]);

  done(await updateTask(ada, { taskId: task.id, assign: [grace.id] }));
  done(await updateTask(ada, { taskId: task.id, assign: [ada.id, grace.id, ada.id] }));
  // In the order they were assigned.
  expect(await readTask()).toMatchObject({ assignees: [grace.id, ada.id] });
  done(await updateTask(ada, { taskId: task.id, unassign: [grace.id, alan.id] }));
  expect(await readTask()).toMatchObject({ assignees: [ada.id] });
});

test("whoever adds a task can fill it in at once, also for someone else", async () => {
  await add(grace);
  const fields = { title: "Print the posters", notes: "In colour.", duration: 3, assignees: [ada.id] };
  const added = done(await createTask(grace, { projectId: project.id, ...fields }));
  expect(added).toMatchObject(fields);
  expect(await updateTask(grace, { taskId: added.id, duration: 4 })).toEqual({ ok: false, reason: notYourTask });
});

test("a task that nobody holds can be taken, and one that is taken says by whom", async () => {
  await add(grace);
  await add(alan);
  expect(done(await claimTask(grace, { taskId: task.id })).assignees).toEqual([grace.id]);
  expect(await claimTask(grace, { taskId: task.id })).toEqual({ ok: false, reason: "This task is already yours." });
  expect(await claimTask(alan, { taskId: task.id })).toEqual({ ok: false, reason: "This task is already taken by Grace Hopper." });

  done(await updateTask(grace, { taskId: task.id, assign: [ada.id] }));
  expect(await claimTask(alan, { taskId: task.id })).toEqual({
    ok: false,
    reason: "This task is already taken by Ada Lovelace and Grace Hopper.",
  });
});

test("of two members who take a task at the same moment, one gets it", async () => {
  await add(grace);
  await add(alan);
  await Promise.all([1, 2].map(() => database().query("select pg_sleep(0.1)")));
  for (let round = 0; round < 10; round++) {
    const { id: taskId } = done(await createTask(ada, { projectId: project.id, title: "Print" }));
    const outcomes = await Promise.all([claimTask(grace, { taskId }), claimTask(alan, { taskId })]);
    const [winner] = outcomes.flatMap((outcome) => (outcome.ok ? outcome.value.assignees : []));
    const name = winner === grace.id ? grace.name : alan.name;
    expect(outcomes.filter(({ ok }) => !ok)).toEqual([{ ok: false, reason: `This task is already taken by ${name}.` }]);
    expect((await listTasks(ada, project.id)).find(({ id }) => id === taskId)!.assignees).toEqual([winner]);
  }
});

test("someone taken out of a project no longer sees it, and their tasks are free again", async () => {
  await add(grace);
  done(await updateTask(ada, { taskId: task.id, assign: [ada.id, grace.id] }));
  done(await removeMember(ada, { projectId: project.id, memberId: grace.id }));

  expect(await readTask()).toMatchObject({ assignees: [ada.id] });
  expect(await getProject(grace, project.id)).toBeNull();
  expect(await readRoles()).toEqual([["Ada Lovelace", "Lead"]]);
  expect(await removeMember(ada, { projectId: project.id, memberId: grace.id })).toEqual({
    ok: false,
    reason: "There is no such member in this project.",
  });
});

test("changes to members and assignees write entries that say who they are about", async () => {
  await add(grace);
  done(await claimTask(grace, { taskId: task.id }));
  done(await changeRole(ada, { projectId: project.id, memberId: grace.id, role: "Lead" }));
  done(await changeRole(grace, { projectId: project.id, memberId: grace.id, role: "Lead" }));
  done(await changeRole(grace, { projectId: project.id, memberId: ada.id, role: "Lead" }));
  done(await removeMember(ada, { projectId: project.id, memberId: grace.id }));

  const about = (memberId: string, action: string, from: Role | null, to: Role | null) => ({
    action,
    memberId,
    taskId: null,
    changes: { role: { from, to } },
  });
  const assignees = (action: string, from: string[], to: string[]) => ({
    action,
    memberId: null,
    taskId: task.id,
    changes: { assignees: { from, to } },
  });
  expect(await listMemberEntries()).toEqual([
    about(grace.id, "added a member", null, "Member"),
    assignees("took the task", [], [grace.id]),
    about(ada.id, "changed a role", "Lead", "Member"),
    about(grace.id, "changed a role", "Member", "Lead"),
    about(grace.id, "changed a role", "Lead", "Member"),
    about(ada.id, "changed a role", "Member", "Lead"),
    about(grace.id, "removed a member", "Member", null),
    assignees("changed the task", [grace.id], []),
  ]);
});

/* Buckets, tags and attachments */

const addBuckets = async (...names: string[]) => {
  for (const name of names) done(await addBucket(ada, { projectId: project.id, name }));
  return listBuckets(ada, project.id);
};
const readBuckets = async () => (await listBuckets(ada, project.id)).map(({ name }) => name);
const tagNames = ({ tags }: Task) => tags.map(({ name }) => name);

test("the Lead adds buckets, renames them and changes their order", async () => {
  const [food, , music] = await addBuckets("Food", "Stage", "Music");
  expect(await readBuckets()).toEqual(["Food", "Stage", "Music"]);
  const change = (bucketId: string, fields: { name?: string; position?: number }) =>
    updateBucket(ada, { projectId: project.id, bucketId, ...fields });

  expect(done(await change(music!.id, { position: 1 })).map(({ name }) => name)).toEqual(["Music", "Food", "Stage"]);
  done(await change(food!.id, { position: 3, name: " Food and drinks " }));
  expect(await readBuckets()).toEqual(["Music", "Stage", "Food and drinks"]);
  done(await change(music!.id, { position: 9 }));
  const refused = { ok: false, reason: "A bucket's place is a whole number, where 1 is the first." };
  expect(await change(music!.id, { position: 0 })).toEqual(refused);
  expect(await readBuckets()).toEqual(["Stage", "Food and drinks", "Music"]);

  expect(await change(food!.id, { name: " " })).toEqual({ ok: false, reason: "Give the bucket a name." });
  expect((await listEntries()).slice(-3).map(({ action, changes }) => [action, changes])).toEqual([
    ["changed the buckets", { buckets: { from: ["Food", "Stage", "Music"], to: ["Music", "Food", "Stage"] } }],
    ["changed the buckets", { buckets: { from: ["Music", "Food", "Stage"], to: ["Music", "Stage", "Food and drinks"] } }],
    ["changed the buckets", { buckets: { from: ["Music", "Stage", "Food and drinks"], to: ["Stage", "Food and drinks", "Music"] } }],
  ]);
});

test("a task sits in at most one bucket of its own project", async () => {
  const [food, stage] = await addBuckets("Food", "Stage");
  expect(done(await updateTask(ada, { taskId: task.id, bucket: food!.id })).bucket).toEqual(food);
  expect(done(await updateTask(ada, { taskId: task.id, bucket: stage!.id })).bucket).toEqual(stage);
  done(await updateTask(ada, { taskId: task.id, title: "Book a hall" }));
  expect(await readTask()).toMatchObject({ bucket: stage });
  expect(done(await updateTask(ada, { taskId: task.id, bucket: null })).bucket).toBeNull();

  const other = done(await createProject(ada, { name: "Summer fair", startDate: "2026-06-01" }));
  const [elsewhere] = done(await addBucket(ada, { projectId: other.id, name: "Food" }));
  const unknown = { ok: false, reason: "There is no such bucket in this project." };
  expect(await updateTask(ada, { taskId: task.id, bucket: elsewhere!.id })).toEqual(unknown);
  expect(await createTask(ada, { projectId: project.id, title: "Print", bucket: elsewhere!.id })).toEqual(unknown);
  expect(await removeBucket(ada, { projectId: project.id, bucketId: elsewhere!.id })).toEqual(unknown);
  expect(await updateBucket(ada, { projectId: project.id, bucketId: elsewhere!.id, name: "Mine" })).toEqual(unknown);
  expect(await listTasks(ada, project.id)).toHaveLength(1);
});

test("removing a bucket leaves its tasks with none, and says so on each", async () => {
  const [food, stage] = await addBuckets("Food", "Stage");
  done(await updateTask(ada, { taskId: task.id, bucket: food!.id }));
  const staged = done(await createTask(ada, { projectId: project.id, title: "Rent a stage", bucket: stage!.id }));

  expect(done(await removeBucket(ada, { projectId: project.id, bucketId: food!.id }))).toEqual([stage]);
  expect(await listTasks(ada, project.id)).toEqual([{ ...task, title: "Book the hall", bucket: null }, staged]);
  expect((await listEntries()).slice(-2)).toMatchObject([
    { taskId: null, action: "changed the buckets", changes: { buckets: { from: ["Food", "Stage"], to: ["Stage"] } } },
    { taskId: task.id, action: "changed the task", changes: { bucket: { from: food, to: null } } },
  ]);
});

/** Creates a tag that no other test has, by putting it on the task of this test. */
async function createTag(name: string) {
  const { tags } = done(await updateTask(ada, { taskId: task.id, tag: [name] }));
  return tags.at(-1)!;
}

test("a tag's new name and colour are on every task that has it, and each project's activity says so", async () => {
  await add(grace);
  const tag = await createTag("Lights");
  const other = done(await createProject(alan, { name: "Autumn fair", startDate: "2026-09-01" }));
  // Two tasks there have it, and that is still one change.
  for (const title of ["Hang the lights", "Test the lights"]) done(await createTask(alan, { projectId: other.id, title, tags: ["Lights"] }));

  const change = { projectId: project.id, tagId: tag.id };
  expect(done(await updateTag(grace, { ...change, name: "Lighting", color: "dark-gray" }))).toEqual({ ...tag, name: "Lighting", color: "dark-gray" });
  // Another capital isn't another tag, and the colour stays.
  const lighting = { ...tag, name: "LIGHTING", color: "dark-gray" };
  expect(done(await updateTag(ada, { ...change, name: "LIGHTING" }))).toEqual(lighting);
  expect((await readTask())!.tags).toEqual([lighting]);
  expect((await listTasks(alan, other.id))[0]!.tags).toEqual([lighting]);

  const entry = { taskId: null, authorId: grace.id, action: "changed the tag" };
  const renamed = { ...entry, changes: { tag: { from: tag, to: { ...tag, name: "Lighting", color: "dark-gray" } } } };
  expect((await listEntries()).filter(({ action }) => action === entry.action)).toMatchObject([renamed, { authorId: ada.id }]);
  const { rows } = await database().query(
    `select author_id as "authorId", changes from dandori.activity_entries where project_id = $1 and action = 'changed the tag' order by id`,
    [other.id],
  );
  expect(rows).toMatchObject([{ authorId: grace.id, changes: renamed.changes }, { authorId: ada.id }]);
});

test("a tag can't take the name of another, or change for someone who isn't in the project", async () => {
  await createTag("Sound");
  const tag = await createTag("Speakers");
  const change = { projectId: project.id, tagId: tag.id };
  expect(await updateTag(ada, { ...change, name: "SOUND" })).toEqual({ ok: false, reason: 'There is already a tag "Sound".' });
  expect(await updateTag(ada, { ...change, name: " " })).toEqual({ ok: false, reason: "Give the tag a name." });
  expect(await updateTag(ada, { ...change, color: "gold" as "red" })).toEqual({ ok: false, reason: "There is no such colour for a tag." });
  expect(await updateTag(ada, { ...change, tagId: task.id, name: "Music" })).toEqual({ ok: false, reason: "There is no such tag." });
  expect((await updateTag(alan, { ...change, name: "Music" })).ok).toBe(false);
  expect((await listTags()).find(({ id }) => id === tag.id)).toEqual(tag);
});

test("of two tags that get the same name at the same moment, only one does", async () => {
  await add(grace);
  for (let round = 0; round < 5; round++) {
    const tags = [await createTag(`Left ${round}`), await createTag(`Right ${round}`)];
    const outcomes = await Promise.all(
      tags.map(({ id }, index) => updateTag([ada, grace][index]!, { projectId: project.id, tagId: id, name: `Middle ${round}` })),
    );
    expect(outcomes.map(({ ok }) => ok).toSorted()).toEqual([false, true]);
    expect(outcomes.find(({ ok }) => !ok)).toEqual({ ok: false, reason: `There is already a tag "Middle ${round}".` });
  }
});

test("a tag is reused whatever its capitals, also in another project", async () => {
  expect(tagNames(done(await updateTask(ada, { taskId: task.id, tag: ["Décor", " décor ", "Print"] })))).toEqual(["Décor", "Print"]);
  const other = done(await createProject(grace, { name: "Summer fair", startDate: "2026-06-01" }));
  const poster = done(await createTask(grace, { projectId: other.id, title: "Draw a poster", tags: ["DÉCOR"] }));
  expect(poster.tags).toEqual([(await readTask())!.tags[0]]);
  expect((await listTags()).filter(({ name }) => /décor/i.test(name))).toHaveLength(1);

  expect(tagNames(done(await updateTask(ada, { taskId: task.id, untag: ["DÉCOR", "never used"] })))).toEqual(["Print"]);
  expect(await updateTask(ada, { taskId: task.id, tag: [" "] })).toEqual({ ok: false, reason: "Give the tag a name." });
  expect((await listTasks(grace, other.id))[0]!.tags).toHaveLength(1);
});

test("a new tag gets the colour that the fewest tags have, and keeps it", async () => {
  const names = tagColors.map((color) => `Season ${color}`);
  await updateTask(ada, { taskId: task.id, tag: names });
  const counts = Object.values(Object.groupBy(await listTags(), ({ color }) => color)).map((tags) => tags!.length);
  expect(counts).toHaveLength(tagColors.length);
  expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);

  const second = done(await createTask(ada, { projectId: project.id, title: "Print", tags: [names[0]!.toUpperCase()] }));
  expect(second.tags).toEqual([(await readTask())!.tags[0]]);
});

test("two people who create the same tag at the same moment share it", async () => {
  const second = done(await createTask(ada, { projectId: project.id, title: "Print" }));
  await Promise.all([1, 2].map(() => database().query("select pg_sleep(0.1)")));
  for (let round = 0; round < 10; round++) {
    const outcomes = await Promise.all([
      updateTask(ada, { taskId: task.id, tag: [`Shift ${round}`] }),
      updateTask(ada, { taskId: second.id, tag: [`SHIFT ${round}`] }),
    ]);
    const [one, other] = outcomes.map((outcome) => done(outcome).tags);
    expect(one).toHaveLength(round + 1);
    expect(other).toEqual(one);
  }
});

test("two people who create the same tags in a different order don't block each other", async () => {
  const second = done(await createTask(ada, { projectId: project.id, title: "Print" }));
  for (let round = 0; round < 10; round++) {
    const names = ["Lights", "Sound", "Tents", "Chairs", "Signs"].map((name) => `${name} ${round}`);
    const outcomes = await Promise.all([
      updateTask(ada, { taskId: task.id, tag: names }),
      updateTask(ada, { taskId: second.id, tag: names.toReversed() }),
    ]);
    for (const outcome of outcomes) expect(done(outcome).tags).toHaveLength(names.length * (round + 1));
  }
});

test("an agent uses the tags there are, and can't create one", async () => {
  const agent = await addAgent();
  done(await updateTask(ada, { taskId: task.id, tag: ["Venue"], assign: [agent.id] }));
  done(await updateTask(ada, { taskId: task.id, untag: ["Venue"] }));

  expect(tagNames(done(await updateTask(agent, { taskId: task.id, tag: ["venue"] })))).toEqual(["Venue"]);
  const refused = { ok: false, reason: 'There is no tag "Robots", and only a person can create one.' };
  expect(await updateTask(agent, { taskId: task.id, tag: ["Robots"] })).toEqual(refused);
  expect(await createTask(agent, { projectId: project.id, title: "Print", tags: ["Robots"] })).toEqual(refused);
  expect((await listTags()).map(({ name }) => name)).not.toContain("Robots");

  const venue = (await readTask())!.tags[0]!;
  const change = { projectId: project.id, tagId: venue.id, name: "Place" };
  expect(await updateTag(agent, change)).toEqual({ ok: false, reason: "Only a person can change a tag." });
});

test("an attachment is a name and a web address, and can be taken off again", async () => {
  const plan = { name: "Floor plan", url: "https://files.example.com/plan.pdf?page=2#hall" };
  const offer = { name: "Offer", url: "http://example.com/offer" };
  const { attachments } = done(await updateTask(ada, { taskId: task.id, attach: [plan, offer] }));
  expect(attachments).toEqual([{ id: expect.any(String), ...plan }, { id: expect.any(String), ...offer }]);

  // Another task's file isn't this one's to take off.
  const second = done(await createTask(ada, { projectId: project.id, title: "Print", attachments: [plan] }));
  done(await updateTask(ada, { taskId: task.id, detach: [attachments[0]!.id, second.attachments[0]!.id] }));
  expect(await listTasks(ada, project.id)).toMatchObject([{ attachments: [offer] }, { attachments: [plan] }]);
});

test.each([
  [{ name: " ", url: "https://example.com" }, "Give the file a name."],
  [{ name: "Plan", url: "" }, "Give the file's address, starting with https:// or http://."],
  [{ name: "Plan", url: "example.com/plan" }, "Give the file's address, starting with https:// or http://."],
  [{ name: "Plan", url: "ftp://example.com/plan" }, "Give the file's address, starting with https:// or http://."],
  [{ name: "Plan", url: "javascript:alert(1)" }, "Give the file's address, starting with https:// or http://."],
])("the attachment %o is refused with the reason", async (file, reason) => {
  expect(await updateTask(ada, { taskId: task.id, attach: [file] })).toEqual({ ok: false, reason });
  expect(await createTask(ada, { projectId: project.id, title: "Print", attachments: [file] })).toEqual({ ok: false, reason });
  expect(await listTasks(ada, project.id)).toEqual([task]);
});

const notChecked = { id: expect.any(String), title: null, state: null, checkedAt: null };

test("a GitHub link is added by its address or its repo and number, once to a task, and can be taken off again", async () => {
  const written = ["ada-l/fair#1", " https://github.com/ada-l/fair/issues/2 ", "https://github.com/Ada-L/Fair.js/pull/3/files?w=1#diff", "github.com/a/b_c/issues/4#note"];
  const { githubLinks } = done(await updateTask(ada, { taskId: task.id, linkGithub: written }));
  const links = [["ada-l/fair", 1], ["ada-l/fair", 2], ["Ada-L/Fair.js", 3], ["a/b_c", 4]].map(([repo, number]) => ({ ...notChecked, repo, number }));
  expect(githubLinks).toEqual(links);

  // An issue and a pull request share their numbers, and GitHub ignores case.
  for (const again of ["ada-l/fair#2", "https://github.com/ADA-L/fair/pull/2"]) {
    const refused = await updateTask(ada, { taskId: task.id, title: "Rent the hall", linkGithub: [again] });
    expect(refused).toMatchObject({ ok: false, reason: expect.stringMatching(/^This task already has the link to ada-l\/fair#2\.$/i) });
  }
  // Another task can have it too, and that one isn't this one's to take off.
  const second = done(await createTask(ada, { projectId: project.id, title: "Print", githubLinks: ["ada-l/fair#2"] }));
  expect((await listEntries()).at(-1)).toMatchObject({ action: "added the task", changes: { githubLinks: { to: second.githubLinks } } });
  done(await updateTask(ada, { taskId: task.id, unlinkGithub: [githubLinks[1]!.id, second.githubLinks[0]!.id] }));
  expect(await listTasks(ada, project.id)).toEqual([{ ...task, githubLinks: links.toSpliced(1, 1) }, second]);
});

test.each([
  "",
  "#12",
  "fair#12",
  "ada-l/fair",
  "ada-l/fair#0",
  "ada-l/..#12",
  "ada-l/fair/../secret#12",
  "https://github.com/ada-l/fair",
  "https://github.com/ada-l/fair/issues",
  "https://github.com/ada-l/fair/issues/12x",
  "https://github.com/ada-l/fair/commit/12",
  "https://github.com/ada-l/../issues/12",
  "https://github.com.example.com/ada-l/fair/issues/12",
  "https://example.com/github.com/ada-l/fair/issues/12",
  "https://gitlab.com/ada-l/fair/issues/12",
])("%j isn't the address of an issue or pull request, and is refused", async (address) => {
  const refused = { ok: false, reason: "Give the address of an issue or a pull request on GitHub, or write it as owner/repo#12." };
  expect(await updateTask(ada, { taskId: task.id, linkGithub: [address] })).toEqual(refused);
  expect(await createTask(ada, { projectId: project.id, title: "Print", githubLinks: [address] })).toEqual(refused);
  expect(await listTasks(ada, project.id)).toEqual([task]);
});

test("only the Lead lists the repos that a project is about, each once", async () => {
  await add(grace);
  const list = (repo: string, person: Participant = ada) => addRepo(person, { projectId: project.id, repo });
  expect(await list("ada-l/fair", grace)).toMatchObject({ ok: false });
  done(await list("ada-l/fair"));
  expect(done(await list("https://github.com/ada-l/Posters.git"))).toEqual({ ...project, repos: ["ada-l/fair", "ada-l/Posters"] });
  expect(await list("Ada-L/Fair")).toEqual({ ok: false, reason: "ada-l/fair is already in the list." });
  for (const other of ["", "fair", "ada-l/..", "https://github.com/ada-l", "https://example.com/ada-l/fair", "ada-l/fair#12"]) {
    expect(await list(other)).toEqual({ ok: false, reason: "Give the repo as owner/repo, or its address on GitHub." });
  }

  // A task can link to any repo, and keeps its links when a repo goes off the list.
  const { githubLinks } = done(await updateTask(ada, { taskId: task.id, linkGithub: ["ada-l/fair#1", "grace-h/band#2"] }));
  expect(await removeRepo(grace, { projectId: project.id, repo: "ada-l/fair" })).toMatchObject({ ok: false });
  done(await removeRepo(ada, { projectId: project.id, repo: "ADA-L/fair" }));
  expect(await getProject(ada, project.id)).toEqual({ ...project, repos: ["ada-l/Posters"] });
  expect((await listEntries()).at(-1)).toMatchObject({ action: "changed the project", changes: { repos: { to: ["ada-l/Posters"] } } });
  expect(await readTask()).toMatchObject({ githubLinks });
});

test("a new task can have a bucket, tags and attachments at once, and its entry says so", async () => {
  const [food] = await addBuckets("Food");
  const file = { name: "Menu", url: "https://example.com/menu" };
  const added = done(await createTask(ada, { projectId: project.id, title: "Plan the menu", bucket: food!.id, tags: ["Food"], attachments: [file] }));
  expect(added).toMatchObject({ bucket: food, tags: [{ name: "Food" }], attachments: [file] });
  const { title, bucket, tags, attachments } = added;
  expect((await listEntries()).at(-1)).toMatchObject({
    action: "added the task",
    changes: { title: { to: title }, bucket: { to: bucket }, tags: { to: tags }, attachments: { to: attachments } },
  });
});

/* Subtasks */

const notYourSubtask = "Only the Lead and whoever the subtask or its task is assigned to can change it.";

/** Adds a subtask to the task of this test, and answers it. */
const split = async (title: string, fields: Partial<Parameters<typeof addSubtask>[1]> = {}) =>
  done(await addSubtask(ada, { taskId: task.id, title, ...fields })).subtasks.at(-1)!;
const change = async (subtaskId: string, fields: Omit<Parameters<typeof updateSubtask>[1], "subtaskId">) =>
  done(await updateSubtask(ada, { subtaskId, ...fields }));

test("a subtask needs only a title, and can have a due date and assignees", async () => {
  await add(grace);
  const ask = await split(" Ask for the price ");
  const pay = await split("Pay the deposit", { dueDate: "2026-03-05", assignees: [grace.id] });
  expect(ask).toEqual({
    id: ask.id,
    title: "Ask for the price",
    status: "Not Started",
    progress: 0,
    assignees: [],
    dueDate: null,
    actualFinish: null,
  });
  expect(pay).toMatchObject({ dueDate: "2026-03-05", assignees: [grace.id] });
  expect((await readTask())!.subtasks).toEqual([ask, pay]);

  const changed = await change(pay.id, { title: "Pay it all", dueDate: null, assign: [ada.id], unassign: [grace.id] });
  expect(changed.subtasks).toEqual([ask, { ...pay, title: "Pay it all", dueDate: null, assignees: [ada.id] }]);
});

test("a subtask can have every status but In Review", async () => {
  const { id } = await split("Ask for the price");
  for (const status of [...subtaskStatuses].reverse()) {
    expect((await change(id, { status })).subtasks[0]!.status).toBe(status);
  }
  const outcome = await updateSubtask(ada, { subtaskId: id, status: "In Review" as "Paused" });
  expect(outcome).toEqual({ ok: false, reason: "A subtask can be Not Started, On Going, Completed, Paused, Cancelled." });
});

test("a task's progress is the mean of its subtasks, without the Cancelled ones", async () => {
  done(await updateTask(ada, { taskId: task.id, progress: 70 }));
  const [first, second, third, fourth] = [await split("Look"), await split("Compare"), await split("Choose"), await split("Pay")];
  expect((await readTask())!.progress).toBe(0);
  // What was typed before it was Completed doesn't count.
  await change(first.id, { progress: 20 });
  await change(first.id, { status: "Completed" });
  await change(second.id, { progress: 50 });
  await change(fourth.id, { progress: 90, status: "Cancelled" });
  expect((await readTask())!.progress).toBe(50);

  const typed = await updateTask(ada, { taskId: task.id, progress: 60 });
  expect(typed).toEqual({ ok: false, reason: "This task's progress is the mean of its subtasks. Change theirs instead." });
  const refused = await updateSubtask(ada, { subtaskId: first.id, progress: 60 });
  expect(refused).toMatchObject({ ok: false, reason: expect.stringMatching("A Completed subtask is always at 100%.") });

  // It is only at 100% once everything is done.
  await change(second.id, { status: "Completed" });
  await change(third.id, { progress: 99 });
  expect((await readTask())!.progress).toBe(99);

  // With nothing left that counts, the task has its own progress again.
  for (const { id } of [first, second, third]) await change(id, { status: "Cancelled" });
  expect((await readTask())!.progress).toBe(70);
  expect(done(await updateTask(ada, { taskId: task.id, progress: 60 })).progress).toBe(60);
});

test("starting a subtask starts its task, and leaves one that is further along as it is", async () => {
  const { id } = await split("Ask for the price");
  await change(id, { status: "Paused" });
  expect(await readTask()).toMatchObject({ status: "Not Started", actualStart: null });
  expect(await change(id, { status: "On Going" })).toMatchObject({ status: "On Going", actualStart: expect.any(String) });

  done(await setTaskStatus(ada, { taskId: task.id, status: "Paused" }));
  await change(id, { status: "Not Started" });
  expect((await change(id, { status: "On Going" })).status).toBe("Paused");
});

test("a task with open subtasks can't be reviewed or completed, and says which they are", async () => {
  const [look, compare, choose] = [await split("Look"), await split("Compare"), await split("Choose")];
  await change(compare.id, { status: "Paused" });
  await change(choose.id, { status: "Cancelled" });
  const refused = { ok: false, reason: 'Complete or cancel what is still open first: "Look" and "Compare".' };
  expect(await setTaskStatus(ada, { taskId: task.id, status: "Completed" })).toEqual(refused);
  expect(await setTaskStatus(ada, { taskId: task.id, status: "In Review" })).toEqual(refused);

  await change(look.id, { status: "Completed" });
  await change(compare.id, { status: "Completed" });
  // And it stays that way: nothing opens under a task that is done.
  for (const status of ["In Review", "Completed"] as const) {
    expect(done(await setTaskStatus(ada, { taskId: task.id, status })).status).toBe(status);
    const reason = `A task that is ${status} can't have open subtasks. Move the task to another status first.`;
    expect(await addSubtask(ada, { taskId: task.id, title: "Celebrate" })).toEqual({ ok: false, reason });
    expect(await updateSubtask(ada, { subtaskId: look.id, status: "On Going" })).toEqual({ ok: false, reason });
  }
  expect((await change(look.id, { title: "Look around", status: "Cancelled" })).status).toBe("Completed");
});

test("of a new subtask and a completed task at the same moment, only one goes through", async () => {
  await Promise.all([1, 2].map(() => database().query("select pg_sleep(0.1)")));
  for (let round = 0; round < 10; round++) {
    const { id } = done(await createTask(ada, { projectId: project.id, title: "Print" }));
    const outcomes = await Promise.all([
      setTaskStatus(ada, { taskId: id, status: "Completed" }),
      addSubtask(ada, { taskId: id, title: "Buy ink" }),
    ]);
    expect(outcomes.filter(({ ok }) => ok)).toHaveLength(1);
  }
});

test("the day a subtask is completed is recorded, and goes when it is reopened", async () => {
  const { id } = await split("Ask for the price");
  const { rows } = await database().query<{ today: string }>("select (now() at time zone 'America/Sao_Paulo')::date::text as today");
  expect((await change(id, { status: "Completed" })).subtasks[0]).toMatchObject({ progress: 100, actualFinish: rows[0]!.today });
  await database().query("update dandori.subtasks set actual_finish = '2026-03-05' where id = $1", [id]);
  expect((await change(id, { title: "Ask for a discount" })).subtasks[0]).toMatchObject({ actualFinish: "2026-03-05" });
  expect((await change(id, { status: "On Going" })).subtasks[0]).toMatchObject({ progress: 0, actualFinish: null });
});

test("changes to a subtask are written on its task", async () => {
  const { id } = await split("Ask for the price", { dueDate: "2026-03-05", assignees: [ada.id] });
  await change(id, { status: "On Going", progress: 30 });
  await change(id, { status: "On Going" });
  const { rows } = await database().query(
    `select task_id as "taskId", subtask_id as "subtaskId", action, changes from dandori.activity_entries
     where project_id = $1 order by id offset 2`,
    [project.id],
  );
  const about = { taskId: task.id, subtaskId: id };
  expect(rows).toEqual([
    {
      ...about,
      action: "added the subtask",
      changes: {
        title: { from: null, to: "Ask for the price" },
        dueDate: { from: null, to: "2026-03-05" },
        assignees: { from: null, to: [ada.id] },
      },
    },
    { ...about, action: "changed the subtask", changes: { status: { from: "Not Started", to: "On Going" }, progress: { from: 0, to: 30 } } },
    {
      taskId: task.id,
      subtaskId: null,
      action: "moved the task",
      changes: { status: { from: "Not Started", to: "On Going" }, actualStart: { from: null, to: expect.any(String) } },
    },
  ]);
});

test("a subtask can be changed by who holds it or its task, and only seen by other members", async () => {
  await add(grace);
  await add(alan);
  const { id } = await split("Ask for the price", { assignees: [grace.id] });
  expect(done(await updateSubtask(grace, { subtaskId: id, status: "On Going" })).status).toBe("On Going");
  expect(await updateSubtask(alan, { subtaskId: id, title: "Haggle" })).toEqual({ ok: false, reason: notYourSubtask });
  done(await updateTask(ada, { taskId: task.id, assign: [alan.id] }));
  done(await updateSubtask(alan, { subtaskId: id, title: "Haggle" }));

  const refused = { ok: false, reason: "There is no such subtask, or you aren't a member of its project." };
  expect(await updateSubtask(mary, { subtaskId: id, title: "Peek" })).toEqual(refused);
  expect(await updateSubtask(ada, { subtaskId: nobodysId, title: "Peek" })).toEqual(refused);
  expect(await addSubtask(mary, { taskId: task.id, title: "Peek" })).toEqual({ ok: false, reason: noSuchTask });
});

test("only a member who works on the project holds a subtask, until they leave", async () => {
  await add(grace);
  await add(alan, "Sponsor");
  const assignTo = (person: typeof ada) => addSubtask(ada, { taskId: task.id, title: "Ask", assignees: [person.id] });
  expect(await assignTo(mary)).toEqual({ ok: false, reason: "A task can only be assigned to members of its project." });
  expect(await assignTo(alan)).toEqual({ ok: false, reason: "Alan Turing is the Sponsor, who can't work on tasks." });

  const { subtasks } = done(await assignTo(grace));
  done(await changeRole(ada, { projectId: project.id, memberId: alan.id, role: "Member" }));
  expect(await changeRole(ada, { projectId: project.id, memberId: grace.id, role: "Sponsor" })).toMatchObject({ ok: false });
  done(await removeMember(ada, { projectId: project.id, memberId: grace.id }));
  expect((await readTask())!.subtasks).toEqual([{ ...subtasks[0], assignees: [] }]);
  expect((await listMemberEntries()).at(-1)).toMatchObject({
    action: "changed the subtask",
    taskId: task.id,
    changes: { assignees: { from: [grace.id], to: [] } },
  });
});

test("a subtask needs a title, a real progress and a real due date", async () => {
  const { id } = await split("Ask for the price");
  expect(await addSubtask(ada, { taskId: task.id, title: " " })).toEqual({ ok: false, reason: "Give the subtask a title." });
  const reasons = [];
  for (const fields of [{ title: "" }, { progress: 101 }, { dueDate: "2026-02-30" }]) {
    const outcome = await updateSubtask(ada, { subtaskId: id, ...fields });
    reasons.push(outcome.ok || outcome.reason);
  }
  expect(reasons).toEqual([
    "Give the subtask a title.",
    "The progress has to be a whole number from 0 to 100.",
    "Give the due date as a day, such as 2026-01-31.",
  ]);
});

const note = (text: string, isBlocked = false, person = ada) => postNote(person, { taskId: task.id, text, isBlocked });
const summary = async (person = ada) => (await summarizeActivity(person, project.id))[task.id];

test("anyone but the Sponsor posts notes on any task, and nobody posts an empty one", async () => {
  await add(grace);
  await add(alan, "Sponsor");
  done(await note("I called the hall."));
  done(await note("They are open on Monday.", false, grace));
  expect(await note("Good.", false, alan)).toEqual({
    ok: false,
    reason: "The Sponsor can see a project but not post notes on its tasks.",
  });
  expect(await note("Hello", false, mary)).toEqual({ ok: false, reason: noSuchTask });
  expect(await note("  ")).toEqual({ ok: false, reason: "Write something in the note." });
  expect(await note("x".repeat(5_001))).toEqual({ ok: false, reason: "Keep the note under 5,000 characters." });

  const { entries } = await listActivity(alan, { taskId: task.id });
  expect(entries.map((entry) => entry.kind === "note" && [entry.author.name, entry.text])).toEqual([
    ["Grace Hopper", "They are open on Monday."],
    ["Ada Lovelace", "I called the hall."],
    false,
  ]);
  expect(await summary(alan)).toMatchObject({ notes: 2, blockedBy: null });
  expect(await summary(mary)).toBeUndefined();
});

test("a Blocked note blocks the task until a later note or a move to another status, and nothing else answers it", async () => {
  const blockedBy = async () => (await summary())!.blockedBy;
  done(await note("They want a deposit.", true));
  expect(await blockedBy()).toBe("They want a deposit.");
  done(await updateTask(ada, { taskId: task.id, duration: 4 }));
  const { subtasks } = done(await addSubtask(ada, { taskId: task.id, title: "Ask for the key" }));
  done(await updateSubtask(ada, { subtaskId: subtasks[0]!.id, status: "Paused" }));
  expect(await blockedBy()).toBe("They want a deposit.");
  done(await note("Still nobody to pay it.", true));
  expect(await blockedBy()).toBe("Still nobody to pay it.");
  done(await note("Paid."));
  expect(await blockedBy()).toBeNull();

  done(await note("The hall is closed.", true));
  done(await setTaskStatus(ada, { taskId: task.id, status: "On Going" }));
  expect(await blockedBy()).toBeNull();
});

test("a task's last day is that of its last entry, in the time zone everyone shares", async () => {
  const { lastEntry, lastDay } = (await summary())!;
  done(await updateTask(ada, { taskId: task.id, title: "Rent the hall" }));
  expect((await summary())!.lastEntry).not.toBe(lastEntry);
  expect(lastDay).toBe(new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }));
  // Still the 9th in São Paulo.
  await database().query("update dandori.activity_entries set at = '2026-03-10T01:30:00Z' where task_id = $1", [task.id]);
  expect((await summary())!.lastDay).toBe("2026-03-09");
  expect((await listActivity(ada, { taskId: task.id })).entries[0]).toMatchObject({ day: "2026-03-09", time: "22:30" });
});

test("only the Lead sets after how many days a task is quiet, and it is at least one", async () => {
  await add(grace);
  expect(await updateProject(grace, { projectId: project.id, quietDays: 5 })).toMatchObject({ ok: false });
  for (const quietDays of [0, 2.5, 366, Number.NaN]) {
    expect(await updateProject(ada, { projectId: project.id, quietDays })).toEqual({
      ok: false,
      reason: "The quiet limit has to be a whole number of days, from 1 to 365.",
    });
  }
  done(await updateProject(ada, { projectId: project.id, quietDays: 5 }));
  expect(await getProject(grace, project.id)).toEqual({ ...project, quietDays: 5 });
  expect((await listEntries()).at(-1)).toMatchObject({ action: "changed the project", changes: { quietDays: { from: 3, to: 5 } } });
});

test("activity comes from someone's own projects, newest first and in parts", async () => {
  const other = done(await createProject(grace, { name: "New website", startDate: "2026-03-01" }));
  done(await createTask(grace, { projectId: other.id, title: "Write the home page" }));
  await add(grace);
  const titles = async (...filter: Parameters<typeof listActivity>) =>
    (await listActivity(...filter)).entries.map(({ task }) => task.title);
  // The database is shared with the other tests, which are all in Ada's projects.
  expect((await titles(grace, { limit: 2 }))).toEqual(["Write the home page", "Book the hall"]);
  expect(await titles(grace, { projectId: project.id })).toEqual(["Book the hall"]);
  expect(await titles(ada, { projectId: other.id })).toEqual([]);
  expect(await titles(ada, { limit: 1000 })).not.toContain("Write the home page");
  expect(await titles(alan, { taskId: task.id })).toEqual([]);
  expect(await titles(ada, { projectId: "not-an-id" })).toEqual([]);

  for (const text of ["One", "Two", "Three"]) done(await note(text));
  const texts = ({ entries }: Awaited<ReturnType<typeof listActivity>>) => entries.map((entry) => entry.kind === "note" ? entry.text : "");
  const first = await listActivity(ada, { taskId: task.id, limit: 2 });
  expect([texts(first), first.hasOlder]).toEqual([["Three", "Two"], true]);
  const rest = await listActivity(ada, { taskId: task.id, limit: 2, before: first.entries[1]!.id });
  expect([texts(rest), rest.hasOlder]).toEqual([["One", ""], false]);
});

test("each change of a task reads as a sentence", async () => {
  await add(grace);
  await add(alan);
  const bucket = done(await addBucket(ada, { projectId: project.id, name: "Venue" }))[0]!;
  const said = async () => {
    const [entry] = (await listActivity(ada, { taskId: task.id, limit: 1 })).entries;
    return entry!.text;
  };
  const update = async (fields: Omit<Parameters<typeof updateTask>[1], "taskId">) => {
    const updated = done(await updateTask(ada, { taskId: task.id, ...fields }));
    return [updated, await said()] as const;
  };
  expect(await said()).toBe("added the task");
  expect((await update({ title: "Rent the hall" }))[1]).toBe('changed the title from "Book the hall" to "Rent the hall"');
  expect((await update({ notes: "Ask twice." }))[1]).toBe("changed the notes");
  expect((await update({ duration: 3, progress: 40 }))[1]).toBe(
    "changed the duration from 1 day to 3 days and changed the progress from 0% to 40%",
  );
  expect((await update({ priority: "Urgent" }))[1]).toBe("changed the priority from Medium to Urgent");
  expect((await update({ assign: [grace.id, alan.id] }))[1]).toBe("assigned Grace Hopper and Alan Turing");
  expect((await update({ assign: [ada.id], unassign: [alan.id] }))[1]).toBe("assigned Ada Lovelace and unassigned Alan Turing");
  expect((await update({ bucket: bucket.id }))[1]).toBe('moved it to the bucket "Venue"');
  expect((await update({ bucket: null }))[1]).toBe('took it out of the bucket "Venue"');
  expect((await update({ tag: ["sentence one", "sentence two"] }))[1]).toBe('added the tags "sentence one" and "sentence two"');
  expect((await update({ untag: ["sentence one"] }))[1]).toBe('removed the tag "sentence one"');
  const [{ attachments }, attached] = await update({ attach: [{ name: "Floor plan", url: "https://example.com/plan" }] });
  expect(attached).toBe('added the file link "Floor plan"');
  expect((await update({ detach: [attachments[0]!.id] }))[1]).toBe('removed the file link "Floor plan"');
  const [{ githubLinks }, linked] = await update({ linkGithub: ["ada-l/fair#12"] });
  expect(linked).toBe('added the GitHub link "ada-l/fair#12"');
  expect((await update({ unlinkGithub: [githubLinks[0]!.id] }))[1]).toBe('removed the GitHub link "ada-l/fair#12"');

  done(await setTaskStatus(ada, { taskId: task.id, status: "Completed" }));
  expect(await said()).toBe("changed the status from Not Started to Completed");
  done(await setTaskStatus(ada, { taskId: task.id, status: "On Going" }));
  const { subtasks } = done(await addSubtask(ada, { taskId: task.id, title: "Ask for the key", dueDate: "2026-03-05" }));
  expect(await said()).toBe('added the subtask "Ask for the key"');
  done(await updateSubtask(ada, { subtaskId: subtasks[0]!.id, dueDate: "2026-03-07" }));
  expect(await said()).toBe('set the due date to 07/03/26 on the subtask "Ask for the key"');
  done(await updateSubtask(ada, { subtaskId: subtasks[0]!.id, status: "Paused", progress: 60 }));
  expect(await said()).toBe('changed the status from Not Started to Paused and changed the progress from 0% to 60% on the subtask "Ask for the key"');
  done(await updateSubtask(ada, { subtaskId: subtasks[0]!.id, dueDate: null }));
  expect(await said()).toBe('removed the due date on the subtask "Ask for the key"');

  const free = done(await createTask(ada, { projectId: project.id, title: "Print the posters" }));
  done(await claimTask(grace, { taskId: free.id }));
  expect((await listActivity(ada, { taskId: free.id })).entries[0]).toMatchObject({ kind: "change", text: "took the task" });
});

/** Adds a task to the project of this test. */
const addTask = async (title: string) => done(await createTask(ada, { projectId: project.id, title }));
const daysAgo = async (count: number): Promise<string> => {
  const { rows } = await database().query("select ((now() at time zone 'America/Sao_Paulo')::date - $1::integer)::text as day", [count]);
  return rows[0].day;
};

test("the Lead links two tasks, changes the link and removes it", async () => {
  const poster = await addTask("Print the posters");
  const link = done(await addDependency(ada, { predecessor: task.id, successor: poster.id }));
  expect(link).toEqual({ id: expect.any(String), predecessor: task.id, successor: poster.id, type: "Finish to Start", delay: 0 });
  expect(await listDependencies(ada, project.id)).toEqual([link]);

  const changed = { ...link, type: "Start to Start", delay: -2 };
  expect(done(await updateDependency(ada, { dependencyId: link.id, type: "Start to Start", delay: -2 }))).toEqual(changed);
  expect(done(await updateDependency(ada, { dependencyId: link.id, delay: -2 }))).toEqual(changed);
  expect(await listDependencies(ada, project.id)).toEqual([changed]);

  done(await removeDependency(ada, { dependencyId: link.id }));
  expect(await listDependencies(ada, project.id)).toEqual([]);
  expect(await removeDependency(ada, { dependencyId: link.id })).toEqual({
    ok: false,
    reason: "There is no such link, or you aren't a member of its project.",
  });
});

test("a link to itself, a second one, one across projects and one that closes a loop are refused with the reason", async () => {
  const poster = await addTask("Print the posters");
  const opening = await addTask("Open the fair");
  const link = (predecessor: string, successor: string) => addDependency(ada, { predecessor, successor });
  done(await link(task.id, poster.id));
  done(await link(poster.id, opening.id));

  expect(await link(task.id, task.id)).toEqual({ ok: false, reason: "A task can't wait on itself." });
  const linked = { ok: false, reason: "These two tasks are already linked. Change that link instead." };
  expect(await link(task.id, poster.id)).toEqual(linked);
  expect(await link(poster.id, task.id)).toEqual(linked);
  expect(await link(opening.id, task.id)).toEqual({
    ok: false,
    reason: 'That would close a loop, because "Open the fair" already waits on "Book the hall" through other tasks.',
  });

  const other = done(await createProject(ada, { name: "Summer fair", startDate: "2026-06-01" }));
  const elsewhere = done(await createTask(ada, { projectId: other.id, title: "Rent a tent" }));
  const across = { ok: false, reason: "A task can only be linked to tasks of its own project." };
  expect(await link(elsewhere.id, task.id)).toEqual(across);
  expect(await link(task.id, elsewhere.id)).toEqual(across);
  expect(await listDependencies(ada, project.id)).toHaveLength(2);
});

test("of two links that close a loop together at the same moment, only one is added", async () => {
  const [poster, opening] = [await addTask("Print the posters"), await addTask("Open the fair")];
  done(await addDependency(ada, { predecessor: task.id, successor: poster.id }));
  const outcomes = await Promise.all([
    addDependency(ada, { predecessor: poster.id, successor: opening.id }),
    addDependency(ada, { predecessor: opening.id, successor: task.id }),
  ]);
  expect(outcomes.filter(({ ok }) => ok)).toHaveLength(1);
  expect(await listDependencies(ada, project.id)).toHaveLength(2);
});

test("a delay is a whole number of days, and a link has one of two types", async () => {
  const poster = await addTask("Print the posters");
  const link = (fields: object) => addDependency(ada, { predecessor: task.id, successor: poster.id, ...fields });
  const wholeDays = { ok: false, reason: "The delay has to be a whole number of days, such as 2, 0 or -1." };
  expect(await link({ delay: 1.5 })).toEqual(wholeDays);
  expect(await link({ delay: NaN })).toEqual(wholeDays);
  expect(await link({ delay: -10_001 })).toEqual({ ok: false, reason: "The delay can't be more than 10,000 days." });
  expect(await link({ type: "Finish to Finish" })).toEqual({ ok: false, reason: "A link can be Finish to Start or Start to Start." });
  expect(await listDependencies(ada, project.id)).toEqual([]);
});

test("only the Lead changes links and corrects dates, while an assignee sets the duration and earliest start", async () => {
  await add(grace);
  await add(alan, "Sponsor");
  const poster = await addTask("Print the posters");
  const link = done(await addDependency(ada, { predecessor: task.id, successor: poster.id }));
  for (const { id } of [task, poster]) done(await updateTask(ada, { taskId: id, assign: [grace.id] }));
  done(await setTaskStatus(grace, { taskId: task.id, status: "On Going" }));

  const refused = { ok: false, reason: "Only the project's Lead can change its links, sprints, milestones, goals and baselines, and correct the days that tasks started and finished." };
  for (const person of [grace, alan]) {
    expect(await addDependency(person, { predecessor: task.id, successor: poster.id })).toEqual(refused);
    expect(await updateDependency(person, { dependencyId: link.id, delay: 1 })).toEqual(refused);
    expect(await removeDependency(person, { dependencyId: link.id })).toEqual(refused);
    expect(await correctActualDates(person, { taskId: task.id, actualStart: "2026-03-01" })).toEqual(refused);
  }
  expect(await listDependencies(alan, project.id)).toEqual([link]);

  const planned = { duration: 4, earliestStart: "2026-03-05" };
  expect(done(await updateTask(grace, { taskId: poster.id, ...planned }))).toMatchObject(planned);
  expect(done(await updateTask(grace, { taskId: poster.id, duration: 5 }))).toMatchObject({ earliestStart: "2026-03-05" });
  expect(done(await updateTask(grace, { taskId: poster.id, earliestStart: null }))).toMatchObject({ earliestStart: null });
  const own = await addTask("Order the food");
  expect((await updateTask(grace, { taskId: own.id, earliestStart: "2026-03-05" })).ok).toBe(false);
  // Whoever adds a task fills it in.
  const added = await createTask(grace, { projectId: project.id, title: "Hang the lights", earliestStart: "2026-03-05" });
  expect(done(added)).toMatchObject({ earliestStart: "2026-03-05" });
});

test("someone who isn't a member can't see or change a project's links", async () => {
  const poster = await addTask("Print the posters");
  const link = done(await addDependency(ada, { predecessor: task.id, successor: poster.id }));
  expect(await listDependencies(grace, project.id)).toEqual([]);
  const own = done(await createProject(grace, { name: "Bake sale", startDate: "2026-03-01" }));
  const cake = done(await createTask(grace, { projectId: own.id, title: "Bake a cake" }));
  expect(await addDependency(grace, { predecessor: task.id, successor: cake.id })).toEqual({ ok: false, reason: noSuchTask });
  expect(await addDependency(grace, { predecessor: cake.id, successor: task.id })).toEqual({ ok: false, reason: noSuchTask });
  expect((await updateDependency(grace, { dependencyId: link.id, delay: 1 })).ok).toBe(false);
  expect((await removeDependency(grace, { dependencyId: link.id })).ok).toBe(false);
  expect(await listDependencies(ada, project.id)).toEqual([link]);
});

test("the Lead corrects when a task really started and finished, but not to days that can't be", async () => {
  const correct = (dates: { actualStart?: string; actualFinish?: string }) => correctActualDates(ada, { taskId: task.id, ...dates });
  const [today, yesterday, before, tomorrow] = await Promise.all([0, 1, 2, -1].map(daysAgo)) as [string, string, string, string];
  expect(await correct({ actualStart: yesterday })).toEqual({ ok: false, reason: "This task hasn't started. Move it to On Going first." });

  done(await setTaskStatus(ada, { taskId: task.id, status: "On Going" }));
  expect(done(await correct({ actualStart: yesterday }))).toMatchObject({ actualStart: yesterday, actualFinish: null });
  expect(await correct({ actualFinish: today })).toEqual({ ok: false, reason: "This task isn't finished. Move it to Completed first." });
  const tooLate = { ok: false, reason: "A task can't have started or finished on a day that is still to come." };
  expect(await correct({ actualStart: tomorrow })).toEqual(tooLate);

  done(await setTaskStatus(ada, { taskId: task.id, status: "Completed" }));
  expect(await correct({ actualFinish: tomorrow })).toEqual(tooLate);
  expect(await correct({ actualFinish: before })).toEqual({ ok: false, reason: "A task can't finish before it started." });
  expect(done(await correct({ actualStart: before, actualFinish: yesterday }))).toMatchObject({ actualStart: before, actualFinish: yesterday });
});

test("every pause is kept, with the day it began and the day the task went on", async () => {
  const move = async (status: Task["status"]) => done(await setTaskStatus(ada, { taskId: task.id, status })).pauses;
  const [today, before] = [await daysAgo(0), await daysAgo(5)];
  expect(await move("Paused")).toEqual([{ from: today, to: null }]);
  await database().query("update dandori.pauses set began_on = $2 where task_id = $1", [task.id, before]);
  expect(await move("Paused")).toEqual([{ from: before, to: null }]);
  expect(await move("On Going")).toEqual([{ from: before, to: today }]);
  expect(await move("In Review")).toEqual([{ from: before, to: today }]);
  expect(await move("Paused")).toEqual([{ from: before, to: today }, { from: today, to: null }]);
});

test("a pause that is still open although the task went on counts for no days, also when the task moves again", async () => {
  const move = async (status: Task["status"]) => done(await setTaskStatus(ada, { taskId: task.id, status })).pauses;
  const [today, before] = [await daysAgo(0), await daysAgo(5)];
  await move("On Going");
  // A version from before pauses were kept moved the task on without ending this one.
  await database().query("insert into dandori.pauses (task_id, began_on) values ($1, $2)", [task.id, before]);
  expect(await move("Paused")).toEqual([{ from: before, to: before }, { from: today, to: null }]);
  expect(await move("On Going")).toEqual([{ from: before, to: before }, { from: today, to: today }]);
});

test("a day that is too far away to plan with is refused wherever one can be given", async () => {
  const far = "3000-01-01";
  const [projectId, taskId] = [project.id, task.id];
  const [subtask] = done(await addSubtask(ada, { taskId, title: "Ask for the key" })).subtasks;
  const outcomes = await Promise.all([
    createProject(ada, { name: "Moon fair", startDate: far }),
    updateProject(ada, { projectId, startDate: far }),
    createTask(ada, { projectId, title: "Fly there", earliestStart: far }),
    updateTask(ada, { taskId, earliestStart: far }),
    updateTask(ada, { taskId, deadline: far }),
    updateSubtask(ada, { subtaskId: subtask!.id, dueDate: far }),
    correctActualDates(ada, { taskId, actualStart: far }),
    createSprint(ada, { projectId, name: "Launch", start: "2999-12-31", end: far }),
    makeRecurring(ada, { taskId, every: 1, unit: "day", start: far }),
  ]);
  expect(outcomes).toEqual(outcomes.map(() => ({ ok: false, reason: "Pick a day before the year 3000." })));

  // The last day that is allowed leaves room for the plan that follows from it.
  done(await updateTask(ada, { taskId, earliestStart: "2999-12-31", duration: 10_000 }));
  const [planned] = await listTasks(ada, projectId);
  expect(scheduleTasks(project, [planned!], [], "2026-03-01").get(taskId)).toEqual({ start: "2999-12-31", finish: "3027-05-18" });
});

test("changes to links and dates read as sentences on the task that they move", async () => {
  const poster = await addTask("Print the posters");
  const link = done(await addDependency(ada, { predecessor: task.id, successor: poster.id, delay: 2 }));
  done(await updateDependency(ada, { dependencyId: link.id, type: "Start to Start", delay: -1 }));
  done(await updateDependency(ada, { dependencyId: link.id, delay: -1 }));
  done(await removeDependency(ada, { dependencyId: link.id }));
  done(await updateTask(ada, { taskId: poster.id, earliestStart: "2026-03-05" }));
  done(await updateTask(ada, { taskId: poster.id, earliestStart: null }));
  done(await setTaskStatus(ada, { taskId: poster.id, status: "Completed" }));
  done(await correctActualDates(ada, { taskId: poster.id, actualStart: "2026-03-01", actualFinish: "2026-03-03" }));
  done(await correctActualDates(ada, { taskId: poster.id, actualStart: "2026-03-02" }));

  const texts = async (taskId: string) =>
    (await listActivity(ada, { taskId })).entries.map((entry) => entry.text).reverse();
  const [day, month, year] = (await daysAgo(0)).split("-").reverse() as [string, string, string];
  expect(await texts(poster.id)).toEqual([
    "added the task",
    'linked it to "Book the hall" (Finish to Start, 2 days later)',
    'changed the link to "Book the hall" from Finish to Start, 2 days later to Start to Start, 1 day earlier',
    'removed the link to "Book the hall"',
    "set the earliest start to 05/03/26",
    "removed the earliest start",
    "changed the status from Not Started to Completed",
    `corrected the day it started to 01/03/26 and corrected the day it finished from ${day}/${month}/${year.slice(2)} to 03/03/26`,
    "corrected the day it started from 01/03/26 to 02/03/26",
  ]);
  expect(await texts(task.id)).toEqual(["added the task"]);
});

/* Milestones, goals and deadlines */

const addMilestone = async (title = "Doors open") => done(await createMilestone(ada, { projectId: project.id, title }));
const linkTasks = async (predecessor: { id: string }, successor: { id: string }) =>
  done(await addDependency(ada, { predecessor: predecessor.id, successor: successor.id }));
const move = async ({ id }: { id: string }, status: Task["status"]) => done(await setTaskStatus(ada, { taskId: id, status }));
const readStatus = async ({ id }: { id: string }) => (await listTasks(ada, project.id)).find((task) => task.id === id)!.status;
const readWords = async ({ id }: { id: string }) =>
  (await listActivity(ada, { projectId: project.id, taskId: id })).entries.map((entry) => entry.text).reverse();

test("a milestone is a task of duration 0, and completes when the last open task before it is Completed or Cancelled", async () => {
  const milestone = done(await createMilestone(ada, { projectId: project.id, title: "Doors open", notes: "At noon.", deadline: "2026-06-01" }));
  expect(milestone).toEqual({ ...task, id: milestone.id, title: "Doors open", notes: "At noon.", duration: 0, deadline: "2026-06-01" });
  const [food, band] = [await addTask("Order the food"), await addTask("Find a band")];
  for (const before of [task, food, band]) await linkTasks(before, milestone);

  await move(task, "Completed");
  await move(food, "Cancelled");
  expect(await readStatus(milestone)).toBe("Not Started");
  await move(band, "In Review");
  expect(await readStatus(milestone)).toBe("Not Started");
  const { actualFinish } = await move(band, "Completed");
  expect((await listTasks(ada, project.id)).find(({ id }) => id === milestone.id)).toMatchObject({ status: "Completed", progress: 100, actualStart: null, actualFinish });

  // It isn't reached any more when something before it is open again.
  await move(food, "Not Started");
  expect((await listTasks(ada, project.id)).find(({ id }) => id === milestone.id)).toMatchObject({ status: "Not Started", actualFinish: null });
  expect(await readWords(milestone)).toEqual([
    "added the milestone",
    'linked it to "Book the hall" (Finish to Start)',
    'linked it to "Order the food" (Finish to Start)',
    'linked it to "Find a band" (Finish to Start)',
    "reached the milestone",
    "reopened the milestone",
  ]);
});

test("reaching a milestone reaches the next one, and links alone can reach or reopen one", async () => {
  const [first, second] = [await addMilestone("Hall ready"), await addMilestone()];
  // The later one is linked first, so that their order doesn't help.
  await linkTasks(first, second);
  const dependency = await linkTasks(task, first);
  await move(task, "Completed");
  expect([await readStatus(first), await readStatus(second)]).toEqual(["Completed", "Completed"]);

  const food = await addTask("Order the food");
  const extra = await linkTasks(food, first);
  expect([await readStatus(first), await readStatus(second)]).toEqual(["Not Started", "Not Started"]);
  done(await removeDependency(ada, { dependencyId: extra.id }));
  expect([await readStatus(first), await readStatus(second)]).toEqual(["Completed", "Completed"]);
  done(await removeDependency(ada, { dependencyId: dependency.id }));
  expect(await readStatus(first)).toBe("Not Started");
});

test("of two tasks that are completed at the same moment, the last one reaches the milestone", async () => {
  const [food, milestone] = [await addTask("Order the food"), await addMilestone()];
  await linkTasks(task, milestone);
  await linkTasks(food, milestone);
  await Promise.all([1, 2].map(() => database().query("select pg_sleep(0.1)")));
  for (let round = 0; round < 10; round++) {
    await Promise.all([move(task, "Completed"), move(food, "Completed")]);
    expect(await readStatus(milestone)).toBe("Completed");
    await Promise.all([move(task, "On Going"), move(food, "On Going")]);
  }
});

test("a milestone waits for tasks to finish, so a Start to Start link leads out of it and never into it", async () => {
  const milestone = await addMilestone();
  const refused = { ok: false, reason: "A milestone waits for a task to finish, so a link into it is always Finish to Start." };
  expect(await addDependency(ada, { predecessor: task.id, successor: milestone.id, type: "Start to Start" })).toEqual(refused);
  const link = await linkTasks(task, milestone);
  expect(await updateDependency(ada, { dependencyId: link.id, type: "Start to Start" })).toEqual(refused);
  expect(done(await updateDependency(ada, { dependencyId: link.id, delay: 2 }))).toMatchObject({ type: "Finish to Start", delay: 2 });
  const food = await addTask("Order the food");
  done(await addDependency(ada, { predecessor: milestone.id, successor: food.id, type: "Start to Start" }));
});

test("nobody completes a milestone by hand, also with nothing before it, but the Lead can cancel it and plan it again", async () => {
  const milestone = await addMilestone();
  for (const status of ["On Going", "In Review", "Completed", "Paused"] as const) {
    expect(await setTaskStatus(ada, { taskId: milestone.id, status })).toEqual({
      ok: false,
      reason: "A milestone completes by itself, once everything before it is done. By hand it can only be cancelled and planned again.",
    });
  }
  await move(task, "Completed");
  expect(await readStatus(milestone)).toBe("Not Started");
  await linkTasks(task, milestone);
  await move(milestone, "Cancelled");
  // What is done before it says nothing about a Cancelled one, until it counts again.
  await move(task, "On Going");
  await move(task, "Completed");
  expect(await readStatus(milestone)).toBe("Cancelled");
  expect(await move(milestone, "Not Started")).toMatchObject({ status: "Completed" });
  expect((await setTaskStatus(ada, { taskId: milestone.id, status: "Not Started" })).ok).toBe(false);
});

test("a milestone has nothing that only fits work", async () => {
  await add(grace);
  const { id: taskId } = await addMilestone();
  const refused = { ok: false, reason: "A milestone isn't work, so it has no assignees, reviewer, subtasks, sprint, duration, progress or earliest start." };
  expect(await addSubtask(ada, { taskId, title: "Buy tape" })).toEqual(refused);
  expect(await claimTask(grace, { taskId })).toEqual(refused);
  const sprint = (await addSprint("Sprint 1", "2098-06-01", "2098-06-14")).id;
  for (const fields of [{ assign: [grace.id] }, { duration: 2 }, { progress: 50 }, { earliestStart: "2026-06-01" }, { sprint }, { sprint: null }]) {
    expect(await updateTask(ada, { taskId, ...fields })).toEqual(refused);
  }
  // And a task doesn't become one.
  expect((await updateTask(ada, { taskId: task.id, duration: 0 })).ok).toBe(false);
  expect((await createTask(ada, { projectId: project.id, title: "Doors open", duration: 0 })).ok).toBe(false);
});

test("the Lead corrects the day a milestone was reached", async () => {
  const milestone = await addMilestone();
  const taskId = milestone.id;
  const refused = { ok: false, reason: "A milestone only has the day it was reached, which can be corrected once it is." };
  expect(await correctActualDates(ada, { taskId, actualFinish: "2026-03-02" })).toEqual(refused);
  await linkTasks(task, milestone);
  await move(task, "Completed");
  expect(await correctActualDates(ada, { taskId, actualStart: "2026-03-02" })).toEqual(refused);
  expect(done(await correctActualDates(ada, { taskId, actualFinish: "2026-03-02" }))).toMatchObject({ actualFinish: "2026-03-02" });
});

test("a task added to a milestone leads to it, and opens it again when it was reached", async () => {
  await add(grace);
  const milestone = await addMilestone();
  await linkTasks(task, milestone);
  await move(task, "Completed");
  expect(await readStatus(milestone)).toBe("Completed");
  const input = { projectId: project.id, milestone: milestone.id, title: "Print the posters", duration: 2, assignees: [grace.id] };
  const added = done(await createMilestoneTask(ada, input));
  expect(added).toMatchObject({ title: "Print the posters", duration: 2, assignees: [grace.id] });
  expect(await readStatus(milestone)).toBe("Not Started");
  expect(await readWords(milestone)).toContain('linked it to "Print the posters" (Finish to Start)');
  await move(added, "Completed");
  expect(await readStatus(milestone)).toBe("Completed");

  expect((await createMilestoneTask(grace, input)).ok).toBe(false);
  expect(await createMilestoneTask(ada, { ...input, milestone: task.id })).toEqual({ ok: false, reason: "There is no such milestone in this project." });
  expect((await listTasks(ada, project.id)).filter(({ title }) => title === "Print the posters")).toHaveLength(1);
});

test("a milestone can be added together with its goals, and isn't when one of them is refused", async () => {
  const goals = [" Raise enough for a playground ", "Meet the neighbours"];
  const milestone = done(await createMilestone(ada, { projectId: project.id, title: "Doors open", goals }));
  expect(await listGoals(ada, project.id)).toEqual([
    { id: expect.any(String), statement: "Raise enough for a playground", milestone: milestone.id },
    { id: expect.any(String), statement: "Meet the neighbours", milestone: milestone.id },
  ]);
  expect(await readWords(milestone)).toEqual([
    "added the milestone",
    'added the goal "Raise enough for a playground"',
    'added the goal "Meet the neighbours"',
  ]);
  const refused = await createMilestone(ada, { projectId: project.id, title: "Lights out", goals: ["Tidy up", " "] });
  expect(refused).toEqual({ ok: false, reason: "Say what the goal is." });
  expect((await listTasks(ada, project.id)).map(({ title }) => title)).not.toContain("Lights out");
});

test("a goal is tied to one milestone of its project, and can get other words or another milestone", async () => {
  const [hall, doors] = [await addMilestone("Hall ready"), await addMilestone()];
  const goal = done(await createGoal(ada, { projectId: project.id, statement: " Raise enough for a playground ", milestone: hall.id }));
  expect(goal).toEqual({ id: expect.any(String), statement: "Raise enough for a playground", milestone: hall.id });
  const changed = done(await updateGoal(ada, { goalId: goal.id, statement: "Raise enough for a pool" }));
  expect(changed).toEqual({ ...goal, statement: "Raise enough for a pool" });
  expect(done(await updateGoal(ada, { goalId: goal.id, milestone: doors.id }))).toEqual({ ...changed, milestone: doors.id });
  expect(await listGoals(ada, project.id)).toEqual([{ ...changed, milestone: doors.id }]);
  done(await removeGoal(ada, { goalId: goal.id }));
  expect(await listGoals(ada, project.id)).toEqual([]);

  expect(await readWords(hall)).toEqual([
    "added the milestone",
    'added the goal "Raise enough for a playground"',
    'changed the goal from "Raise enough for a playground" to "Raise enough for a pool"',
    'removed the goal "Raise enough for a pool"',
  ]);
  expect(await readWords(doors)).toEqual(["added the milestone", 'added the goal "Raise enough for a pool"', 'removed the goal "Raise enough for a pool"']);
});

test("a goal needs words, and a milestone that is in its project", async () => {
  const milestone = await addMilestone();
  const goal = done(await createGoal(ada, { projectId: project.id, statement: "Raise money", milestone: milestone.id }));
  const other = done(await createProject(ada, { name: "Summer fair", startDate: "2026-06-01" }));
  const elsewhere = done(await createMilestone(ada, { projectId: other.id, title: "Doors open" }));
  const refused = { ok: false, reason: "There is no such milestone in this project." };
  for (const id of [task.id, elsewhere.id, nobodysId, "not-an-id"]) {
    expect(await createGoal(ada, { projectId: project.id, statement: "Raise money", milestone: id })).toEqual(refused);
    expect(await updateGoal(ada, { goalId: goal.id, milestone: id })).toEqual(refused);
  }
  expect(await createGoal(ada, { projectId: project.id, statement: " ", milestone: milestone.id })).toEqual({ ok: false, reason: "Say what the goal is." });
  expect(await createMilestone(ada, { projectId: project.id, title: " " })).toEqual({ ok: false, reason: "Give the milestone a title." });
  expect(await listGoals(ada, project.id)).toEqual([goal]);
});

test("only the Lead creates or changes milestones and goals, and only members see them", async () => {
  await add(grace);
  await add(alan, "Sponsor");
  const milestone = await addMilestone();
  const goal = done(await createGoal(ada, { projectId: project.id, statement: "Raise money", milestone: milestone.id }));
  const refused = { ok: false, reason: "Only the project's Lead can change its links, sprints, milestones, goals and baselines, and correct the days that tasks started and finished." };
  const projectId = project.id;
  for (const person of [grace, alan]) {
    expect(await createMilestone(person, { projectId, title: "Mine" })).toEqual(refused);
    expect(await createGoal(person, { projectId, statement: "Mine", milestone: milestone.id })).toEqual(refused);
    expect(await updateGoal(person, { goalId: goal.id, statement: "Mine" })).toEqual(refused);
    expect(await removeGoal(person, { goalId: goal.id })).toEqual(refused);
    expect(await updateTask(person, { taskId: milestone.id, deadline: "2026-06-01" })).toEqual({ ok: false, reason: notYourTask });
    expect(await setTaskStatus(person, { taskId: milestone.id, status: "Cancelled" })).toEqual({ ok: false, reason: notYourTask });
    expect(await listGoals(person, projectId)).toEqual([goal]);
  }
  const gone = { ok: false, reason: "There is no such goal, or you aren't a member of its project." };
  for (const outcome of [await updateGoal(mary, { goalId: goal.id, statement: "Mine" }), await removeGoal(mary, { goalId: goal.id })]) expect(outcome).toEqual(gone);
  expect(await removeGoal(ada, { goalId: nobodysId })).toEqual(gone);
  expect(await createMilestone(mary, { projectId, title: "Mine" })).toEqual({ ok: false, reason: noSuchProject });
  expect(await listGoals(mary, projectId)).toEqual([]);

  // Whoever holds the last task before it reaches it, which isn't changing it.
  await linkTasks(task, milestone);
  done(await updateTask(ada, { taskId: task.id, assign: [grace.id] }));
  done(await setTaskStatus(grace, { taskId: task.id, status: "Completed" }));
  expect(await readStatus(milestone)).toBe("Completed");
});

test("a deadline is a real day that can be set, moved and taken away by whoever may change the task", async () => {
  await add(grace);
  const { id: taskId } = done(await createTask(ada, { projectId: project.id, title: "Print", assignees: [grace.id], deadline: "2026-06-01" }));
  expect((await listTasks(ada, project.id)).find(({ id }) => id === taskId)).toMatchObject({ deadline: "2026-06-01" });
  expect(done(await updateTask(grace, { taskId, deadline: "2026-06-03" }))).toMatchObject({ deadline: "2026-06-03" });
  expect(done(await updateTask(grace, { taskId, title: "Print the posters" }))).toMatchObject({ deadline: "2026-06-03" });
  expect(done(await updateTask(grace, { taskId, deadline: null }))).toMatchObject({ deadline: null });
  expect(await updateTask(ada, { taskId, deadline: "2026-02-30" })).toEqual({ ok: false, reason: "Give the deadline as a day, such as 2026-01-31." });
  expect(await readWords({ id: taskId })).toEqual([
    "added the task",
    "set the deadline to 03/06/26",
    'changed the title from "Print" to "Print the posters"',
    "removed the deadline",
  ]);
});

/* Sprints */

const addSprint = async (name: string, start: string, end: string) => done(await createSprint(ada, { projectId: project.id, name, start, end }));

test("the Lead adds sprints, which are in the order of their days, and changes and removes them", async () => {
  const second = await addSprint(" Sprint 2 ", "2098-06-15", "2098-06-28");
  expect(second).toEqual({ id: expect.any(String), name: "Sprint 2", start: "2098-06-15", end: "2098-06-28" });
  const first = await addSprint("Sprint 1", "2098-06-01", "2098-06-14");
  expect(await listSprints(ada, project.id)).toEqual([first, second]);

  const renamed = { ...first, name: "Prepare" };
  expect(done(await updateSprint(ada, { sprintId: first.id, name: "Prepare" }))).toEqual(renamed);
  const moved = { ...renamed, start: "2098-07-01", end: "2098-07-01" };
  expect(done(await updateSprint(ada, { sprintId: first.id, start: "2098-07-01", end: "2098-07-01" }))).toEqual(moved);
  expect(await listSprints(ada, project.id)).toEqual([second, moved]);
  expect(done(await removeSprint(ada, { sprintId: second.id }))).toEqual(second);
  expect(await listSprints(ada, project.id)).toEqual([moved]);

  expect((await listEntries()).filter(({ action }) => action.endsWith("a sprint")).map(({ action, changes }) => [action, changes])).toEqual([
    ["added a sprint", { sprint: { from: null, to: second } }],
    ["added a sprint", { sprint: { from: null, to: first } }],
    ["changed a sprint", { sprint: { from: first, to: renamed } }],
    ["changed a sprint", { sprint: { from: renamed, to: moved } }],
    ["removed a sprint", { sprint: { from: second, to: null } }],
  ]);
});

test("a sprint can't end before it starts, or share a day with another one of its project", async () => {
  const first = await addSprint("Sprint 1", "2098-06-08", "2098-06-14");
  const second = await addSprint("Sprint 2", "2098-06-15", "2098-06-21");
  const create = (start: string, end: string) => createSprint(ada, { projectId: project.id, name: "Mine", start, end });
  const backwards = { ok: false, reason: "A sprint can't end before it starts." };
  expect(await create("2098-08-02", "2098-08-01")).toEqual(backwards);
  expect(await updateSprint(ada, { sprintId: first.id, end: "2098-06-07" })).toEqual(backwards);

  const overlaps = { ok: false, reason: 'Sprints can\'t overlap, and "Sprint 1" is from 08/06/98 to 14/06/98.' };
  for (const [start, end] of [["2098-06-01", "2098-06-08"], ["2098-06-14", "2098-06-14"], ["2098-06-10", "2098-06-12"], ["2098-06-01", "2098-06-30"]] as const) {
    expect(await create(start, end)).toEqual(overlaps);
  }
  expect(await updateSprint(ada, { sprintId: second.id, start: "2098-06-14" })).toEqual(overlaps);
  expect(await listSprints(ada, project.id)).toEqual([first, second]);
  // Its own days are no obstacle, and neither are those of another project.
  done(await updateSprint(ada, { sprintId: first.id, start: "2098-06-09" }));
  const other = done(await createProject(ada, { name: "Summer fair", startDate: "2098-06-01" }));
  done(await createSprint(ada, { projectId: other.id, name: "Sprint 1", start: "2098-06-08", end: "2098-06-14" }));

  expect(await createSprint(ada, { projectId: project.id, name: " ", start: "2098-08-01", end: "2098-08-02" })).toEqual({ ok: false, reason: "Give the sprint a name." });
  expect(await create("", "2098-08-01")).toEqual({ ok: false, reason: "Give the day the sprint starts, such as 2026-01-31." });
});

test("of two overlapping sprints that are added at the same moment, one is refused", async () => {
  const add = (name: string) => createSprint(ada, { projectId: project.id, name, start: "2098-06-01", end: "2098-06-14" });
  const outcomes = await Promise.all([add("Mine"), add("Yours")]);
  expect(outcomes.filter(({ ok }) => ok)).toHaveLength(1);
  expect(await listSprints(ada, project.id)).toHaveLength(1);
});

test("a task sits in at most one sprint of its own project", async () => {
  const [first, second] = [await addSprint("Sprint 1", "2098-06-01", "2098-06-14"), await addSprint("Sprint 2", "2098-06-15", "2098-06-28")];
  expect(task.sprint).toBeNull();
  expect(done(await updateTask(ada, { taskId: task.id, sprint: first.id })).sprint).toEqual(first);
  expect(done(await updateTask(ada, { taskId: task.id, sprint: second.id })).sprint).toEqual(second);
  done(await updateTask(ada, { taskId: task.id, title: "Book a hall" }));
  expect(await readTask()).toMatchObject({ sprint: second });
  expect(done(await updateTask(ada, { taskId: task.id, sprint: null })).sprint).toBeNull();
  expect(done(await createTask(ada, { projectId: project.id, title: "Print", sprint: first.id })).sprint).toEqual(first);
  expect((await readWords(task)).slice(1)).toEqual([
    'moved it to the sprint "Sprint 1"',
    'moved it to the sprint "Sprint 2"',
    'changed the title from "Book the hall" to "Book a hall"',
    'took it out of the sprint "Sprint 2"',
  ]);

  const other = done(await createProject(ada, { name: "Summer fair", startDate: "2026-06-01" }));
  const elsewhere = done(await createSprint(ada, { projectId: other.id, name: "Sprint 1", start: "2098-06-01", end: "2098-06-14" }));
  const unknown = { ok: false, reason: "There is no such sprint in this project." };
  for (const sprint of [elsewhere.id, nobodysId, "not-an-id"]) {
    expect(await updateTask(ada, { taskId: task.id, sprint })).toEqual(unknown);
    expect(await createTask(ada, { projectId: project.id, title: "Paint", sprint })).toEqual(unknown);
  }
  expect(await listTasks(ada, project.id)).toHaveLength(2);
});

test("removing a sprint leaves its tasks with none, and says so on each", async () => {
  const [first, second] = [await addSprint("Sprint 1", "2098-06-01", "2098-06-14"), await addSprint("Sprint 2", "2098-06-15", "2098-06-28")];
  done(await updateTask(ada, { taskId: task.id, sprint: first.id }));
  const later = done(await createTask(ada, { projectId: project.id, title: "Rent a stage", sprint: second.id }));
  done(await removeSprint(ada, { sprintId: first.id }));
  expect(await listTasks(ada, project.id)).toEqual([task, later]);
  expect((await listEntries()).slice(-2)).toMatchObject([
    { taskId: null, action: "removed a sprint" },
    { taskId: task.id, action: "changed the task", changes: { sprint: { from: first, to: null } } },
  ]);
});

test("other days for a sprint move the planned dates of its tasks that haven't started", async () => {
  const sprint = await addSprint("Sprint 1", "2098-06-08", "2098-06-14");
  done(await updateTask(ada, { taskId: task.id, duration: 3, sprint: sprint.id }));
  const running = done(await createTask(ada, { projectId: project.id, title: "Print", sprint: sprint.id }));
  await move(running, "On Going");
  const readDates = async () => {
    const dates = scheduleTasks(project, await listTasks(ada, project.id), [], today());
    return [task, running].map(({ id }) => dates.get(id));
  };
  const started = { start: today(), finish: today() };
  expect(await readDates()).toEqual([{ start: "2098-06-08", finish: "2098-06-10" }, started]);
  done(await updateSprint(ada, { sprintId: sprint.id, start: "2098-06-10", end: "2098-06-16" }));
  expect(await readDates()).toEqual([{ start: "2098-06-10", finish: "2098-06-12" }, started]);
});

test("only the Lead creates, changes or removes sprints, and only members see them", async () => {
  await add(grace);
  await add(alan, "Sponsor");
  const sprint = await addSprint("Sprint 1", "2098-06-01", "2098-06-14");
  const projectId = project.id;
  const create = (person: typeof ada) => createSprint(person, { projectId, name: "Mine", start: "2098-07-01", end: "2098-07-02" });
  const tryAll = async (person: typeof ada, sprintId = sprint.id) => [await updateSprint(person, { sprintId, name: "Mine" }), await removeSprint(person, { sprintId })];
  const refused = {
    ok: false,
    reason: "Only the project's Lead can change its links, sprints, milestones, goals and baselines, and correct the days that tasks started and finished.",
  };
  for (const person of [grace, alan]) {
    expect(await create(person)).toEqual(refused);
    expect(await tryAll(person)).toEqual([refused, refused]);
    expect(await listSprints(person, projectId)).toEqual([sprint]);
  }
  // Whoever holds a task can still say in which sprint it is.
  done(await updateTask(ada, { taskId: task.id, assign: [grace.id] }));
  expect(done(await updateTask(grace, { taskId: task.id, sprint: sprint.id })).sprint).toEqual(sprint);

  const gone = { ok: false, reason: "There is no such sprint, or you aren't a member of its project." };
  expect(await create(mary)).toEqual({ ok: false, reason: noSuchProject });
  expect(await tryAll(mary)).toEqual([gone, gone]);
  expect(await listSprints(mary, projectId)).toEqual([]);
  expect(await tryAll(ada, nobodysId)).toEqual([gone, gone]);
  expect(await listSprints(ada, projectId)).toEqual([sprint]);
});

/* Baselines */

const take = async (name: string) => done(await takeBaseline(ada, { projectId: project.id, name }));
/** Every baseline, oldest first, with the picked one in brackets. */
const readNames = async () => (await listBaselines(ada, project.id)).map(({ name, isPicked }) => (isPicked ? `[${name}]` : name));

test("a baseline keeps each task's planned start, planned finish and duration, whatever happens to the plan", async () => {
  done(await updateProject(ada, { projectId: project.id, startDate: "2098-06-01" }));
  done(await updateTask(ada, { taskId: task.id, duration: 3 }));
  const milestone = await addMilestone();
  await linkTasks(task, milestone);
  const clown = await addTask("Hire a clown");
  await move(clown, "Cancelled");
  const baseline = await take(" First plan ");
  expect(baseline).toEqual({
    id: expect.any(String),
    projectId: project.id,
    name: "First plan",
    takenOn: today(),
    isPicked: true,
    tasks: {
      [task.id]: { start: "2098-06-01", finish: "2098-06-03", duration: 3 },
      [milestone.id]: { start: "2098-06-03", finish: "2098-06-03", duration: 0 },
    },
  });

  done(await updateTask(ada, { taskId: task.id, duration: 9 }));
  await move(milestone, "Cancelled");
  await move(clown, "Not Started");
  await addTask("Order the food");
  done(await updateProject(ada, { projectId: project.id, startDate: "2098-07-01" }));
  expect(await listBaselines(ada, project.id)).toEqual([baseline]);
});

test("a project without tasks can have a baseline too", async () => {
  await move(task, "Cancelled");
  expect((await take("Nothing yet")).tasks).toEqual({});
});

test("the first baseline is the picked one until the Lead picks another, and the oldest that is left when the picked one is deleted", async () => {
  const [first, second, third] = [await take("First"), await take("Second"), await take("Third")];
  expect([first, second, third].map(({ isPicked }) => isPicked)).toEqual([true, false, false]);
  expect(await readNames()).toEqual(["[First]", "Second", "Third"]);

  expect(done(await pickBaseline(ada, { baselineId: third.id }))).toEqual({ ...third, isPicked: true });
  expect(await readNames()).toEqual(["First", "Second", "[Third]"]);
  done(await deleteBaseline(ada, { baselineId: second.id }));
  expect(await readNames()).toEqual(["First", "[Third]"]);
  const fourth = await take("Fourth");
  done(await deleteBaseline(ada, { baselineId: third.id }));
  expect(await readNames()).toEqual(["[First]", "Fourth"]);
  done(await deleteBaseline(ada, { baselineId: first.id }));
  expect(await readNames()).toEqual(["[Fourth]"]);
  done(await deleteBaseline(ada, { baselineId: fourth.id }));
  expect(await readNames()).toEqual([]);
});

test("a baseline can get another name, and the project's activity says what happened to it", async () => {
  const [first, second] = [await take("First"), await take("Second")];
  expect(done(await renameBaseline(ada, { baselineId: second.id, name: " After the storm " }))).toEqual({ ...second, name: "After the storm" });
  done(await pickBaseline(ada, { baselineId: second.id }));
  done(await pickBaseline(ada, { baselineId: second.id }));
  done(await deleteBaseline(ada, { baselineId: first.id }));
  const entry = { taskId: null, authorId: ada.id, isRecent: true };
  expect((await listEntries()).filter(({ action }) => action.endsWith("a baseline"))).toEqual([
    { ...entry, action: "took a baseline", changes: { baseline: { from: null, to: "First" } } },
    { ...entry, action: "took a baseline", changes: { baseline: { from: null, to: "Second" } } },
    { ...entry, action: "renamed a baseline", changes: { baseline: { from: "Second", to: "After the storm" } } },
    { ...entry, action: "picked a baseline", changes: { pickedBaseline: { from: "First", to: "After the storm" } } },
    { ...entry, action: "deleted a baseline", changes: { baseline: { from: "First", to: null } } },
  ]);
  const nameless = { ok: false, reason: "Give the baseline a name." };
  expect(await takeBaseline(ada, { projectId: project.id, name: " " })).toEqual(nameless);
  expect(await renameBaseline(ada, { baselineId: second.id, name: " " })).toEqual(nameless);
  expect(await readNames()).toEqual(["[After the storm]"]);
});

test("only the Lead takes, renames, deletes or picks a baseline, and only members see them", async () => {
  await add(grace);
  await add(alan, "Sponsor");
  const [first, second] = [await take("First"), await take("Second")];
  const projectId = project.id;
  const tryAll = async (person: typeof ada) => [
    await renameBaseline(person, { baselineId: second.id, name: "Mine" }),
    await deleteBaseline(person, { baselineId: second.id }),
    await pickBaseline(person, { baselineId: second.id }),
  ];
  const refused = { ok: false, reason: "Only the project's Lead can change its links, sprints, milestones, goals and baselines, and correct the days that tasks started and finished." };
  for (const person of [grace, alan]) {
    expect(await takeBaseline(person, { projectId, name: "Mine" })).toEqual(refused);
    expect(await tryAll(person)).toEqual([refused, refused, refused]);
    expect(await listBaselines(person, projectId)).toEqual([first, second]);
  }
  const gone = { ok: false, reason: "There is no such baseline, or you aren't a member of its project." };
  expect(await takeBaseline(mary, { projectId, name: "Mine" })).toEqual({ ok: false, reason: noSuchProject });
  expect(await tryAll(mary)).toEqual([gone, gone, gone]);
  expect(await listBaselines(mary, projectId)).toEqual([]);
  expect(await deleteBaseline(ada, { baselineId: nobodysId })).toEqual(gone);
  expect(await listBaselines(ada, projectId)).toEqual([first, second]);
});

test("the plans of someone's projects hold what is in each, its picked baseline and its Lead, and nothing of other projects", async () => {
  const milestone = await addMilestone();
  await linkTasks(task, milestone);
  await take("First");
  const second = await take("Second");
  done(await pickBaseline(ada, { baselineId: second.id }));
  const empty = done(await createProject(ada, { name: "Autumn fair", startDate: "2026-03-01" }));
  // Nobody picked one in this project, so it is the first of its own.
  const other = done(await createProject(ada, { name: "Winter fair", startDate: "2026-03-01" }));
  const others = done(await takeBaseline(ada, { projectId: other.id, name: "First here" }));
  const plan = {
    project,
    lead: "Ada Lovelace",
    tasks: await listTasks(ada, project.id),
    dependencies: await listDependencies(ada, project.id),
    baseline: { ...second, isPicked: true },
  };
  expect(plan.dependencies).toHaveLength(1);
  const plans = await listPlans(ada);
  expect(plans).toContainEqual(plan);
  expect(plans).toContainEqual({ project: empty, lead: "Ada Lovelace", tasks: [], dependencies: [], baseline: null });
  expect(plans).toContainEqual({ project: other, lead: "Ada Lovelace", tasks: [], dependencies: [], baseline: others });

  const readsIt = async (person: typeof ada) => (await listPlans(person)).some((plan) => plan.project.id === project.id);
  expect(await readsIt(grace)).toBe(false);
  await add(grace);
  expect(await listPlans(grace)).toContainEqual(plan);
  expect(await readsIt(alan)).toBe(false);
});

/** Gives the task of this test to Grace, with Alan as its reviewer. */
async function giveToGrace() {
  await add(grace);
  await add(alan);
  done(await updateTask(ada, { taskId: task.id, assign: [grace.id] }));
  done(await setReviewer(ada, { taskId: task.id, reviewer: alan.id }));
}
const refusedFor = (reason: string) => ({ ok: false, reason });
const needsAlan = refusedFor("Alan Turing has to approve this task first. Move it to In Review to hand it over.");
const onlyAlan = refusedFor("Only Alan Turing, this task's reviewer, can approve it or send it back.");

test("a task with a reviewer is only completed when that reviewer approves it, on that day", async () => {
  await giveToGrace();
  const { id: taskId } = task;
  done(await setTaskStatus(grace, { taskId, status: "On Going" }));
  for (const person of [ada, grace]) expect(await setTaskStatus(person, { taskId, status: "Completed" })).toEqual(needsAlan);
  // Before the task is handed over, the reviewer has no more say in it than any other member.
  expect(await setTaskStatus(alan, { taskId, status: "Completed" })).toEqual(refusedFor("Only the Lead and whoever a task is assigned to can change it."));
  expect(await approve(alan, { taskId })).toEqual(refusedFor("This task isn't In Review. It is On Going."));

  expect(done(await submitForReview(grace, { taskId })).status).toBe("In Review");
  await database().query("update dandori.tasks set actual_start = '2026-03-02' where id = $1", [taskId]);
  for (const person of [ada, grace]) {
    expect(await approve(person, { taskId })).toEqual(onlyAlan);
    expect(await setTaskStatus(person, { taskId, status: "Completed" })).toEqual(onlyAlan);
  }
  expect(done(await approve(alan, { taskId }))).toMatchObject({ status: "Completed", actualStart: "2026-03-02", actualFinish: await daysAgo(0) });
});

test("the reviewer sends a task back to On Going, and nobody else does", async () => {
  await giveToGrace();
  const { id: taskId } = task;
  done(await submitForReview(grace, { taskId }));
  for (const person of [ada, grace]) {
    expect(await sendBack(person, { taskId })).toEqual(onlyAlan);
    expect(await setTaskStatus(person, { taskId, status: "On Going" })).toEqual(onlyAlan);
  }
  // Sending it back is all the reviewer decides. Whoever works on it can still pause it.
  expect(await setTaskStatus(alan, { taskId, status: "Paused" })).toEqual(refusedFor("Only the Lead and whoever a task is assigned to can change it."));
  expect(done(await sendBack(alan, { taskId })).status).toBe("On Going");
  expect(done(await setTaskStatus(grace, { taskId, status: "Paused" })).status).toBe("Paused");
});

test("moving a task to another status is how a reviewer approves it or sends it back too", async () => {
  await giveToGrace();
  const { id: taskId } = task;
  done(await setTaskStatus(grace, { taskId, status: "In Review" }));
  expect(done(await setTaskStatus(alan, { taskId, status: "On Going" })).status).toBe("On Going");
  done(await setTaskStatus(grace, { taskId, status: "In Review" }));
  expect(done(await setTaskStatus(alan, { taskId, status: "Completed" })).status).toBe("Completed");
});

test("the Lead approves a task when they are its reviewer", async () => {
  await add(grace);
  done(await updateTask(ada, { taskId: task.id, assign: [grace.id] }));
  done(await setReviewer(ada, { taskId: task.id, reviewer: ada.id }));
  expect(await setTaskStatus(ada, { taskId: task.id, status: "Completed" })).toMatchObject({ ok: false });
  done(await submitForReview(grace, { taskId: task.id }));
  expect(done(await approve(ada, { taskId: task.id })).status).toBe("Completed");
});

test("only the Lead picks the reviewer, who is a member that doesn't work on the task", async () => {
  await add(grace);
  await add(alan, "Sponsor");
  const pick = (person: typeof ada, reviewer: string | null) => setReviewer(person, { taskId: task.id, reviewer });
  done(await updateTask(ada, { taskId: task.id, assign: [grace.id] }));
  expect(await pick(grace, ada.id)).toEqual(refusedFor("Only the project's Lead can pick a task's reviewer."));
  expect(await pick(ada, nobodysId)).toEqual(refusedFor("A task's reviewer has to be a member of its project."));
  expect(await pick(ada, mary.id)).toEqual(refusedFor("A task's reviewer has to be a member of its project."));
  expect(await pick(ada, alan.id)).toEqual(refusedFor("Alan Turing is the Sponsor, who can't review tasks."));
  expect(await pick(ada, grace.id)).toEqual(refusedFor("Grace Hopper is assigned to this task, and nobody reviews their own work."));
  const milestone = done(await createMilestone(ada, { projectId: project.id, title: "Opening day" }));
  expect(await setReviewer(ada, { taskId: milestone.id, reviewer: ada.id })).toMatchObject({ ok: false });
  expect(done(await pick(ada, ada.id)).reviewer).toBe(ada.id);
  expect(await pick(grace, null)).toEqual(refusedFor("Only the project's Lead can pick a task's reviewer."));

  // Without a reviewer it is completed directly again.
  expect(done(await pick(ada, null)).reviewer).toBeNull();
  expect(done(await setTaskStatus(grace, { taskId: task.id, status: "Completed" })).status).toBe("Completed");
  expect(await approve(ada, { taskId: task.id })).toEqual(refusedFor("This task has no reviewer."));
});

test("a task's reviewer can't be assigned to it or take it", async () => {
  await add(grace);
  done(await setReviewer(ada, { taskId: task.id, reviewer: grace.id }));
  const refused = refusedFor("Grace Hopper is this task's reviewer, and nobody reviews their own work.");
  expect(await updateTask(ada, { taskId: task.id, assign: [grace.id] })).toEqual(refused);
  expect(await claimTask(grace, { taskId: task.id })).toEqual(refused);
  expect(await readTask()).toMatchObject({ assignees: [], reviewer: grace.id });
});

test("someone made the reviewer and an assignee at the same moment is only one of the two", async () => {
  await add(grace);
  const outcomes = await Promise.all([
    setReviewer(ada, { taskId: task.id, reviewer: grace.id }),
    updateTask(ada, { taskId: task.id, assign: [grace.id] }),
  ]);
  expect(outcomes.filter(({ ok }) => ok)).toHaveLength(1);
});

test("a reviewer can't become the Sponsor, and leaves their reviews behind with the project", async () => {
  await giveToGrace();
  const alanIn = { projectId: project.id, memberId: alan.id };
  expect(await changeRole(ada, { ...alanIn, role: "Sponsor" })).toEqual(
    refusedFor("The Sponsor holds no tasks or subtasks, and reviews none. Take Alan Turing off theirs first."),
  );
  done(await removeMember(ada, alanIn));
  expect(await readTask()).toMatchObject({ assignees: [grace.id], reviewer: null });
  expect((await listActivity(ada, { taskId: task.id })).entries[0]).toMatchObject({ text: "removed Alan Turing as the reviewer" });
});

test("a review reads as sentences, and says since when the task waits", async () => {
  await giveToGrace();
  const { id: taskId } = task;
  const said = async () => (await listActivity(ada, { taskId, limit: 1 })).entries[0]!.text;
  const since = async () => (await summarizeActivity(ada, project.id))[taskId]!.inReviewSince;
  expect(await said()).toBe("made Alan Turing the reviewer");
  done(await setReviewer(ada, { taskId, reviewer: ada.id }));
  expect(await said()).toBe("changed the reviewer from Alan Turing to Ada Lovelace");
  expect(await since()).toBeNull();

  done(await submitForReview(grace, { taskId }));
  expect(await said()).toBe("handed the task over for review");
  await database().query("update dandori.activity_entries set at = at - interval '4 days' where task_id = $1", [taskId]);
  // What else happens to it doesn't start the wait again.
  done(await postNote(alan, { taskId, text: "Looks good so far." }));
  expect(await since()).toBe(await daysAgo(4));

  done(await sendBack(ada, { taskId }));
  expect(await said()).toBe("sent the task back");
  expect(await since()).toBeNull();
  done(await submitForReview(grace, { taskId }));
  expect(await since()).toBe(await daysAgo(0));
  done(await approve(ada, { taskId }));
  expect(await said()).toBe("approved the task");
});

test("a task without a reviewer is only moved, whatever it is moved to", async () => {
  for (const status of ["In Review", "On Going", "In Review", "Completed"] as const) done(await setTaskStatus(ada, { taskId: task.id, status }));
  expect((await listActivity(ada, { taskId: task.id, limit: 4 })).entries).toMatchObject([
    { text: "changed the status from In Review to Completed" },
    { text: "changed the status from On Going to In Review" },
    { text: "changed the status from In Review to On Going" },
    { text: "changed the status from Not Started to In Review" },
  ]);
});

test("of two tasks that are approved at the same moment, the last one reaches the milestone", async () => {
  await giveToGrace();
  const other = done(await createTask(ada, { projectId: project.id, title: "Print the posters", assignees: [grace.id] }));
  done(await setReviewer(ada, { taskId: other.id, reviewer: alan.id }));
  const milestone = done(await createMilestone(ada, { projectId: project.id, title: "Opening day" }));
  for (const { id } of [task, other]) done(await addDependency(ada, { predecessor: id, successor: milestone.id }));
  const readMilestone = async () => (await listTasks(ada, project.id)).find(({ id }) => id === milestone.id)!;
  // More than once, because the two don't always meet.
  for (let round = 0; round < 5; round++) {
    for (const { id } of [task, other]) done(await submitForReview(grace, { taskId: id }));
    expect((await readMilestone()).status).toBe("Not Started");
    (await Promise.all([task, other].map(({ id }) => approve(alan, { taskId: id })))).forEach(done);
    expect((await readMilestone()).status).toBe("Completed");
  }
});

test("a task that an agent works on needs a reviewer before it is handed over or completed, whoever does that", async () => {
  const agent = await addAgent();
  await add(grace);
  done(await claimTask(agent, { taskId: task.id }));
  const refused = { ok: false, reason: "This task needs a reviewer first, because an agent works on it. The project's Lead picks one." };
  for (const author of [agent, ada]) {
    expect(await submitForReview(author, { taskId: task.id })).toEqual(refused);
    expect(await setTaskStatus(author, { taskId: task.id, status: "Completed" })).toEqual(refused);
  }
  for (const status of ["On Going", "Paused", "Cancelled", "On Going"] as const) done(await setTaskStatus(agent, { taskId: task.id, status }));

  done(await setReviewer(ada, { taskId: task.id, reviewer: grace.id }));
  done(await submitForReview(agent, { taskId: task.id }));
  // Without its reviewer it waits for another one, also when it was handed over before.
  done(await removeMember(ada, { projectId: project.id, memberId: grace.id }));
  expect(await setTaskStatus(ada, { taskId: task.id, status: "Completed" })).toEqual(refused);
  done(await updateTask(ada, { taskId: task.id, unassign: [agent.id] }));
  expect(done(await setTaskStatus(ada, { taskId: task.id, status: "Completed" })).status).toBe("Completed");
});

test("an agent that only holds a subtask doesn't make its task need a reviewer", async () => {
  const agent = await addAgent();
  const { subtasks } = done(await addSubtask(ada, { taskId: task.id, title: "Call", assignees: [agent.id] }));
  done(await updateSubtask(agent, { subtaskId: subtasks[0]!.id, status: "Completed" }));
  expect(done(await setTaskStatus(ada, { taskId: task.id, status: "Completed" })).status).toBe("Completed");
});

test("an update can also move a task, which happens together with its other changes or not at all", async () => {
  await add(grace);
  done(await updateTask(ada, { taskId: task.id, assign: [grace.id] }));
  const after = done(await updateTask(grace, { taskId: task.id, status: "On Going", progress: 30 }));
  expect(after).toMatchObject({ status: "On Going", progress: 30, actualStart: expect.any(String) });
  expect((await listEntries()).slice(-2)).toMatchObject([
    { action: "moved the task", changes: { status: { from: "Not Started", to: "On Going" } } },
    { action: "changed the task", changes: { progress: { from: 0, to: 30 } } },
  ]);

  const entries = await listEntries();
  expect((await updateTask(grace, { taskId: task.id, status: "Paused", assign: [nobodysId] })).ok).toBe(false);
  expect(await readTask()).toEqual(after);
  // It is no way around the reviewer either.
  done(await setReviewer(ada, { taskId: task.id, reviewer: ada.id }));
  expect(await updateTask(grace, { taskId: task.id, status: "Completed" })).toEqual({
    ok: false,
    reason: "Ada Lovelace has to approve this task first. Move it to In Review to hand it over.",
  });
  expect((await listEntries()).length).toBe(entries.length + 1);
});

/** The id of the activity entry about a change. */
async function entryOf(change: Promise<Outcome<unknown>>) {
  const outcome = await change;
  done(outcome);
  return (outcome as { entry?: string }).entry!;
}

/** Changes the task as whoever drags its bar, and answers the id of the entry about it. */
const replan = (author: Participant, fields: { duration?: number; earliestStart?: string | null }) =>
  entryOf(updateTask(author, { taskId: task.id, ...fields }));

test("undoing a change of a task's duration or earliest start puts back exactly what it was, once", async () => {
  await replan(ada, { duration: 4 });
  const later = await replan(ada, { earliestStart: "2026-03-09" });
  expect(done(await undoChange(ada, { entryId: later }))).toMatchObject({ duration: 4, earliestStart: null });
  const reason = "The task's duration or earliest start has changed again since, so that can't be undone any more.";
  expect(await undoChange(ada, { entryId: later })).toEqual({ ok: false, reason });

  await replan(ada, { earliestStart: "2026-03-12" });
  const longer = await replan(ada, { duration: 6 });
  expect(done(await undoChange(ada, { entryId: longer }))).toMatchObject({ duration: 4, earliestStart: "2026-03-12" });
  const { entries } = await listActivity(ada, { taskId: task.id, limit: 1 });
  expect(entries).toMatchObject([{ kind: "change", text: "changed the duration from 6 days to 4 days" }]);
});

test("a change can't be undone once someone else has changed the task, and their note doesn't count", async () => {
  await add(grace);
  const entryId = await replan(ada, { duration: 4 });
  // What the author changed themselves, or anyone changed on another task, is no reason either.
  done(await updateTask(ada, { taskId: task.id, assign: [grace.id] }));
  done(await postNote(grace, { taskId: task.id, text: "Four days it is" }));
  done(await createTask(grace, { projectId: project.id, title: "Hang the lights" }));
  expect(done(await undoChange(ada, { entryId }))).toMatchObject({ duration: 1, assignees: [grace.id] });

  const second = await replan(ada, { duration: 4 });
  done(await updateTask(grace, { taskId: task.id, title: "Book a bigger hall" }));
  const reason = "Grace Hopper has changed this task since, so that can't be undone any more.";
  expect(await undoChange(ada, { entryId: second })).toEqual({ ok: false, reason });
  expect(await readTask()).toMatchObject({ duration: 4, title: "Book a bigger hall" });
});

test("only whoever made a change undoes it, while they may change the task, and not a change of anything else", async () => {
  await add(grace);
  done(await updateTask(ada, { taskId: task.id, assign: [grace.id] }));
  const byGrace = await replan(grace, { duration: 4 });
  const noSuchChange = { ok: false, reason: "There is no such change of yours that can be undone." };
  expect(await undoChange(ada, { entryId: byGrace })).toEqual(noSuchChange);
  done(await updateTask(ada, { taskId: task.id, unassign: [grace.id] }));
  expect(await undoChange(grace, { entryId: byGrace })).toEqual({
    ok: false,
    reason: "Only the Lead and whoever a task is assigned to can change it.",
  });

  const renamed = await entryOf(updateTask(ada, { taskId: task.id, title: "Book a bigger hall", duration: 5 }));
  const noted = await entryOf(postNote(ada, { taskId: task.id, text: "Bigger" }));
  for (const entryId of [renamed, noted]) expect(await undoChange(ada, { entryId })).toEqual(noSuchChange);
  expect(await undoChange(ada, { entryId: "the last one" })).toEqual(noSuchChange);
  expect(await readTask()).toMatchObject({ title: "Book a bigger hall", duration: 5 });
});

test("adding, changing and removing a link can each be undone, once", async () => {
  const poster = await addTask("Print the posters");
  const ends = { predecessor: task.id, successor: poster.id };
  const readLinks = async () =>
    (await listDependencies(ada, project.id)).map(({ predecessor, successor, type, delay }) => ({ predecessor, successor, type, delay }));
  const changedSince = { ok: false, reason: "The link has changed again since, so that can't be undone any more." };

  const added = await entryOf(addDependency(ada, { ...ends, delay: 2 }));
  done(await undoChange(ada, { entryId: added }));
  expect(await readLinks()).toEqual([]);
  expect(await undoChange(ada, { entryId: added })).toEqual(changedSince);

  const link = done(await addDependency(ada, { ...ends, delay: 2 }));
  const changed = await entryOf(updateDependency(ada, { dependencyId: link.id, type: "Start to Start", delay: -1 }));
  done(await undoChange(ada, { entryId: changed }));
  expect(await readLinks()).toEqual([{ ...ends, type: "Finish to Start", delay: 2 }]);

  const removed = await entryOf(removeDependency(ada, { dependencyId: link.id }));
  done(await undoChange(ada, { entryId: removed }));
  expect(await readLinks()).toEqual([{ ...ends, type: "Finish to Start", delay: 2 }]);
  expect(await undoChange(ada, { entryId: removed })).toEqual(changedSince);
  expect((await readWords(poster)).slice(-2)).toEqual([
    'removed the link to "Book the hall"',
    'linked it to "Book the hall" (Finish to Start, 2 days later)',
  ]);
});

test("undoing a removed link keeps the rules for links, and undoing any link settles the milestones", async () => {
  const poster = await addTask("Print the posters");
  const link = await linkTasks(task, poster);
  const removed = await entryOf(removeDependency(ada, { dependencyId: link.id }));
  const back = await linkTasks(poster, task);
  expect(await undoChange(ada, { entryId: removed })).toEqual({
    ok: false,
    reason: "These two tasks are already linked. Change that link instead.",
  });
  done(await removeDependency(ada, { dependencyId: back.id }));
  const lights = await addTask("Hang the lights");
  await linkTasks(poster, lights);
  await linkTasks(lights, task);
  expect(await undoChange(ada, { entryId: removed })).toMatchObject({ ok: false, reason: expect.stringContaining("close a loop") });

  const milestone = await addMilestone();
  const food = await addTask("Order the food");
  await linkTasks(food, milestone);
  await move(food, "Completed");
  expect(await readStatus(milestone)).toBe("Completed");
  const added = await entryOf(addDependency(ada, { predecessor: poster.id, successor: milestone.id }));
  expect(await readStatus(milestone)).toBe("Not Started");
  done(await undoChange(ada, { entryId: added }));
  expect(await readStatus(milestone)).toBe("Completed");
});

test("a link can't be put back once someone else has changed the task that waits, or by someone who no longer leads", async () => {
  await add(grace);
  const poster = await addTask("Print the posters");
  done(await updateTask(ada, { taskId: poster.id, assign: [grace.id] }));
  const first = await entryOf(addDependency(ada, { predecessor: task.id, successor: poster.id }));
  done(await updateTask(grace, { taskId: poster.id, duration: 2 }));
  const reason = "Grace Hopper has changed this task since, so that can't be undone any more.";
  expect(await undoChange(ada, { entryId: first })).toEqual({ ok: false, reason });

  const lights = await addTask("Hang the lights");
  const second = await entryOf(addDependency(ada, { predecessor: task.id, successor: lights.id }));
  done(await changeRole(ada, { projectId: project.id, memberId: grace.id, role: "Lead" }));
  expect(await undoChange(ada, { entryId: second })).toMatchObject({ ok: false, reason: expect.stringContaining("Only the project's Lead") });
  expect(await listDependencies(ada, project.id)).toHaveLength(2);
});
