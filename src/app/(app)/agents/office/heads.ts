import { Group, Mesh, SphereGeometry, TorusGeometry } from "three";
import type { OfficeColours } from "./colours";
import type { Parts } from "./parts";

type HairStyle = "short" | "cropped" | "curls" | "long" | "bun" | "beard";
type Person = { skin: keyof OfficeColours; hair: keyof OfficeColours; style: HairStyle };

/** Those who can be in the office. Two that follow on each other differ in everything. */
const people: [Person, ...Person[]] = [
  { skin: "fair-skin", hair: "brown-hair", style: "short" },
  { skin: "dark-skin", hair: "black-hair", style: "curls" },
  { skin: "tan-skin", hair: "red-hair", style: "bun" },
  { skin: "brown-skin", hair: "black-hair", style: "beard" },
  { skin: "fair-skin", hair: "blond-hair", style: "long" },
  { skin: "dark-skin", hair: "grey-hair", style: "cropped" },
  { skin: "brown-skin", hair: "brown-hair", style: "long" },
  { skin: "tan-skin", hair: "black-hair", style: "short" },
];

/** Makes heads with a face and hair. Each number has its own. */
export const createHeads = ({ paint, box, tube, ball, put }: Parts) => (number: number) => {
  const person = people[number % people.length]!;
  const skin = paint(person.skin, { roughness: 0.7 });
  const hair = paint(person.hair, { roughness: 0.9 });
  const head = new Group();
  put(head, ball(0.36, skin), 0, 0.02, 0).scale.set(0.94, 1.06, 0.96);
  put(head, tube(0.12, 0.13, 0.22, skin), 0, -0.4, 0);
  for (const side of [-1, 1]) {
    put(head, ball(0.075, skin), side * 0.35, 0, 0).scale.x = 0.6;
    put(head, box(0.13, 0.03, 0.03, hair, 0.014), side * 0.13, 0.14, 0.325).rotation.z = side * -0.1;
  }
  // They are apart, so that they can blink.
  const eyes = new Group();
  for (const side of [-1, 1]) {
    put(eyes, ball(0.062, paint("paper", { roughness: 0.3 })), side * 0.13, 0, 0).scale.set(1, 1.15, 0.5);
    put(eyes, ball(0.036, paint("dark-screen", { roughness: 0.3 })), side * 0.13, 0, 0.022).scale.set(1, 1.15, 0.5);
  }
  put(head, eyes, 0, 0.03, 0.315);
  put(head, ball(0.045, skin), 0, -0.05, 0.36);
  put(head, new Mesh(new TorusGeometry(0.085, 0.014, 6, 16, Math.PI * 0.8), paint("red")), 0, -0.12, 0.322).rotation.set(0.2, 0, Math.PI * 1.1);

  // It covers the back of the head, and ends above the forehead.
  const radius = person.style === "cropped" ? 0.372 : 0.4;
  put(head, new Mesh(new SphereGeometry(radius, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.54), hair), 0, person.style === "cropped" ? 0.03 : 0.06, -0.02).rotation.x = -0.5;
  const tuft = (x: number, y: number, z: number, size: number) => put(head, ball(size, hair), x, y, z);
  const fringe = () => {
    for (const [x, y, size] of [[-0.17, 0.33, 0.13], [-0.02, 0.37, 0.15], [0.14, 0.34, 0.14]] as const) tuft(x, y, 0.17, size).scale.set(1.25, 0.75, 1);
  };
  const shapes: Record<HairStyle, () => void> = {
    cropped() {},
    short: fringe,
    beard() {
      fringe();
      const beard = new SphereGeometry(0.385, 32, 12, 0, Math.PI, Math.PI * 0.64, Math.PI * 0.36);
      put(head, new Mesh(beard, hair), 0, 0.02, -0.02);
    },
    curls() {
      for (let curl = 0; curl < 14; curl++) {
        const around = curl * 2.4;
        const down = 0.25 + curl * 0.085;
        const isInFace = Math.sin(around) * Math.sin(down) > 0.72;
        if (!isInFace) tuft(Math.cos(around) * Math.sin(down) * 0.38, 0.08 + Math.cos(down) * 0.38, Math.sin(around) * Math.sin(down) * 0.36 - 0.04, 0.15);
      }
    },
    long() {
      fringe();
      put(head, box(0.68, 0.62, 0.3, hair, 0.14), 0, -0.14, -0.2);
      for (const side of [-1, 1]) put(head, box(0.12, 0.5, 0.24, hair, 0.06), side * 0.36, -0.1, 0);
    },
    bun() {
      for (const side of [-1, 1]) tuft(side * 0.14, 0.33, 0.16, 0.13).scale.set(1.4, 0.7, 1);
      tuft(0, 0.48, -0.12, 0.17);
    },
  };
  shapes[person.style]();
  return { head, eyes, skin };
};
