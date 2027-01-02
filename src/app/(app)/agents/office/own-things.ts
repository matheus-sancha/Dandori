import { DoubleSide, Group, LatheGeometry, Mesh, MeshStandardMaterial, TorusGeometry, Vector2 } from "three";
import { makeCar } from "./car";
import type { OfficeColours } from "./colours";
import { drawPicture, type Parts } from "./parts";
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
  /** A globe that shows the Americas, and can turn in a ring. */
  const makeGlobe = () => {
    const globe = new Group();
    const { texture } = drawPicture(512, 256, (pen) => drawWorld(pen, paint("blue").color.getStyle(), paint("green").color.getStyle()));
    const tilted = new Group();
    const world = put(tilted, ball(0.25, new MeshStandardMaterial({ map: texture, roughness: 0.5 })), 0, 0, 0);
    world.rotation.y = 2.75;
    const brass = paint("yellow", { metalness: 0.4, roughness: 0.35 });
    put(tilted, new Mesh(new TorusGeometry(0.285, 0.017, 8, 40, Math.PI), brass), 0, 0, 0).rotation.z = -Math.PI / 2;
    for (const end of [-0.27, 0.27]) put(tilted, tube(0.02, 0.02, 0.06, brass, 10), 0, end, 0);
    put(globe, tilted, 0, 0.42, 0).rotation.z = -0.4;
    put(globe, tube(0.02, 0.03, 0.12, brass, 12), 0.05, 0.1, 0);
    put(globe, tube(0.15, 0.18, 0.06, paint("dark-wood")), 0.05, 0.03, 0);
    return globe;
  };
  /** An American football on a small stand. */
  const makeFootball = () => {
    const football = new Group();
    const long = 0.27;
    const radiusAt = (along: number) => 0.15 * (1 - (along / long) ** 2) ** 0.8;
    const slice = (from: number, to: number, out: number) =>
      new LatheGeometry(Array.from({ length: 13 }, (_, step) => from + ((to - from) * step) / 12).map((along) => new Vector2(radiusAt(along) + out, along)), 28);
    const whole = new Group();
    put(whole, new Mesh(slice(-long, long, 0), paint("leather", { roughness: 0.6 })), 0, 0, 0);
    for (const end of [-1, 1]) put(whole, new Mesh(slice(Math.min(end * 0.15, end * 0.185), Math.max(end * 0.15, end * 0.185), 0.003), paint("trim", { side: DoubleSide })), 0, 0, 0);
    put(whole, box(0.012, 0.17, 0.016, paint("trim"), 0), 0.15, 0, 0);
    for (let lace = 0; lace < 6; lace++) put(whole, box(0.014, 0.012, 0.07, paint("trim"), 0), 0.151, -0.07 + lace * 0.028, 0);
    // On its side, with the laces up and to the front.
    whole.rotation.set(-0.5, 0, Math.PI / 2, "XZY");
    put(football, whole, 0, 0.21, 0);
    for (const side of [-0.1, 0.1]) put(football, box(0.03, 0.12, 0.2, paint("dark-wood"), 0.01), side, 0.06, 0);
    put(football, box(0.26, 0.03, 0.22, paint("dark-wood"), 0.01), 0, 0.015, 0);
    return football;
  };
  /** A bookcase with a car, a football and a globe on it. */
  const makeBookcase = () => {
    const bookcase = new Group();
    put(bookcase, box(2.5, 1.2, 0.05, paint("dark-wood"), 0), 0, 0.6, -0.2);
    for (const side of [-1, 1]) put(bookcase, box(0.07, 1.2, 0.46, paint("dark-wood"), 0.01), side * 1.24, 0.6, 0);
    for (const high of [0.06, 0.62, 1.2]) put(bookcase, box(2.55, 0.07, 0.56, paint("dark-wood"), 0.01), 0, high, 0.02);
    put(bookcase, makeBooks(16, 0), -1.18, 0.1, 0.04);
    put(bookcase, makeBooks(11, 3), -1.18, 0.66, 0.04);
    put(bookcase, makePile(), 0.85, 0.66, 0.02);
    const car = put(bookcase, makeCar(parts), -0.6, 1.235, 0.03);
    car.scale.setScalar(1.2);
    car.rotation.y = -0.12;
    put(bookcase, makeFootball(), 0.38, 1.235, 0.05).rotation.y = -0.15;
    put(bookcase, makeGlobe(), 0.94, 1.235, 0);
    return bookcase;
  };

  add(createTools(parts).makeLaptop(), ownDesk.x, deskHeight, ownDesk.z - 0.3);
  add(makeScreen(), ownDesk.x - 1.3, deskHeight, ownDesk.z - 0.35, -0.5);
  add(makePile(), ownDesk.x + 1.05, deskHeight, ownDesk.z - 0.35);
  add(makeRecordPlayer(), ownDesk.x - 2.95, 0, rowDepth + 0.55);
  add(makeGuitar(), ownDesk.x - 3.7, 0, rowDepth + 1.9, 0.45);
  add(makeBookcase(), ownDesk.x + 2.65, 0, rowDepth + 0.45);
  return whole;
}

/** The land, in degrees of longitude and latitude. Just enough of each corner to recognise it. */
const land = [
  [[-165, 65], [-125, 70], [-85, 73], [-60, 55], [-68, 45], [-81, 31], [-81, 25], [-90, 30], [-97, 26], [-95, 18], [-87, 21], [-83, 10], [-78, 8], [-95, 15], [-106, 22], [-117, 33], [-124, 47], [-150, 60]],
  [[-78, 8], [-62, 10], [-50, 0], [-35, -7], [-40, -22], [-49, -28], [-58, -38], [-66, -47], [-69, -55], [-74, -48], [-71, -20], [-81, -5]],
  [[-50, 60], [-25, 70], [-25, 82], [-60, 82], [-68, 76]],
  [[-16, 15], [-8, 34], [10, 37], [32, 31], [43, 11], [51, 11], [40, -5], [40, -17], [32, -28], [19, -35], [12, -17], [9, 4], [-8, 5]],
  [[-9, 37], [-1, 47], [8, 55], [8, 63], [25, 71], [70, 72], [105, 77], [180, 68], [160, 60], [140, 52], [122, 38], [121, 28], [108, 20], [103, 2], [98, 16], [88, 22], [78, 8], [72, 20], [57, 26], [58, 20], [44, 13], [35, 31], [28, 38], [15, 40]],
  [[114, -22], [131, -12], [142, -11], [153, -27], [148, -38], [132, -32], [116, -34]],
  [[-180, -76], [0, -70], [180, -76], [180, -90], [-180, -90]],
] as const;
function drawWorld(pen: CanvasRenderingContext2D, sea: string, ground: string) {
  pen.fillStyle = sea;
  pen.fillRect(0, 0, 512, 256);
  pen.fillStyle = ground;
  for (const coast of land) {
    pen.beginPath();
    for (const [east, north] of coast) pen.lineTo(((east + 180) / 360) * 512, ((90 - north) / 180) * 256);
    pen.fill();
  }
}
