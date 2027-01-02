import { Group, Mesh, Quaternion, TorusGeometry, Vector3 } from "three";
import type { Body } from "./figures";
import type { Parts } from "./parts";
import { atOwnDesk, deskHeight } from "./plan";

/** Seconds from one sip to the next, and when in that time each part of it begins. */
const round = 15;
const begins = { reach: 6, lift: 6.5, sip: 7.5, lower: 9.3, letGo: 10.3, done: 10.8 };

const between = (moment: number, from: number, to: number) => {
  const part = Math.min(1, Math.max(0, (moment - from) / (to - from)));
  return part * part * (3 - 2 * part);
};

/** How far someone is with a sip of coffee at a moment, in seconds: with their hand at the mug, the mug at their mouth and tipping it. */
export function sipAt(moment: number) {
  const now = moment % round;
  return {
    hand: between(now, begins.reach, begins.lift) - between(now, begins.letGo, begins.done),
    mug: between(now, begins.lift, begins.sip) - between(now, begins.lower, begins.letGo),
    tip: between(now, begins.sip - 0.2, begins.sip + 0.4) - between(now, begins.lower - 0.4, begins.lower + 0.2),
  };
}

/** Puts a mug on the desk of the viewer. What it gives makes them drink from it now and then, on top of what else they do. */
export function bringCoffee({ root, head, arms: [arm] }: Body, { paint, tube, put }: Parts) {
  const mug = new Group();
  put(mug, tube(0.1, 0.09, 0.2, paint("trim", { roughness: 0.4 })), 0, 0, 0);
  put(mug, tube(0.101, 0.099, 0.05, paint("red", { roughness: 0.4 })), 0, 0.02, 0);
  put(mug, tube(0.085, 0.085, 0.006, paint("leather")), 0, 0.099, 0);
  put(mug, new Mesh(new TorusGeometry(0.055, 0.017, 8, 20), paint("trim", { roughness: 0.4 })), 0.11, 0, 0);
  const onDesk = new Vector3(atOwnDesk.x + 0.57, deskHeight + 0.1, atOwnDesk.z + 0.62);
  root.parent!.add(mug);

  /** Which way the arm points when it isn't turned. */
  const ahead = new Vector3(1, 0, 0.1).normalize();
  const mouth = new Vector3();
  const reach = new Vector3();
  const turned = new Quaternion();
  return (moment: number) => {
    const { hand, mug: way, tip } = sipAt(moment);
    head.rotateX(-0.16 * tip);
    root.updateMatrixWorld(true);
    head.localToWorld(mouth.set(0.01, 0.07, 0.21));
    mug.position.lerpVectors(onDesk, mouth, way);
    // In an arc to the front, so that it stays clear of the laptop and of their chin.
    mug.position.z += Math.sin(way * Math.PI) * 0.12;
    mug.rotation.x = -0.75 * tip;
    arm.parent!.worldToLocal(reach.copy(mug.position)).sub(arm.position).normalize();
    arm.quaternion.slerp(turned.setFromUnitVectors(ahead, reach), hand);
  };
}
