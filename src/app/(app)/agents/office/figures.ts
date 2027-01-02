import { AnimationClip, AnimationMixer, Group, type Object3D } from "three";
import type { Characters } from "./characters";
import { chooseLook, type Job } from "./clothes";
import type { OfficeColours } from "./colours";
import type { Parts } from "./parts";
import type { Pose } from "./plan";
import { swingArm } from "./games";
import { createTools, isInHand, toolOf } from "./tools";

export type Body = ReturnType<ReturnType<typeof createFigures>["makePerson"]>;

/** How much bigger they are here than as they were made. */
const size = 2.5;

/** Makes those who are in the office, and what they hand to each other. */
export function createFigures(parts: Parts, getCharacter: Characters) {
  const { paint, put } = parts;
  const { give, makeGamepad, makeBat } = createTools(parts);

  return {
    /** Someone who is dressed for a job. Those with the same job look different when they have different numbers. */
    makePerson(job: Job, number = 0) {
      const { model, moves } = getCharacter(chooseLook(job, number));
      const find = (name: string) => moves.find((move) => move.name === name)!;
      /** Does one thing with the arms, and another with the rest. */
      const combine = (rest: string, arms: string) => {
        const isArm = ({ name }: { name: string }) => name.startsWith("arm-");
        return new AnimationClip(`${rest}, ${arms}`, -1, [...find(rest).tracks.filter((track) => !isArm(track)), ...find(arms).tracks.filter(isArm)]);
      };
      const mixer = new AnimationMixer(model);
      const start = (move: AnimationClip) => mixer.clipAction(move).play().setEffectiveWeight(0);
      const tool = toolOf[job];
      const actions = {
        stand: start(find("idle")), walk: start(tool ? combine("walk", "holding-both") : find("walk")), sit: start(find("sit")), type: start(combine("sit", "holding-both")), check: start(combine("idle", "holding-both")),
        play: start(combine("sit", "holding-both")), rally: start(find("idle")),
      } satisfies Record<Pose, unknown>;

      const root = new Group();
      model.scale.setScalar(size);
      root.add(model);
      const part = (name: string): Object3D => model.getObjectByName(name)!;
      // Made to fit between the hands, and from then on it moves along with the body.
      const between = new Group();
      const held = tool ? give(tool, between) : null;
      const gamepad = put(between, makeGamepad(), 0, 0.64, 0.68);
      actions.check.setEffectiveWeight(1);
      mixer.update(0);
      root.add(between);
      part("torso").attach(between);
      actions.check.setEffectiveWeight(0);
      const arms = [part("arm-left"), part("arm-right")] as const;
      const bats = arms.map((arm, index) => {
        const out = index === 0 ? 1 : -1;
        const bat = put(arm, makeBat(), out * 0.26, 0.04, 0.03);
        // The blade is up, and looks to the other side of the table when the arm is stretched out.
        bat.rotation.set(0, out * 1.13, Math.PI / 2);
        return bat;
      });
      return { root, mixer, actions, head: part("head"), arms, tool, held, gamepad, bats };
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

/**
 * Moves a figure to what it does at a moment, in seconds. From one thing to another it goes this part of the way, where 1 is
 * at once.
 */
export function pose({ mixer, actions, head, arms, tool, held, gamepad, bats, root }: Body, doing: Pose, moment: number, part: number) {
  // Who is new does it at once.
  if (Object.values(actions).every((action) => action.getEffectiveWeight() === 0)) part = 1;
  for (const [name, action] of Object.entries(actions)) {
    const weight = action.getEffectiveWeight();
    action.setEffectiveWeight(weight + ((name === doing ? 1 : 0) - weight) * part);
    action.time = moment % action.getClip().duration;
  }
  mixer.update(0);

  // What they do with their hands comes on top, and so does where they look.
  const isHolding = tool !== null && isInHand(tool, doing);
  const [left, right] = arms;
  if (held) {
    held.thing.visible = isHolding;
    if (held.pen) held.pen.visible = isHolding;
  }
  if (isHolding && doing !== "walk") {
    if (tool === "laptop") right.rotateX(Math.sin(moment * 13) * 0.07);
    else if (tool === "notepad") right.rotateY(Math.sin(moment * 9) * 0.06);
    // Long strokes, with a moment in between to look at them.
    else right.rotateX(Math.sin(moment * 1.9) * 0.16).rotateY(Math.sin(moment * 3.1) * 0.16);
  } else if (doing === "type") {
    left.rotateX(Math.sin(moment * 13) * 0.13);
    right.rotateX(Math.sin(moment * 13 + 2.4) * 0.13);
  }
  // Who faces to the right is at the left of the ping-pong table.
  const isAtLeft = Math.sin(root.rotation.y) > 0;
  gamepad.visible = doing === "play";
  bats.forEach((bat, index) => (bat.visible = doing === "rally" && index === (isAtLeft ? 1 : 0)));
  if (doing === "rally") swingArm(arms, isAtLeft, -0.6);
  else if (doing === "play") {
    // They lean along with the car that they drive.
    left.rotateX(Math.sin(moment * 7) * 0.05);
    right.rotateX(Math.sin(moment * 9 + 1) * 0.05);
    gamepad.rotation.z = Math.sin(moment * 1.3) * 0.25;
    head.rotateZ(Math.sin(moment * 1.3) * 0.1);
  }
  if (held?.pen) {
    held.pen.position.y = held.pen.userData.height + (tool === "brush" ? Math.sin(moment * 1.9) * -0.05 : 0);
    held.pen.position.x = held.pen.userData.across + Math.sin(moment * (tool === "brush" ? 3.1 : 9)) * (tool === "brush" ? 0.07 : 0.025);
  }
  if (doing === "check") head.rotateY(Math.sin(moment * 0.9) * 0.16).rotateX(Math.sin(moment * 1.5) * 0.06);
  else if (doing === "sit" || doing === "stand") head.rotateY(Math.sin(moment * 0.5) * 0.3);
  else if (doing === "type") head.rotateX(Math.sin(moment * 3.2) * 0.03);
}

/** How much higher a figure is when it sits on a sofa or at a desk. */
export const lift: Record<Pose, number> = { sit: 0.72, type: 0.6, play: 0.72, stand: 0, check: 0, walk: 0, rally: 0 };
