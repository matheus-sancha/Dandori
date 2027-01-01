"use client";

import Link from "next/link";
import { useState, type CSSProperties, type ReactNode } from "react";
import { nameGitHubItem, writeGitHubAddress } from "@/github-address";
import type { AgentWork, Person, TeamWork } from "@/model";
import { describeAge } from "@/ui/day";
import { describeMissingRepos } from "@/ui/github-words";
import { githubPause, useLatest } from "../../use-latest";
import { isWorking } from "../workbench";
import { chooseColours, type RoomColour } from "./colours";
import styles from "./office.module.css";
import { Picture } from "./picture";
import { findLead, findTrouble, giveRooms, listRooms, placeOf, type Room, type Work } from "./rooms";
import type { OfficeState } from "./scene";

type OfficeProps = {
  agents: AgentWork[];
  /** The person who is looking. */
  viewer: Pick<Person, "id" | "name">;
  /** In how many repos Dandori looks for what their own team builds. */
  teamRepoCount: number;
  /** What is said above the office. */
  children: ReactNode;
};

/** With more rooms than this they get small, and there is no place for the names of everyone in them. */
const mostWithNames = 4;
const nothing: TeamWork = { items: [], waiting: [], missing: [], isIncomplete: false };
const inColour = (colour: RoomColour) => ({ "--room": `var(--office-${colour})` }) as CSSProperties;
const onlyNumber = (name: string) => name.slice(name.indexOf("#"));

/**
 * The projects that are being worked on, each in a room of an office with who works on it. Who has nothing to do is in the
 * lounge, the Lead goes to the room that needs attention, and what waits for the viewer is on their desk.
 */
export function Office({ agents, viewer, teamRepoCount, children }: OfficeProps) {
  const { latest, isBehind } = useLatest<TeamWork | null>("/agents/team", null, githubPause);
  const isLooking = teamRepoCount > 0 && latest === null && !isBehind;
  const work = latest ?? nothing;

  const projects = listRooms(agents, viewer.id, work.items, isWorking);
  const places = [...projects, ...work.waiting.map(placeOf)].map(({ id }) => id);
  // A project keeps its room and its colour for as long as someone works on it.
  const [kept, setKept] = useState<{ rooms: (string | null)[]; colours: Record<string, RoomColour> }>({ rooms: [], colours: {} });
  const now = { rooms: giveRooms(kept.rooms, projects), colours: chooseColours(kept.colours, places) };
  if (!isLooking && JSON.stringify(now) !== JSON.stringify(kept)) setKept(now);

  const rooms = now.rooms.map((id) => projects.find((project) => project.id === id) ?? null);
  const outside = projects.filter(({ id }) => !now.rooms.includes(id));
  const lead = findLead(agents, viewer.id);
  const trouble = findTrouble(rooms.filter((room) => room !== null));
  const busy = new Set(projects.flatMap(({ people }) => people).map(({ id }) => id));
  const lounge = agents.map(({ agent }) => agent).filter(({ id }) => id !== lead?.id && !busy.has(id));
  const colourOf = (id: string) => now.colours[id]!;
  const waiting = work.waiting.map((item) => ({ ...item, id: nameGitHubItem(item), colour: colourOf(placeOf(item).id) }));

  const state: OfficeState = {
    rooms: rooms.map((room) => room && furnish(room, colourOf(room.id))),
    lounge,
    lead: lead && { figure: lead, room: trouble && now.rooms.indexOf(trouble.id) },
    onOwnDesk: waiting,
  };
  const named = [
    ...rooms.flatMap((room) => (room ? room.people.map(({ id, name }) => ({ mark: `${room.id}/${id}`, name })) : [])),
    ...lounge.map(({ id, name }) => ({ mark: `lounge/${id}`, name })),
  ];
  return (
    <section className={styles.office} aria-label="Office">
      <div className={styles.words}>
        {children}
        <p role="status">{isLooking ? "Looking at GitHub…" : isBehind || work.isIncomplete ? "GitHub can’t be read completely, so something can be missing. Dandori tries again by itself." : ""}</p>
        {work.missing.length > 0 && <p>{describeMissingRepos(work.missing)}</p>}
        {teamRepoCount === 0 && (
          <p>
            To also see what your agents build on GitHub, add the repos of a project in its Settings, or others in <Link href="/settings">your own Settings</Link>.
          </p>
        )}
        {outside.length > 0 && <p>Also being worked on, without a room: {new Intl.ListFormat("en-GB").format(outside.map(({ name, works }) => `${name} (${works.map(({ title }) => title).join(", ")})`))}.</p>}
      </div>
      {!isLooking && (
        <Picture state={state} viewer={viewer.name}>
          <ul className={styles.rooms} aria-label="Projects at work" data-small={rooms.length > mostWithNames || undefined}>
            {rooms.map((room, index) =>
              room ? (
                <li key={index} data-mark={`room ${index}`} style={inColour(colourOf(room.id))}>
                  <Wall room={room} />
                </li>
              ) : (
                <li key={index} data-mark={`room ${index}`} className={styles.free} aria-hidden="true">
                  Free room
                </li>
              ),
            )}
          </ul>
          <div className={styles.place} data-mark="lead's desk">
            {lead ? (
              <p>
                <strong>{lead.name}</strong> {trouble ? `With ${trouble.name}: ${trouble.works[0].trouble}` : describeWatch(projects.length)}
              </p>
            ) : (
              <p>Nobody leads the team</p>
            )}
          </div>
          <div className={styles.place} data-mark="lounge">
            <p>
              <strong>Lounge</strong> {lounge.length > 0 ? `${lounge.length} without work` : "Everyone is at work"}
            </p>
          </div>
          <div className={styles.place} data-mark="own office">
            <p>
              <strong>Your office</strong> {waiting.length > 0 ? `${waiting.length} waiting for you` : "Nothing waits for you"}
            </p>
            {waiting.slice(0, 4).map((item) => (
              <a key={item.id} href={writeGitHubAddress(item)} target="_blank" rel="noreferrer" title={item.title} style={inColour(item.colour)}>
                {onlyNumber(item.id)}
                <span className={styles.more}> {item.title}</span>
              </a>
            ))}
          </div>
          <div className={styles.names} aria-hidden="true">
            {rooms.length <= mostWithNames && named.map(({ mark, name }) => <span key={mark} data-mark={mark}>{name}</span>)}
            {state.rooms.map((room) => room?.paper && <span key={room.paper.id} data-mark={`paper ${room.paper.id}`}>{onlyNumber(room.paper.id)}</span>)}
          </div>
        </Picture>
      )}
    </section>
  );
}

