import { CapsuleGeometry, Group, Mesh, SphereGeometry, type Material } from "three";
import { createWardrobe, torso, type Job } from "./clothes";
import type { OfficeColours } from "./colours";
import { createHeads } from "./heads";
import type { Parts } from "./parts";
import type { Pose } from "./plan";

export type Body = ReturnType<ReturnType<typeof createFigures>["makePerson"]>;

const headHeight = 1.58;
/** Those with the same number in different jobs are different people too. */
const firstPerson: Record<Job, number> = { Engineer: 0, Writer: 4, Reviewer: 3, Researcher: 1, Planner: 6, Teacher: 5, Analyst: 2, Assistant: 3, Lead: 2, viewer: 7 };

/** Makes those who are in the office, and what they hand to each other. */
export function createFigures(parts: Parts) {
  const { paint, box, ball, put } = parts;
  const chooseClothes = createWardrobe(parts);
  const makeHead = createHeads(parts);

  return {
    /** Someone who is dressed for a job. Those with the same job look different when they have different numbers. */
    makePerson(job: Job, number = 0) {
      const { shirt, sleeves = shirt, trousers, shoes, extras } = chooseClothes(job, number);
      const { head, eyes, skin } = makeHead(firstPerson[job] + number);
      const root = new Group();
      put(root, head, 0, headHeight, 0);
      const { radius, from, to } = torso;
      put(root, new Mesh(new CapsuleGeometry(radius, to - from, 8, 24), paint(shirt)), 0, (from + to) / 2, 0);
      // The trousers are the lower half of a ball, around the hips.
      put(root, new Mesh(new SphereGeometry(radius + 0.01, 24, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), paint(trousers)), 0, from, 0);
      extras(root, head);
      const limb = (radius: number, length: number, x: number, y: number, material: Material, end: Mesh) => {
        const joint = new Group();
        put(joint, new Mesh(new CapsuleGeometry(radius, length, 4, 12), material), 0, -length / 2, 0);
        put(joint, end, 0, -length - radius / 2, end.position.z);
        return put(root, joint, x, y, 0);
      };
      const arm = (side: number) => limb(0.09, 0.3, side * 0.36, 0.95, paint(sleeves), ball(0.085, skin));
      const leg = (side: number) => {
        const shoe = box(0.18, 0.12, 0.3, paint(shoes), 0.05);
        shoe.position.z = 0.05;
        return limb(0.1, 0.2, side * 0.14, 0.36, paint(trousers), shoe);
      };
      return { root, head, eyes, arms: [arm(-1), arm(1)], legs: [leg(-1), leg(1)] };
    },
    /** A pull request, as a sheet of paper with a strip in the colour of its project. */
    makePaper(colour: keyof OfficeColours) {
      const paper = new Group();
      put(paper, parts.box(0.62, 0.03, 0.82, paint("paper"), 0.01), 0, 0, 0);
      put(paper, parts.box(0.62, 0.034, 0.16, paint(colour), 0.01), 0, 0.002, -0.33);
      [0.42, 0.34, 0.44, 0.26].forEach((width, line) => put(paper, parts.box(width, 0.036, 0.045, paint("metal"), 0), (width - 0.52) / 2, 0, -0.14 + line * 0.13));
      return paper;
    },
  };
}

/** Moves the limbs of a figure to what it does at a moment, in seconds. */
export function pose({ head, eyes, arms, legs }: Body, doing: Pose, moment: number) {
  const swing = Math.sin(moment * 11);
  const isSeated = doing === "sit" || doing === "type";
  eyes.scale.y = moment % 4.3 > 4.15 ? 0.1 : 1;
  legs.forEach((leg, side) => (leg.rotation.x = doing === "walk" ? swing * (side ? 0.8 : -0.8) : isSeated ? -1.45 : 0));
  arms.forEach((arm, side) => {
    arm.rotation.x = {
      walk: swing * (side ? -0.8 : 0.8),
      type: -1.25 + Math.sin(moment * 13 + side * 2.4) * 0.16,
      check: side ? -1.1 + Math.sin(moment * 2.2) * 0.3 : -0.35,
      sit: -0.7,
      stand: 0,
    }[doing];
    arm.rotation.z = (side ? 1 : -1) * (doing === "stand" ? 0.15 : 0.05);
  });
  head.position.y = headHeight + Math.sin(moment * (doing === "type" ? 3.2 : 1.3)) * 0.02;
  head.rotation.x = doing === "type" ? 0.12 : doing === "check" ? 0.16 + Math.sin(moment * 1.5) * 0.07 : 0;
  head.rotation.y = doing === "sit" || doing === "stand" ? Math.sin(moment * 0.5) * 0.3 : doing === "check" ? Math.sin(moment * 0.9) * 0.16 : 0;
}

/** How much higher a figure is when it sits on a sofa or at a desk. */
export const lift: Record<Pose, number> = { sit: 0.42, type: 0.22, stand: 0, check: 0, walk: 0 };
