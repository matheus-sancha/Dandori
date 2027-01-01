import { nameGitHubItem, writeGitHubAddress } from "@/github-address";
import type { AgentIcon, AgentWork, TeamWork } from "@/model";
import { writeViewAddress } from "../../projects/[projectId]/task-address";

/* Works out who sits where in the office, from what agents report and from what the viewer's team claimed on GitHub. */

/** Someone in the office. One who isn't an agent in Dandori has the name of its role as its id. */
export type Figure = { id: string; name: string; icon: AgentIcon };

/** What the screen on the wall of a room shows. */
export type Screen = "build" | "design" | "review" | "read" | "plan";

/** Who works together on one thing now. */
export type Team = {
  id: string;
  /** The repo or the project that it is for. */
  place: string;
  title: string;
  /** How far it is, in a few words. */
  state: string;
  /** What makes it need attention: it waits for an answer, or the reviewers sent it back. */
  trouble: "blocked" | "sent back" | null;
  href: string;
  isOnGitHub: boolean;
  /** How many seconds ago it began, or null when that isn't known. */
  age: number | null;
  screen: Screen;
  /** Who sits at the desk. */
  maker: Figure;
  /** Who stands at the table, while there is a review. */
  reviewers: Figure[];
  /** The name of its pull request, once there is one. */
  paper: string | null;
};

/** Who does a step on GitHub. All agents work there under one account, so that only their names in Dandori say what they do. */
const roles = {
  Design: { named: /design/i, otherwise: { id: "Designer", name: "Designer", icon: "Writer" } },
  Build: { named: /engineer|build|develop/i, otherwise: { id: "Engineer", name: "Engineer", icon: "Engineer" } },
  Review: { named: /review/i, otherwise: { id: "Reviewer", name: "Reviewer", icon: "Reviewer" } },
} satisfies Record<TeamWork["items"][number]["step"], { named: RegExp; otherwise: Figure }>;
/** As many as there is place for at the table. */
const mostReviewers = 3;

const screens: Record<AgentIcon, Screen> = {
  Engineer: "build", Assistant: "build", Writer: "design", Reviewer: "review", Researcher: "read", Teacher: "read", Planner: "plan", Analyst: "plan",
};

/** The agent that watches over the others of the viewer: the one that they report to, or else the one that is called so. */
export function findLead(agents: AgentWork[], viewer: string): Figure | null {
  const own = agents.filter(({ agent }) => agent.owner.id === viewer);
  const top = own.find(({ agent, reportsTo }) => !reportsTo && own.some((other) => other.reportsTo === agent.id));
  return (top ?? own.find(({ agent }) => /\blead\b/i.test(agent.name)))?.agent ?? null;
}

/**
 * The teams at work: first those that claimed something on GitHub, and then every agent that isn't in one of them and is at
 * work on a task in Dandori, or blocked on one.
 */
export function listTeams(agents: AgentWork[], viewer: string, items: TeamWork["items"], isAtWork: (work: AgentWork) => boolean): Team[] {
  const own = agents.filter(({ agent }) => agent.owner.id === viewer).map(({ agent }): Figure => agent);
  const find = (step: keyof typeof roles, isMaker: boolean) => {
    const found = own.filter(({ name }) => roles[step].named.test(name) && !(isMaker && roles.Review.named.test(name)));
    return found.length > 0 ? found : [roles[step].otherwise];
  };
  const onGitHub = items.map((item): Team => {
    const isReview = item.step === "Review";
    const isSentBack = !isReview && item.round > 0;
    return {
      id: nameGitHubItem(item),
      place: item.repo.split("/")[1]!,
      title: item.title,
      state: isReview ? `Being reviewed, round ${item.round}` : isSentBack ? "Sent back, being fixed" : item.step === "Design" ? "Being designed" : "Being built",
      trouble: isSentBack ? "sent back" : null,
      href: writeGitHubAddress(item),
      isOnGitHub: true,
      age: item.age,
      screen: isReview ? "review" : item.step === "Design" ? "design" : "build",
      maker: find(item.isDesign ? "Design" : "Build", true)[0]!,
      reviewers: isReview ? find("Review", false).slice(0, mostReviewers) : [],
      paper: item.pull ? nameGitHubItem({ ...item, number: item.pull }) : null,
    };
  });
  const lead = findLead(agents, viewer);
  const isBlocked = ({ tasks }: AgentWork) => tasks.some(({ isBlocked }) => isBlocked);
  const seated = new Set(onGitHub.flatMap(({ maker, reviewers }) => [maker, ...reviewers]).map(({ id }) => id));
  const inDandori = agents
    .filter((work) => work.agent.id !== lead?.id && !seated.has(work.agent.id) && (isAtWork(work) || isBlocked(work)))
    .map(({ agent, tasks }): Team => {
      const blocked = tasks.find(({ isBlocked }) => isBlocked);
      const { id, title, project } = blocked ?? tasks[0]!;
      return {
        id: agent.id,
        place: project.name,
        title,
        state: blocked ? "Blocked, waits for an answer" : tasks.length > 1 ? `At work, with ${tasks.length - 1} more On Going` : "At work",
        trouble: blocked ? "blocked" : null,
        href: writeViewAddress(`/projects/${project.id}/board`, { task: id, tab: "activity" }),
        isOnGitHub: false,
        age: null,
        screen: screens[agent.icon],
        maker: agent,
        reviewers: [],
        paper: null,
      };
    });
  return [...onGitHub, ...inDandori];
}

/** How many rooms there always are, and how many there is place for. */
export const fewestRooms = 3;
export const mostRooms = 8;

/**
 * Gives each team a room. One that has a room keeps it. When all rooms are taken, the office gets another one, which goes
 * away again when it is empty and the last one.
 */
export function giveRooms(before: (string | null)[], teams: { id: string }[]): (string | null)[] {
  const rooms = before.map((id) => (teams.some((team) => team.id === id) ? id : null));
  while (rooms.length < fewestRooms) rooms.push(null);
  for (const { id } of teams) {
    const free = rooms.indexOf(null);
    if (rooms.includes(id)) continue;
    if (free >= 0) rooms[free] = id;
    else if (rooms.length < mostRooms) rooms.push(id);
  }
  while (rooms.length > fewestRooms && rooms.at(-1) === null) rooms.pop();
  return rooms;
}

/** Which team the Lead goes to: one that is blocked comes before one that was sent back. None means that all is well. */
export const findTrouble = (teams: Team[]): Team | null =>
  teams.find(({ trouble }) => trouble === "blocked") ?? teams.find(({ trouble }) => trouble === "sent back") ?? null;
