import { CylinderGeometry, DoubleSide, Group, Mesh, SphereGeometry, TorusGeometry, type Material } from "three";
import type { AgentIcon } from "@/model";
import type { OfficeColours } from "./colours";
import type { Parts } from "./parts";

/* What everyone in the office wears. */

/** The upper part of a body: a tube with half a ball on both ends. */
export const torso = { radius: 0.3, from: 0.54, to: 0.9 };

type Colour = keyof OfficeColours;
/** What someone is dressed for. */
export type Job = AgentIcon | "Designer" | "Lead" | "viewer";
export type Outfit = {
  shirt: Colour;
  /** When they have another colour than the shirt, as those of a jacket do. */
  sleeves?: Colour;
  trousers: Colour;
  shoes: Colour;
  /** What goes over it, which is put on the body and on the head. */
  extras(body: Group, head: Group): void;
};

/** In which colours the clothes for a job are there. The first one has the first. */
const choices: Record<Job, [Colour, ...Colour[]]> = {
  Engineer: ["yellow", "red", "green", "purple", "cloth"],
  Writer: ["green", "orange", "purple", "red", "blue"],
  Designer: ["red", "purple", "green", "blue", "pink"],
  Reviewer: ["orange", "green", "yellow", "pink", "blue"],
  Researcher: ["blue", "pink", "green", "orange", "purple"],
  Planner: ["green", "orange", "blue", "purple", "red"],
  Teacher: ["brown", "green", "purple", "blue", "red"],
  Analyst: ["blue", "pink", "yellow", "green", "orange"],
  Assistant: ["purple", "green", "orange", "blue", "pink"],
  Lead: ["suit"],
  viewer: ["person"],
};

