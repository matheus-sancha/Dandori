"use client";

import Link from "next/link";
import { useState, type CSSProperties, type ReactNode } from "react";
import { nameGitHubItem, writeGitHubAddress } from "@/github-address";
import type { AgentWork, Person, TeamWork } from "@/model";
import { describeAge } from "@/ui/day";
import { describeMissingRepos } from "@/ui/github-words";
import { githubPause, useLatest } from "../../use-latest";
import { isWorking } from "../workbench";
import { chooseColours, type TeamColour } from "./colours";
import styles from "./office.module.css";
import { Picture } from "./picture";
import type { OfficeState } from "./scene";
import { findLead, findTrouble, giveRooms, listTeams, type Team } from "./teams";

type OfficeProps = {
  agents: AgentWork[];
  /** The person who is looking. */
  viewer: Pick<Person, "id" | "name">;
  /** In how many repos their own team builds. */
  teamRepoCount: number;
  /** What is said above the office. */
  children: ReactNode;
};

/** With more rooms than this they get small, and there is no place for the names of everyone in them. */
const mostWithNames = 4;
const nothing: TeamWork = { items: [], waiting: [], missing: [], isIncomplete: false };
const inColour = (colour: TeamColour) => ({ "--team": `var(--office-${colour})` }) as CSSProperties;
const onlyNumber = (name: string) => name.slice(name.indexOf("#"));

/**
 * The teams at work, each in a room of an office. Who has nothing to do is in the lounge, the Lead goes to the team that
 * needs attention, and what waits for the viewer is on their desk.
 */
export function Office({ agents, viewer, teamRepoCount, children }: OfficeProps) {
  const { latest, isBehind } = useLatest<TeamWork | null>("/agents/team", null, githubPause);
  const isLooking = teamRepoCount > 0 && latest === null && !isBehind;
  const work = latest ?? nothing;

  const teams = listTeams(agents, viewer.id, work.items, isWorking);
  const places = [...teams.map(({ place }) => place), ...work.waiting.map(({ repo }) => repo.split("/")[1]!)];
  // A team keeps its room and its colour for as long as it is here.
  const [kept, setKept] = useState<{ rooms: (string | null)[]; colours: Record<string, TeamColour> }>({ rooms: [], colours: {} });
  const now = { rooms: giveRooms(kept.rooms, teams), colours: chooseColours(kept.colours, places) };
  if (!isLooking && JSON.stringify(now) !== JSON.stringify(kept)) setKept(now);

  const rooms = now.rooms.map((id) => teams.find((team) => team.id === id) ?? null);
  const outside = teams.filter(({ id }) => !now.rooms.includes(id));
  const lead = findLead(agents, viewer.id);
  const trouble = findTrouble(rooms.filter((team) => team !== null));
  const busy = new Set(teams.flatMap(({ maker, reviewers }) => [maker, ...reviewers]).map(({ id }) => id));
  const lounge = agents.map(({ agent }) => agent).filter(({ id }) => id !== lead?.id && !busy.has(id));
  const colourOf = (place: string) => now.colours[place]!;
  const waiting = work.waiting.map((item) => ({ ...item, id: nameGitHubItem(item), colour: colourOf(item.repo.split("/")[1]!) }));

  const state: OfficeState = {
    rooms: rooms.map((team) => team && { ...team, colour: colourOf(team.place), isBlocked: team.trouble === "blocked" }),
    lounge,
    lead: lead && { figure: lead, room: trouble && now.rooms.indexOf(trouble.id) },
    onOwnDesk: waiting,
  };
  const named = [
    ...rooms.flatMap((team) => (team ? [team.maker, ...team.reviewers].map(({ id, name }) => ({ mark: `${team.id}/${id}`, name })) : [])),
    ...lounge.map(({ id, name }) => ({ mark: `lounge/${id}`, name })),
  ];
  return (
    <section className={styles.office} aria-label="Office">
      <div className={styles.words}>
        {children}
        <p role="status">{isLooking ? "Looking at GitHub…" : isBehind || work.isIncomplete ? "GitHub can’t be read completely, so a team can be missing. Dandori tries again by itself." : ""}</p>
        {work.missing.length > 0 && <p>{describeMissingRepos(work.missing)}</p>}
        {teamRepoCount === 0 && (
          <p>
            To also see what your team builds on GitHub, choose its repos in <Link href="/settings">Settings</Link>.
          </p>
        )}
        {outside.length > 0 && <p>Also at work, without a room: {new Intl.ListFormat("en-GB").format(outside.map(({ place, title }) => `${title} (${place})`))}.</p>}
      </div>
      {!isLooking && (
        <Picture state={state} viewer={viewer.name}>
          <ul className={styles.rooms} aria-label="Teams at work" data-small={rooms.length > mostWithNames || undefined}>
            {rooms.map((team, index) =>
              team ? (
                <li key={index} data-mark={`room ${index}`} style={inColour(colourOf(team.place))}>
                  <Room team={team} />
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
                <strong>{lead.name}</strong> {trouble ? `With ${trouble.place}: ${trouble.trouble}` : describeWatch(teams.length)}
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
            {rooms.map((team) => team?.paper && <span key={team.paper} data-mark={`paper ${team.paper}`}>{onlyNumber(team.paper)}</span>)}
          </div>
        </Picture>
      )}
    </section>
  );
}

const describeWatch = (count: number) => (count === 0 ? "No team at work" : count === 1 ? "Watches over 1 team" : `Watches over ${count} teams`);

/** What a team is doing, on the wall of its room. */
function Room({ team }: { team: Team }) {
  const { place, title, state, trouble, href, isOnGitHub, age, maker, reviewers } = team;
  const words = (
    <>
      <strong>{place}</strong>
      {age !== null && <small>Started {describeAge(age).toLowerCase()}</small>}
      <span className={styles.title}>{title}</span>
      <span className={styles.state} data-trouble={trouble ?? undefined}>
        {state}
      </span>
      <span className={styles.who}>{new Intl.ListFormat("en-GB").format([maker, ...reviewers].map(({ name }) => name))}</span>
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
