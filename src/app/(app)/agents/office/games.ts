import { Group, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, Vector3 } from "three";
import type { OfficeColours } from "./colours";
import { drawPicture, type Parts } from "./parts";
import { pingPong, television } from "./plan";

/* What those without work play in the lounge: a race on the television, and ping-pong. */

const screenSize = { width: 320, height: 176 };
const netHeight = 0.16;
export const ballSize = 0.065;

/** The television on the wall at the left, which shows a race while someone plays. */
export function makeTelevision({ paint, box, tube, put }: Parts, colours: OfficeColours) {
  const whole = new Group();
  const { pen, texture } = drawPicture(screenSize.width, screenSize.height, () => {});
  put(whole, box(0.1, 1.5, 2.6, paint("dark-screen"), 0.04), 0.06, 1.55, 0);
  const screen = put(whole, new Mesh(new PlaneGeometry(2.46, 1.36), new MeshBasicMaterial({ map: texture, toneMapped: false })), 0.12, 1.55, 0);
  screen.rotation.y = Math.PI / 2;
  put(whole, box(0.5, 0.5, 2.6, paint("dark-wood"), 0.03), 0.28, 0.25, 0);
  put(whole, box(0.34, 0.1, 0.5, paint("trim"), 0.03), 0.3, 0.56, 0.3);
  put(whole, box(0.02, 0.02, 0.3, paint("ink"), 0), 0.475, 0.56, 0.3);
  for (const side of [-1.05, 1.05]) put(whole, tube(0.1, 0.13, 0.42, paint("black")), 0.3, 0.71, side);
  put(whole, box(0.2, 0.05, 0.28, paint("red"), 0.01), 0.3, 0.53, -0.35);
  whole.position.set(0, 0, television.z);

  return {
    whole,
    /** Shows the race at a moment, in seconds, or that nobody plays. */
    show(moment: number, players: number) {
      drawRace(pen, moment, players, colours);
      texture.needsUpdate = true;
    },
  };
}

function drawRace(pen: CanvasRenderingContext2D, moment: number, players: number, colours: OfficeColours) {
  const { width, height } = screenSize;
  pen.fillStyle = colours["dark-screen"];
  pen.fillRect(0, 0, width, height);
  if (players === 0) return;
  const horizon = 62;
  pen.fillStyle = colours.sky;
  pen.fillRect(0, 0, width, horizon);
  pen.fillStyle = colours.lamp;
  pen.beginPath();
  pen.arc(236, 34, 15, 0, Math.PI * 2);
  pen.fill();
  const bend = Math.sin(moment * 0.45) * 60;
  /** Where the middle of the road is this far down the screen, and how wide it is there. */
  const roadAt = (y: number) => {
    const near = (y - horizon) / (height - horizon);
    return { middle: width / 2 + bend * (1 - near) ** 2, wide: 14 + near * 250 };
  };
  for (let y = horizon; y < height; y += 2) {
    const { middle, wide } = roadAt(y);
    const isStriped = Math.sin(900 / (y - horizon + 7) + moment * 14) > 0;
    pen.fillStyle = colours[isStriped ? "leaf" : "dark-leaf"];
    pen.fillRect(0, y, width, 2);
    pen.fillStyle = colours[isStriped ? "red" : "trim"];
    pen.fillRect(middle - wide * 0.56, y, wide * 1.12, 2);
    pen.fillStyle = colours.metal;
    pen.fillRect(middle - wide / 2, y, wide, 2);
    pen.fillStyle = colours.trim;
    if (isStriped) pen.fillRect(middle - wide * 0.015, y, wide * 0.03, 2);
  }
  const cars = ([["yellow", 0.9, 86, 0.25], ["blue", 1.3, 128, -0.24], ["red", 1.1, 150, 0.2]] as const).filter((_, index) => index !== 1 || players > 1);
  for (const [colour, speed, y, side] of cars) {
    const { middle, wide } = roadAt(y);
    const size = wide * 0.17;
    const x = middle + (side + Math.sin(moment * speed) * 0.1) * wide;
    pen.fillStyle = colours["dark-screen"];
    pen.fillRect(x - size * 0.5, y - size * 0.05, size, size * 0.2);
    pen.fillStyle = colours[colour];
    pen.fillRect(x - size * 0.5, y - size * 0.36, size, size * 0.36);
    pen.fillRect(x - size * 0.33, y - size * 0.62, size * 0.66, size * 0.3);
    pen.fillStyle = colours["dark-screen"];
    pen.fillRect(x - size * 0.27, y - size * 0.56, size * 0.54, size * 0.18);
  }
}

