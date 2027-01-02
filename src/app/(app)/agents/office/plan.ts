/*
 * Where everything in the office is, in metres: x goes to the right, y up and z to the front. The rooms of the projects are
 * at the back, and the lounge, the Lead and the viewer are in front of them. After three rooms the office gets wider for a
 * fourth, and after those it gets an upper floor behind the first one.
 */

export type Point = { x: number; y: number; z: number };
const at = (x: number, y: number, z: number): Point => ({ x, y, z });

/** How wide and how deep the room of a project is. */
export const room = { width: 8, depth: 7 };
const inARow = 4;
/** How high the walls are, and how much higher the upper floor is. */
export const wallHeight = 2.9;
export const floorHeight = 3.2;
/** How deep a row of rooms is together with the aisle in front of it. */
export const rowDepth = 8.7;
/** Where the building ends in front. */
export const front = 14.2;
/** How wide the stairs beside it are. */
export const stairs = 1.9;
/** Where the parts at the front begin and end. */
export const lounge = { from: 0, to: 10.6 };
export const leadsPlace = { from: 10.6, to: 15.6 };
export const ownOffice = { from: 15.6, to: 24 };

export const countColumns = (rooms: number) => (rooms > 3 ? inARow : 3);
export const countFloors = (rooms: number) => Math.ceil(rooms / inARow);
export const widthOf = (rooms: number) => countColumns(rooms) * room.width;

/** The corner at the back and the left of a room. Everything in it is placed from there. */
export function cornerOf(index: number): Point {
  const floor = Math.floor(index / inARow);
  return at((index % inARow) * room.width, floor * floorHeight, -floor * rowDepth);
}

/** Where the desk and the table are within a room, and the desks in front. */
export const desk = { x: 2.1, z: 3.55 };
export const table = { x: 5.75, z: 4.2 };
export const leadsDesk = { x: 13.1, z: 11.95 };
export const ownDesk = { x: 19.9, z: 12.1 };
/** How high the top of a desk or a table is. */
export const deskHeight = 0.97;

/** What someone does where they are. */
export type Pose = "sit" | "type" | "stand" | "check" | "walk" | "play" | "rally";
/** Where someone is, which way they look and what they do. They look to the front at 0. */
export type Place = Point & { turn: number; pose: Pose; room: number | null };

const inRoom = (index: number, x: number, z: number): Point => {
  const corner = cornerOf(index);
  return at(corner.x + x, corner.y, corner.z + z);
};

export const atDesk = (index: number, isWaiting: boolean): Place => ({ ...inRoom(index, desk.x, 2.62), turn: 0, pose: isWaiting ? "sit" : "type", room: index });

const aroundTable = [[4.55, 3.2, 0.3], [5.75, 2.75, 0], [6.95, 3.2, -0.3], [7.25, 4.5, -1.4]] as const;
export const mostAtTable = aroundTable.length;
/** The place of one of those at the table, who leave the one in the middle free when they are two. */
export function atTable(index: number, which: number, of: number): Place {
  const [x, z, turn] = aroundTable[of === 1 ? 1 : of === 2 ? which * 2 : which]!;
  return { ...inRoom(index, x, z), turn, pose: "check", room: index };
}

/** Where the Lead stands in a room, looking at who sits at the desk. */
export const besideDesk = (index: number): Place => ({ ...inRoom(index, 3.95, 4.95), turn: -2.5, pose: "check", room: index });
export const atLeadsDesk: Place = { ...at(leadsDesk.x, 0, 12.95), turn: Math.PI, pose: "check", room: null };
export const atOwnDesk: Place = { ...at(ownDesk.x, 0, 10.95), turn: 0, pose: "type", room: null };

/** Where the games in the lounge are: the television at the wall, with a sofa that is turned to it, and the ping-pong table. */
export const television = { z: 12.5 };
export const gameSofa = { x: 3.3, z: 11.1, turn: -1.05 };
export const pingPong = { x: 7.8, z: 12.35, long: 2.9, wide: 1.5, high: 0.64 };

/** Someone on the sofa at the television, at the one side or the other. */
const onGameSofa = (side: number): Place => ({
  ...at(gameSofa.x + Math.cos(gameSofa.turn) * side * 0.82, 0, gameSofa.z - Math.sin(gameSofa.turn) * side * 0.82), turn: gameSofa.turn, pose: "play", room: null,
});
/** Someone at the ping-pong table, at the left or the right of it. Their bat is in front of them, so they stand a bit to the back. */
const atPingPong = (side: number): Place => ({ ...at(pingPong.x + side * (pingPong.long / 2 + 0.62), 0, pingPong.z - 0.5), turn: (-side * Math.PI) / 2, pose: "rally", room: null });
const resting = (x: number): Place => ({ ...at(x, 0, 9.65), turn: 0, pose: "sit", room: null });
/** Ping-pong takes two, so who is alone plays on the television. */
const alone = [onGameSofa(-1)];
const together = [atPingPong(-1), atPingPong(1), onGameSofa(-1), onGameSofa(1), resting(6.8), resting(8.1), resting(9.4)];
/** The place of one of those in the lounge. Those who come after the seats are taken stand in a row at the front. */
export function inLounge(index: number, of: number): Place {
  return (of === 1 ? alone : together)[index] ?? { ...at(5.2 + ((index - together.length) % 5) * 1.1, 0, 13.7), turn: 0, pose: "stand", room: null };
}

/** Where everyone passes who goes from the front to a room. */
const lobby = at(10.3, 0, 7.9);

const isInLounge = ({ room, x }: Place) => room === null && x <= lounge.to;