const describeWatch = (count: number) => (count === 0 ? "Nobody is at work" : count === 1 ? "Watches over 1 project" : `Watches over ${count} projects`);

/** What of a room is in the picture: the first thing that is worked on there, and everyone. */
function furnish({ id, works, people: [maker, ...others] }: Room, colour: RoomColour): NonNullable<OfficeState["rooms"][number]> {
  const shown = works.find(({ paper }) => paper);
  return {
    id,
    colour,
    screen: works[0].screen,
    maker: maker!,
    others,
    isWaiting: works.every((work) => work.maker.id !== maker!.id || work.trouble === "blocked" || work.reviewers.length > 0),
    paper: shown ? { id: shown.paper!, isReviewed: shown.reviewers.length > 0 } : null,
  };
}

/** What is being worked on in a project, on the wall of its room. */
function Wall({ room: { name, works, people } }: { room: Room }) {
  const [first, ...rest] = works;
  return (
    <div className={styles.wall}>
      <strong>{name}</strong>
      {rest.length > 0 && (
        <small className={styles.count} aria-hidden="true">
          +{rest.length} more
        </small>
      )}
      <WorkLink work={first} />
      {rest.length > 0 && (
        <ul className={styles.rest} aria-label={`Also in ${name}`}>
          {rest.map((work) => (
            <li key={work.id}>
              <WorkLink work={work} />
            </li>
          ))}
        </ul>
      )}
      <span className={styles.who}>{new Intl.ListFormat("en-GB").format(people.map(({ name }) => name))}</span>
    </div>
  );
}

function WorkLink({ work: { title, state, trouble, href, isOnGitHub, age } }: { work: Work }) {
  const words = (
    <>
      <span className={styles.title}>{title}</span>
      <span className={styles.state} data-trouble={trouble ?? undefined}>
        {state}
      </span>
      {age !== null && <small>Started {describeAge(age).toLowerCase()}</small>}
    </>
  );
  return isOnGitHub ? (
    <a href={href} target="_blank" rel="noreferrer">
      {words}
    </a>
  ) : (
    <Link href={href}>{words}</Link>
  );
}
