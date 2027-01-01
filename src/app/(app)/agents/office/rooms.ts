import { nameGitHubItem, writeGitHubAddress } from "@/github-address";
import type { AgentIcon, AgentWork, Project, TeamWork } from "@/model";
import { writeViewAddress } from "../../projects/[projectId]/task-address";

/* Works out who sits where in the office, from what agents report and from what the viewer's team claimed on GitHub. */

/** Someone in the office. One who isn't an agent in Dandori has the name of its role as its id. */
export type Figure = { id: string; name: string; icon: AgentIcon };

/** What the screen on the wall of a room shows. */
export type Screen = "build" | "design" | "review" | "read" | "plan";

/** One thing that is being worked on. */
export type Work = {
  id: string;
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
  maker: Figure;
  /** Who looks at it now, while there is a review. */
  reviewers: Figure[];
  /** The name of its pull request, once there is one. */
  paper: string | null;
};

/** A project that is being worked on now. */
export type Room = {
  /** The id of the project, or the repo when that is in none of the viewer's projects. */
  id: string;
  name: string;
  /** What needs attention comes first. There is always one. */
  works: [Work, ...Work[]];
  /** Everyone who works on it, each once. The one who makes the first work comes first. */
  people: Figure[];
};

/** Who does a step on GitHub. All agents work there under one account, so that only their names in Dandori say what they do. */
const roles = {
  Design: { named: /design/i, otherwise: { id: "Designer", name: "Designer", icon: "Writer" } },
  Build: { named: /engineer|build|develop/i, otherwise: { id: "Engineer", name: "Engineer", icon: "Engineer" } },
  Review: { named: /review/i, otherwise: { id: "Reviewer", name: "Reviewer", icon: "Reviewer" } },
} satisfies Record<TeamWork["items"][number]["step"], { named: RegExp; otherwise: Figure }>;
/** Whether someone designs, for which there is no icon of its own. */
export const isDesigner = ({ name }: Figure) => roles.Design.named.test(name);
/** Whether someone looks after security, for which there is none either. */
export const isGuard = ({ name }: Figure) => /security/i.test(name);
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

type Place = Pick<Project, "id" | "name">;
/** The project that something on GitHub is for, or its repo when that is in none. */
export const placeOf = ({ repo, project }: Pick<TeamWork["items"][number], "repo" | "project">): Place => project ?? { id: repo.toLowerCase(), name: repo.split("/")[1]! };

/**
 * The projects that are being worked on: what the viewer's team claimed on GitHub, and what the agents are at work on in
 * Dandori, or blocked on. An agent that is in a room for something on GitHub has its task there as well, so that only counts
 * when it is blocked.
 */
export function listRooms(agents: AgentWork[], viewer: string, items: TeamWork["items"], isAtWork: (work: AgentWork) => boolean): Room[] {
  const own = agents.filter(({ agent }) => agent.owner.id === viewer).map(({ agent }): Figure => agent);
  const find = (step: keyof typeof roles, isMaker: boolean) => {
    const found = own.filter(({ name }) => roles[step].named.test(name) && !(isMaker && roles.Review.named.test(name)));
    return found.length > 0 ? found : [roles[step].otherwise];
  };
  const places = new Map<string, { place: Place; works: Work[] }>();
  const add = (place: Place, work: Work) => {
    const { works } = places.get(place.id) ?? places.set(place.id, { place, works: [] }).get(place.id)!;
    works.push(work);
  };

  for (const item of items) {
    const isReview = item.step === "Review";
    const isSentBack = !isReview && item.round > 0;
    add(placeOf(item), {
      id: nameGitHubItem(item),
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
    });
  }

  const lead = findLead(agents, viewer);
  const onGitHub = new Set([...places].flatMap(([place, { works }]) => listPeople(works).map(({ id }) => `${place}/${id}`)));
  for (const work of agents) {
    const { agent } = work;
    if (agent.id === lead?.id) continue;
    const tasks = isAtWork(work) ? work.tasks : work.tasks.filter(({ isBlocked }) => isBlocked);
    for (const inProject of Map.groupBy(tasks, ({ project }) => project.id).values()) {
      // The blocked ones come first.
      const { id, title, project, isBlocked } = inProject[0]!;
      if (!isBlocked && onGitHub.has(`${project.id}/${agent.id}`)) continue;
      add(project, {
        id: `${project.id}/${agent.id}`,
        title,
        state: isBlocked ? "Blocked, waits for an answer" : inProject.length > 1 ? `At work, with ${inProject.length - 1} more On Going` : "At work",
        trouble: isBlocked ? "blocked" : null,
        href: writeViewAddress(`/projects/${project.id}/board`, { task: id, tab: "activity" }),
        isOnGitHub: false,
        age: null,
        screen: screens[agent.icon],
        maker: agent,
        reviewers: [],
        paper: null,
      });
    }
  }
  return [...places.values()].map(({ place, works }) => {
    const sorted = works.toSorted((a, b) => urgencies.indexOf(a.trouble) - urgencies.indexOf(b.trouble)) as Room["works"];
    return { ...place, works: sorted, people: listPeople(sorted) };
  });
}

/** Someone who is blocked can't go on without an answer, so that comes before what was sent back. */
const urgencies: Work["trouble"][] = ["blocked", "sent back", null];

/** Everyone who works on any of these, each once. Who makes something comes before those who review it. */
const listPeople = (works: Work[]): Figure[] => [
  ...new Map([...works.map(({ maker }) => maker), ...works.flatMap(({ reviewers }) => reviewers)].map((figure) => [figure.id, figure])).values(),
];

/** How many rooms there always are, and how many there is place for. */
export const fewestRooms = 3;
export const mostRooms = 8;

/**
 * Gives each project a room. One that has a room keeps it. When all rooms are taken, the office gets another one, which goes
 * away again when it is empty and the last one.
 */
export function giveRooms(before: (string | null)[], projects: { id: string }[]): (string | null)[] {
  const rooms = before.map((id) => (projects.some((project) => project.id === id) ? id : null));
  while (rooms.length < fewestRooms) rooms.push(null);
  for (const { id } of projects) {
    const free = rooms.indexOf(null);
    if (rooms.includes(id)) continue;
    if (free >= 0) rooms[free] = id;
    else if (rooms.length < mostRooms) rooms.push(id);
  }
  while (rooms.length > fewestRooms && rooms.at(-1) === null) rooms.pop();
  return rooms;
}

/** Which room the Lead goes to: the one with the most urgent trouble. None means that all is well. */
export const findTrouble = (rooms: Room[]): Room | null =>
  rooms.filter(({ works: [first] }) => first.trouble).sort((a, b) => urgencies.indexOf(a.works[0].trouble) - urgencies.indexOf(b.works[0].trouble))[0] ?? null;