/** The way from a place to the aisle that it is at. */
function wayOut(place: Place): Point[] {
  if (place.room !== null) return [inRoom(place.room, 3.95, place.pose === "check" && place.z - cornerOf(place.room).z > 4.5 ? 4.95 : 2.65), inRoom(place.room, 4, 6.3), inRoom(place.room, 4, 7.9)];
  if (!isInLounge(place)) return [at(place.x, 0, place.z), at(lobby.x, 0, place.z), lobby];
  // Between the sofa and the ping-pong table there is a way to the door, at which everyone in the lounge comes out.
  const door = [at(lobby.x, 0, 10.75), lobby];
  if (place.pose === "play") return [at(place.x - 0.8, 0, place.z + 0.45), at(2.6, 0, 13.5), at(4.9, 0, 13.3), at(4.9, 0, 10.75), ...door];
  if (place.pose === "stand") return [at(4.9, 0, place.z), at(4.9, 0, 10.75), ...door];
  return [at(place.x, 0, 10.75), ...door];
}

/** The way from one place to another, through the doors and over the stairs. */
export function findWay(from: Place, to: Place, rooms: number): Point[] {
  const out = wayOut(from);
  const inwards = wayOut(to).reverse();
  // Within the lounge nobody goes out of the door.
  if (isInLounge(from) && isInLounge(to)) return [...out.slice(0, -2), ...inwards.slice(2), at(to.x, to.y, to.z)];
  return [...overTheStairs(out, inwards, rooms), at(to.x, to.y, to.z)];
}

/** A way out to the aisle and a way in from there as one, with the stairs in between when they are on different floors. */
function overTheStairs(out: Point[], inwards: Point[], rooms: number): Point[] {
  const x = widthOf(rooms) + stairs / 2;
  const isUp = (point: Point) => point.y > 0;
  const steps = [at(x, 0, 7.9), at(x, floorHeight, 7.9 - rowDepth)];
  const between = isUp(out.at(-1)!) === isUp(inwards[0]!) ? [] : isUp(inwards[0]!) ? steps : steps.toReversed();
  return [...out, ...between, ...inwards];
}

/** Where a dog has a rest, which way it looks, what it does there and how it gets there from the aisle. */
export type Spot = Point & { name: string; turn: number; rest: "sit" | "lie"; way: Point[] };

/** The dogs of the office, and the spot of each at first. */
export const dogHomes = { Brigitte: "at the viewer's desk", Thor: "at the television" };
export type DogName = keyof typeof dogHomes;

/** Every place in an office with this many rooms where a dog can have a rest. They are out of the way of those at work. */
export function listSpots(rooms: number): Spot[] {
  const spot = (name: string, turn: number, rest: Spot["rest"], ...way: Point[]): Spot => ({ ...way.at(-1)!, name, turn, rest, way });
  const lane = 7.55;
  const isWide = widthOf(rooms) > ownOffice.to;
  return [
    spot("at the viewer's desk", 0.5, "sit", at(19.4, 0, lane), at(19.4, 0, 9.5), at(17.25, 0, 10), at(17.25, 0, 13.7), at(20.4, 0, 13.66)),
    spot("beside the viewer", 0.1, "sit", at(19.4, 0, lane), at(19.4, 0, 9.5), at(22.5, 0, 10.1), at(22.6, 0, 11.1)),
    spot("at the television", -0.9, "lie", at(10.3, 0, lane), at(10.3, 0, 10.75), at(4.9, 0, 10.75), at(4.9, 0, 13.3), at(2.1, 0, 13.3)),
    spot("at the ping-pong table", -2.6, "sit", at(10.6, 0, lane), at(10.6, 0, 13.65), at(7.8, 0, 13.7)),
    spot("behind the Lead", 1.3, "lie", at(10.75, 0, lane), at(10.75, 0, 13.6), at(12.6, 0, 13.7)),
    ...(isWide ? [spot("at the bar", -0.4, "sit", at(24.9, 0, lane), at(24.9, 0, 12), at(27.6, 0, 12.6))] : []),
    ...Array.from({ length: rooms }, (_, index) => [
      spot(`at the desk in room ${index}`, 0.3, "sit", inRoom(index, 4, lane), inRoom(index, 4, 5.9), inRoom(index, 1.9, 5.6)),
      spot(`at the table in room ${index}`, -1.1, "lie", inRoom(index, 4, lane), inRoom(index, 4, 6.15), inRoom(index, 6.6, 6.15)),
    ]).flat(),
  ];
}

/** The way from one spot to another. */
export const findWayBetween = (from: Spot, to: Spot, rooms: number): Point[] => overTheStairs(from.way.toReversed(), to.way, rooms);

/** Where a pull request lies: on the desk of who makes it, on the table or on the viewer's desk. */
export const paperOnDesk = (index: number): Point => ({ ...inRoom(index, 2.95, 3.4), y: cornerOf(index).y + deskHeight + 0.03 });
export const paperOnTable = (index: number): Point => ({ ...inRoom(index, table.x, table.z + 0.05), y: cornerOf(index).y + deskHeight + 0.03 });
export const paperOnOwnDesk = (index: number): Point => at(18.35 + (index % 4) * 1.02, deskHeight + 0.06 + Math.floor(index / 4) * 0.05, 12.75);

/** The corners of the whole, which the picture has to show. */
export function outline(rooms: number): Point[] {
  const right = widthOf(rooms) + (countFloors(rooms) > 1 ? stairs : 0.3);
  const upper = countFloors(rooms) - 1;
  const top = at(0, upper * floorHeight + wallHeight, -upper * rowDepth);
  return [at(-0.3, 0, front), at(right, 0, front), at(-0.3, 0, 0), at(right, 0, 0), { ...top, x: -0.3 }, { ...top, x: right }];
}
