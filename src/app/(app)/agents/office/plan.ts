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
export type Pose = "sit" | "type" | "stand" | "check" | "walk";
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

const seats: [x: number, z: number, pose: Pose, turn: number][] = [
  [1.9, 10.5, "sit", 0], [3.2, 10.5, "sit", 0], [4.5, 10.5, "sit", 0], [6.6, 10.5, "sit", 0], [7.9, 10.5, "sit", 0], [9.2, 10.5, "sit", 0],
  [3.4, 12.7, "stand", 0.9], [7.6, 12.7, "stand", -0.9], [9.4, 12.4, "stand", 0],
];
/** A place in the lounge. Those who come after the seats are taken stand in a row in front of them. */
export function inLounge(index: number): Place {
  const [x, z, pose, turn] = seats[index] ?? [1.6 + ((index - seats.length) % 7) * 1.3, 13.5, "stand", 0];
  return { ...at(x, 0, z), turn, pose, room: null };
}

/** Where everyone passes who goes from the front to a room. */
const lobby = at(10.3, 0, 7.9);

/** The way from a place to the aisle that it is at. */
function wayOut(place: Place): Point[] {
  if (place.room !== null) return [inRoom(place.room, 3.95, place.pose === "check" && place.z - cornerOf(place.room).z > 4.5 ? 4.95 : 2.65), inRoom(place.room, 4, 6.3), inRoom(place.room, 4, 7.9)];
  // Those who sit step forward first, and then everyone goes round the table and the Lead's desk.
  const z = place.pose === "sit" ? 11.35 : place.z;
  return [at(place.x, 0, z), at(lobby.x, 0, z), lobby];
}

/** The way from one place to another, through the doors and over the stairs. */
export function findWay(from: Place, to: Place, rooms: number): Point[] {
  const out = wayOut(from);
  const inwards = wayOut(to).reverse();
  const x = widthOf(rooms) + stairs / 2;
  const isUp = (point: Point) => point.y > 0;
  const steps = [at(x, 0, 7.9), at(x, floorHeight, 7.9 - rowDepth)];
  const between = isUp(out.at(-1)!) === isUp(inwards[0]!) ? [] : isUp(inwards[0]!) ? steps : steps.toReversed();
  return [...out, ...between, ...inwards, at(to.x, to.y, to.z)];
}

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