/** A ping-pong table, with the ball that lies on it while nobody plays. */
export function makePingPong({ paint, box, ball, put }: Parts) {
  const whole = new Group();
  const { long, wide, high } = pingPong;
  put(whole, box(long, 0.07, wide, paint("blue"), 0.02), 0, high - 0.035, 0);
  for (const side of [-1, 1]) {
    put(whole, box(long, 0.006, 0.04, paint("trim"), 0), 0, high + 0.002, side * (wide / 2 - 0.03));
    put(whole, box(0.04, 0.006, wide, paint("trim"), 0), side * (long / 2 - 0.03), high + 0.002, 0);
    put(whole, box(0.07, high - 0.07, wide * 0.8, paint("metal"), 0.02), side * long * 0.34, (high - 0.07) / 2, 0);
  }
  put(whole, box(long, 0.006, 0.02, paint("trim"), 0), 0, high + 0.002, 0);
  put(whole, box(0.02, netHeight, wide + 0.16, paint("trim", { transparent: true, opacity: 0.6 }), 0), 0, high + netHeight / 2, 0);
  for (const side of [-1, 1]) put(whole, box(0.04, netHeight + 0.04, 0.04, paint("black"), 0), 0, high + netHeight / 2, side * (wide / 2 + 0.08));
  const flying = put(whole, ball(ballSize, paint("orange")), 0, 0, 0);
  whole.position.set(pingPong.x, 0, pingPong.z);
  return { whole, ball: flying };
}

/** Seconds from one hit to the next. */
const hitEvery = 0.8;
/** How far from the middle of the table a player hits the ball, and how high above it. */
const hitAt = { x: pingPong.long / 2 + 0.02, y: 0.29 };
/** Which part of its way the ball has gone when it bounces. */
const bounceAt = 0.72;
/** Where along the net a hit is, each time somewhere else. */
const sideOf = (hit: number) => Math.sin(hit * 2.4) * 0.33;
const mix = (from: number, to: number, part: number) => from + (to - from) * part;
const ease = (part: number) => part * part * (3 - 2 * part);

/** Where the ball is at a moment, in seconds, from the middle of the table. The player at the left hits it first. */
export function ballAt(moment: number) {
  const hit = Math.floor(moment / hitEvery);
  const part = moment / hitEvery - hit;
  const from = hit % 2 === 0 ? -hitAt.x : hitAt.x;
  const y = part < bounceAt ? hitAt.y * (1 - part / bounceAt) + 1.5 * (part / bounceAt) * (1 - part / bounceAt) * 0.8 : hitAt.y * Math.sin((((part - bounceAt) / (1 - bounceAt)) * Math.PI) / 2);
  return { x: mix(from, -from, part), y, z: mix(sideOf(hit), sideOf(hit + 1), part) };
}

/** What a player does at a moment: where along the net they stand, and how far their bat is, from -1 before a hit to 1 after it. */
export function playerAt(moment: number, isLeft: boolean) {
  const own = isLeft ? 0 : 1;
  const turn = (moment / hitEvery - own) / 2;
  const last = Math.floor(turn) * 2 + own;
  const since = (turn - Math.floor(turn)) * 2;
  return {
    side: mix(sideOf(last), sideOf(last + 2), ease(Math.min(1, since / 1.7))),
    // After a hit the bat goes on for a bit, then it goes back, and it comes forward for the next one.
    swing: since < 0.25 ? Math.sin((since / 0.25) * (Math.PI / 2)) : since < 1.5 ? mix(1, -1, ease((since - 0.25) / 1.25)) : mix(-1, 0, ((since - 1.5) / 0.5) ** 2),
  };
}

/** How far a player stands from the ball that they hit, so that it is beside them, at their bat. */
export const besideBall = 0.5;
const reach = new Vector3();
const turned = new Quaternion();
/** Points the arm with the bat at the ball. At the left that is the right arm, and at the right the left one: those at the front. */
export function swingArm(arms: readonly [left: Group["children"][number], right: Group["children"][number]], isLeft: boolean, swing: number) {
  const arm = arms[isLeft ? 1 : 0];
  const out = isLeft ? -1 : 1;
  reach.set(out * (0.4 - swing * 0.45), 0.1 + swing * 0.08, 0.9 + swing * 0.3).normalize();
  arm.quaternion.copy(turned.setFromUnitVectors(new Vector3(out, 0, 0.1).normalize(), reach));
}
