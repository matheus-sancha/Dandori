import type { Figure, Room, Work } from "./rooms";

/** Someone at a place in the office. An agent that works in two rooms is there twice. */
export type Attendee = {
  /** The name of the place, as the picture knows it too. */
  mark: string;
  figure: Figure;
  /** The project they work on, or null for who is in none. */
  room: Room | null;
  /** What makes something that they make need attention. */
  trouble: Work["trouble"];
};

const isSame = (one: Attendee, mark: string) => mark.endsWith(`/${one.figure.id}`);

export function listAttendees(rooms: (Room | null)[], lounge: Figure[], lead: Figure | null): Attendee[] {
  return [
    ...rooms.filter((room) => room !== null).flatMap((room) =>
      room.people.map((figure) => {
        // The works of a room are sorted, so that the worst is first.
        const trouble = room.works.find((work) => work.maker.id === figure.id)?.trouble ?? null;
        return { mark: `${room.id}/${figure.id}`, figure, room, trouble };
      }),
    ),
    ...lounge.map((figure) => ({ mark: `lounge/${figure.id}`, figure, room: null, trouble: null })),
    ...(lead ? [{ mark: "lead", figure: lead, room: null, trouble: null }] : []),
  ];
}

/**
 * Gives everyone a number that says how they look, which no one else with the same kind of work has. Who goes to another place
 * keeps it. Otherwise it goes by the place among all agents of that kind, so that it is the same on another day.
 */
export function chooseLooks(before: Record<string, number>, attendees: Attendee[], agents: Figure[]): Record<string, number> {
  const looks: Record<string, number> = {};
  for (const attendee of attendees) if (before[attendee.mark] !== undefined) looks[attendee.mark] = before[attendee.mark]!;
  for (const attendee of attendees) {
    const { mark, figure } = attendee;
    if (looks[mark] !== undefined) continue;
    const alike = agents.filter(({ icon }) => icon === figure.icon);
    const taken = attendees.filter((other) => other.figure.icon === figure.icon && other.mark !== "lead").map((other) => looks[other.mark]);
    const left = Object.entries(before).filter(([old]) => isSame(attendee, old) && looks[old] === undefined).map(([, look]) => look);
    const own = alike.findIndex(({ id }) => id === figure.id);
    const others = attendees.map((_, index) => alike.length + index);
    looks[mark] = [...left, ...(own >= 0 ? [own] : []), ...others].find((look) => !taken.includes(look))!;
  }
  return looks;
}

/** Who was clicked, also when they are somewhere else by now. */
export const findChosen = (attendees: Attendee[], mark: string | null): Attendee | null =>
  mark === null ? null : (attendees.find((attendee) => attendee.mark === mark) ?? attendees.find((attendee) => isSame(attendee, mark)) ?? null);
