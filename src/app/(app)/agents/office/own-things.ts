import { Group } from "three";
import type { OfficeColours } from "./colours";
import type { Parts } from "./parts";
import { deskHeight, ownDesk, rowDepth } from "./plan";
import { createTools } from "./tools";

/* What makes the viewer's office their own: what they work with, and things for who likes music, cars and books. */

const spines = ["red", "yellow", "blue", "green", "purple", "trim", "orange"] as const;

/** Everything on the viewer's desk and around it, in its place. */
export function makeOwnThings(parts: Parts): Group {
  const { paint, box, tube, ball, put } = parts;
  const whole = new Group();
  const add = (thing: Group, x: number, y: number, z: number, turn = 0) => (put(whole, thing, x, y, z).rotation.y = turn);

  /** A screen on a foot, seen from behind by who looks into the office. */
  const makeScreen = () => {
    const screen = new Group();
    put(screen, box(0.5, 0.04, 0.34, paint("metal"), 0.02), 0, 0.02, 0);
    put(screen, box(0.1, 0.5, 0.06, paint("metal"), 0.02), 0, 0.26, 0.04);
    put(screen, box(1.3, 0.78, 0.07, paint("dark-screen"), 0.03), 0, 0.68, 0);
    put(screen, tube(0.08, 0.08, 0.02, paint("metal")), 0, 0.72, 0.04).rotation.x = Math.PI / 2;
    return screen;
  };
  /** Books beside each other, from 0 to the right. */
  const makeBooks = (count: number, first: number) => {
    const books = new Group();
    for (let book = 0; book < count; book++) {
      const high = 0.36 + ((book * 7 + first) % 4) * 0.035;
      put(books, box(0.13, high, 0.3, paint(spines[(book * 3 + first) % spines.length]!), 0.01), 0.07 + book * 0.145, high / 2, 0);
    }
    return books;
  };
  const makePile = () => {
    const pile = new Group();
    for (const [index, colour] of (["blue", "yellow", "red"] as const).entries()) {
      const book = put(pile, box(0.52, 0.09, 0.38, paint(colour), 0.01), 0, 0.045 + index * 0.09, 0);
      book.rotation.y = index * 0.25 - 0.2;
    }
    return pile;
  };
  /** A model of a sports car from the sixties, a metre long, that drives to the right. */
  const makeCar = (colour: keyof OfficeColours) => {
    const car = new Group();
    const shiny = paint(colour, { roughness: 0.3, metalness: 0.1 });
    put(car, box(1, 0.17, 0.44, shiny, 0.07), 0, 0.19, 0);
    put(car, box(0.42, 0.17, 0.37, paint("dark-screen", { roughness: 0.2 }), 0.07), -0.1, 0.32, 0);
    put(car, box(0.27, 0.03, 0.34, shiny, 0.014), -0.1, 0.405, 0);
    for (const side of [-0.06, 0.06]) put(car, box(0.34, 0.012, 0.05, paint("trim"), 0), 0.28, 0.277, side);
    for (const end of [-0.5, 0.5]) put(car, box(0.04, 0.05, 0.42, paint("metal", { metalness: 0.4, roughness: 0.4 }), 0.02), end, 0.14, 0);
    for (const side of [-0.15, 0.15]) put(car, ball(0.04, paint("lamp")), 0.485, 0.215, side);
    for (const along of [-0.3, 0.3]) {
      for (const side of [-0.2, 0.2]) {
        put(car, tube(0.11, 0.11, 0.09, paint("dark-screen"), 20), along, 0.11, side).rotation.x = Math.PI / 2;
        put(car, tube(0.055, 0.055, 0.1, paint("trim"), 12), along, 0.11, side).rotation.x = Math.PI / 2;
      }
    }
    return car;
  };
  const makeGuitar = () => {
    const guitar = new Group();
    const flat = (radius: number, deep: number, colour: keyof OfficeColours, x: number, y: number, z: number) => (put(guitar, tube(radius, radius, deep, paint(colour, { roughness: 0.4 })), x, y, z).rotation.x = Math.PI / 2);
    flat(0.37, 0.15, "dark-wood", 0, 0.45, 0);
    flat(0.28, 0.15, "dark-wood", 0, 0.92, 0);
    flat(0.34, 0.16, "orange", 0, 0.45, 0);
    flat(0.25, 0.16, "orange", 0, 0.92, 0);
    flat(0.12, 0.17, "dark-screen", 0, 0.72, 0);
    put(guitar, box(0.3, 0.05, 0.03, paint("dark-wood"), 0.01), 0, 0.36, 0.09);
    put(guitar, box(0.09, 0.98, 0.06, paint("dark-wood"), 0.01), 0, 1.3, 0.07);
    put(guitar, box(0.16, 0.25, 0.05, paint("dark-wood"), 0.02), 0, 1.88, 0.06);
    for (const side of [-0.1, 0.1]) for (const high of [1.81, 1.89, 1.97]) put(guitar, ball(0.025, paint("trim")), side, high, 0.06);
    guitar.rotation.x = -0.16;
    const stand = new Group();
    put(stand, guitar, 0, 0.12, 0);
    for (const side of [-1, 1]) put(stand, tube(0.025, 0.025, 0.6, paint("metal"), 8), side * 0.2, 0.2, 0.05).rotation.z = side * 0.5;
    put(stand, tube(0.025, 0.025, 0.95, paint("metal"), 8), 0, 0.42, -0.28).rotation.x = 0.35;
    return stand;
  };
  /** A record player between two speakers, on a case full of records. */
  const makeRecordPlayer = () => {
    const player = new Group();
    for (const side of [-1, 1]) put(player, box(0.07, 0.7, 0.7, paint("dark-wood"), 0.01), side * 1.05, 0.35, 0);
    for (const high of [0.06, 0.7]) put(player, box(2.17, 0.07, 0.72, paint("dark-wood"), 0.01), 0, high, 0);
    for (let record = 0; record < 24; record++) {
      put(player, box(0.055, 0.5, 0.5, paint(spines[(record * 5) % spines.length]!), 0), -0.95 + record * 0.0825, 0.35, 0.06);
    }
    put(player, box(0.95, 0.12, 0.62, paint("trim"), 0.03), 0, 0.8, 0);
    put(player, tube(0.27, 0.27, 0.03, paint("dark-screen", { roughness: 0.3 }), 40), -0.1, 0.875, 0);
    put(player, tube(0.09, 0.09, 0.035, paint("red")), -0.1, 0.875, 0);
    put(player, box(0.03, 0.03, 0.4, paint("metal"), 0.01), 0.3, 0.91, 0.02).rotation.y = -0.45;
    put(player, tube(0.05, 0.05, 0.06, paint("metal")), 0.36, 0.89, -0.18);
    for (const side of [-1, 1]) {
      put(player, box(0.4, 0.66, 0.4, paint("dark-screen"), 0.03), side * 0.8, 1.07, 0);
      for (const [high, radius] of [[0.97, 0.14], [1.25, 0.075]] as const) {
        put(player, tube(radius, radius, 0.03, paint("metal")), side * 0.8, high, 0.2).rotation.x = Math.PI / 2;
        put(player, tube(radius * 0.45, radius * 0.45, 0.04, paint("dark-screen")), side * 0.8, high, 0.205).rotation.x = Math.PI / 2;
      }
    }
    return player;
  };
  /** A bookcase with two models of cars on it. */
  const makeBookcase = () => {
    const bookcase = new Group();
    put(bookcase, box(2.5, 1.2, 0.05, paint("dark-wood"), 0), 0, 0.6, -0.2);
    for (const side of [-1, 1]) put(bookcase, box(0.07, 1.2, 0.46, paint("dark-wood"), 0.01), side * 1.24, 0.6, 0);
    for (const high of [0.06, 0.62, 1.2]) put(bookcase, box(2.55, 0.07, 0.48, paint("dark-wood"), 0.01), 0, high, 0);
    put(bookcase, makeBooks(16, 0), -1.18, 0.1, 0.04);
    put(bookcase, makeBooks(11, 3), -1.18, 0.66, 0.04);
    put(bookcase, makePile(), 0.85, 0.66, 0.02);
    put(bookcase, makeCar("blue"), -0.62, 1.235, 0);
    put(bookcase, makeCar("yellow"), 0.62, 1.235, 0);
    return bookcase;
  };
  const makeShowcase = () => {
    const showcase = new Group();
    put(showcase, box(1.5, 0.55, 0.85, paint("trim"), 0.04), 0, 0.28, 0);
    const car = put(showcase, makeCar("red"), 0, 0.56, 0);
    car.scale.setScalar(1.3);
    return showcase;
  };

  add(createTools(parts).makeLaptop(), ownDesk.x, deskHeight, ownDesk.z - 0.3);
  add(makeScreen(), ownDesk.x - 1.3, deskHeight, ownDesk.z - 0.35, -0.5);
  add(makePile(), ownDesk.x + 1.05, deskHeight, ownDesk.z - 0.35);
  add(makeRecordPlayer(), ownDesk.x - 2.95, 0, rowDepth + 0.55);
  add(makeGuitar(), ownDesk.x - 3.7, 0, rowDepth + 1.9, 0.45);
  add(makeBookcase(), ownDesk.x + 2.65, 0, rowDepth + 0.45);
  add(makeShowcase(), ownDesk.x + 3.2, 0, ownDesk.z - 0.1, 0.35);
  return whole;
}