/** Makes clothes that fit a job. Those with the same job have them in other colours, which goes by a number. */
export function createWardrobe({ paint, box, tube, ball, put }: Parts) {
  const cloth = (colour: Colour) => paint(colour, { side: DoubleSide });
  /**
   * Something that lies around the body, this far off it. It covers a part of the way round, with its middle at an angle from
   * the front. It goes from one height to another, and from there over this part of the shoulder.
   */
  const wrap = (body: Group, material: Material, { off = 0.015, middle = 0, width = Math.PI * 2, from = torso.from, to = torso.to, over = 1 }) => {
    const radius = torso.radius + off;
    const start = middle - width / 2;
    const height = to - from;
    put(body, new Mesh(new CylinderGeometry(radius, radius, height, 32, 1, true, start, width), material), 0, from + height / 2, 0);
    if (over > 0) put(body, new Mesh(new SphereGeometry(radius, 32, 10, start + Math.PI / 2, width, (Math.PI / 2) * (1 - over), (Math.PI / 2) * over), material), 0, torso.to, 0);
  };
  /** A jacket, a coat or a vest, which is open at the front. */
  const jacket = (body: Group, colour: Colour, gap: number) => wrap(body, cloth(colour), { off: 0.03, middle: Math.PI, width: Math.PI * 2 - gap });
  const stripe = (body: Group, colour: Colour, from: number, height: number) => wrap(body, cloth(colour), { off: 0.01, from, to: from + height, over: 0 });
  const tie = (body: Group, colour: Colour) => wrap(body, cloth(colour), { off: 0.02, width: 0.36, from: 0.6, over: 0.8 });
  const collar = (body: Group, colour: Colour, thickness: number) =>
    put(body, new Mesh(new TorusGeometry(0.2, thickness, 10, 24), paint(colour)), 0, 1.1, 0).rotation.x = Math.PI / 2;

  const outfits: Record<Job, (colour: Colour) => Outfit> = {
    // Dungarees, and headphones.
    Engineer: (colour) => ({
      shirt: colour, trousers: "denim", shoes: "brown",
      extras(body, head) {
        wrap(body, cloth("denim"), { to: 0.68, over: 0 });
        wrap(body, cloth("denim"), { off: 0.02, width: 1.5, over: 0.35 });
        for (const side of [-0.55, 0.55]) {
          for (const middle of [side, Math.PI + side]) wrap(body, cloth("denim"), { off: 0.02, middle, width: 0.28 });
          put(body, ball(0.035, paint("lamp")), Math.sin(side) * 0.3, 1, Math.cos(side) * 0.3);
        }
        put(head, new Mesh(new TorusGeometry(0.44, 0.035, 8, 28, Math.PI), paint("dark-screen")), 0, 0.03, 0);
        for (const side of [-1, 1]) put(head, tube(0.12, 0.12, 0.09, paint("dark-screen")), side * 0.42, 0, 0).rotation.z = Math.PI / 2;
      },
    }),
    // A cardigan over a light shirt.
    Writer: (colour) => ({
      shirt: "cloth", sleeves: colour, trousers: "denim", shoes: "dark-wood",
      extras(body) {
        jacket(body, colour, 0.8);
        collar(body, colour, 0.05);
      },
    }),
    // A striped shirt with a scarf, and a beret.
    Designer: (colour) => ({
      shirt: "cloth", trousers: "suit", shoes: colour,
      extras(body, head) {
        for (const from of [0.57, 0.69, 0.81]) stripe(body, "suit", from, 0.05);
        collar(body, colour, 0.075);
        put(body, box(0.13, 0.32, 0.06, paint(colour), 0.03), 0.13, 0.9, 0.32).rotation.z = 0.12;
        const beret = put(head, ball(0.48, paint(colour)), 0.05, 0.37, 0);
        beret.scale.set(1, 0.4, 0.95);
        beret.rotation.z = -0.2;
        put(head, tube(0.025, 0.025, 0.1, paint(colour)), 0.08, 0.58, 0);
      },
    }),
    // A vest with strips that shine, as inspectors wear it.
    Reviewer: (colour) => ({
      shirt: "suit", trousers: "suit", shoes: "dark-screen",
      extras(body) {
        jacket(body, colour, 0.5);
        for (const from of [0.6, 0.78]) wrap(body, cloth("cloth"), { off: 0.04, middle: Math.PI, width: Math.PI * 2 - 0.5, from, to: from + 0.07, over: 0 });
      },
    }),
    // A lab coat down to the knees, with pens in its pocket.
    Researcher: (colour) => ({
      shirt: colour, sleeves: "cloth", trousers: "suit", shoes: "brown",
      extras(body) {
        jacket(body, "cloth", 0.7);
        put(body, new Mesh(new CylinderGeometry(0.33, 0.4, 0.34, 32, 1, true, 0.35, Math.PI * 2 - 0.7), cloth("cloth")), 0, 0.38, 0);
        for (const [x, pen] of [[0.17, "red"], [0.22, "suit"]] as const) put(body, tube(0.016, 0.016, 0.12, paint(pen)), x, 0.92, 0.3);
      },
    }),
    // A knitted vest over a shirt, with a tie.
    Planner: (colour) => ({
      shirt: colour, sleeves: "cloth", trousers: "suit", shoes: "dark-wood",
      extras(body) {
        wrap(body, cloth("cloth"), { off: 0.01, width: 0.9, from: 0.84 });
        tie(body, "suit");
        stripe(body, "suit", 0.56, 0.05);
      },
    }),
    // A jacket over a shirt, with a bow tie.
    Teacher: (colour) => ({
      shirt: "cloth", sleeves: colour, trousers: "dark-wood", shoes: "dark-wood",
      extras(body) {
        jacket(body, colour, 1.1);
        for (const side of [-1, 1]) put(body, box(0.14, 0.13, 0.06, paint("red"), 0.03), side * 0.08, 1, 0.32).rotation.z = side * 0.25;
      },
    }),
    // Braces over a shirt, with a tie.
    Analyst: (colour) => ({
      shirt: colour, trousers: "metal", shoes: "dark-wood",
      extras(body) {
        tie(body, "dark-wood");
        for (const middle of [-0.6, 0.6, Math.PI - 0.5, Math.PI + 0.5]) wrap(body, cloth("suit"), { middle, width: 0.2 });
      },
    }),
    // A hoodie with a pocket.
    Assistant: (colour) => ({
      shirt: colour, trousers: "denim", shoes: "cloth",
      extras(body) {
        collar(body, colour, 0.11);
        wrap(body, cloth(colour), { off: 0.04, width: 1.3, from: 0.56, to: 0.72, over: 0 });
        for (const side of [-0.07, 0.07]) put(body, tube(0.016, 0.016, 0.2, paint("cloth")), side, 0.93, 0.32);
      },
    }),
    // A suit with a golden tie.
    Lead: (colour) => ({
      shirt: "cloth", sleeves: colour, trousers: colour, shoes: "dark-screen",
      extras(body) {
        jacket(body, colour, 1.1);
        tie(body, "lead");
      },
    }),
    // A pullover over a shirt, of which the collar shows.
    viewer: (colour) => ({
      shirt: colour, trousers: "denim", shoes: "brown",
      extras(body) {
        collar(body, "cloth", 0.04);
        stripe(body, "cloth", 0.82, 0.06);
      },
    }),
  };
  return (job: Job, look: number) => outfits[job](choices[job][look % choices[job].length]!);
}
