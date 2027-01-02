import { Group } from "three";
import type { Job } from "./clothes";
import type { Parts } from "./parts";
import type { Pose } from "./plan";

/* What everyone works with. */

export type Tool = "laptop" | "notepad" | "brush";
export const toolOf: Record<Job, Tool | null> = {
  Engineer: "laptop", Analyst: "laptop", Assistant: "laptop",
  Writer: "notepad", Reviewer: "notepad", Researcher: "notepad", Planner: "notepad", Teacher: "notepad", Lead: "notepad",
  Guard: "notepad", Designer: "brush", viewer: null,
};

/** Whether someone has their tool in their hands. On a desk there is already something to work with, except for a brush. */
export const isInHand = (tool: Tool, doing: Pose) => doing === "check" || doing === "walk" || (doing === "type" && tool === "brush");

export function createTools({ paint, box, tube, ball, put }: Parts) {
  const shiny = () => paint("metal", { metalness: 0.4, roughness: 0.4 });
  const makeLaptop = () => {
    const laptop = new Group();
    put(laptop, box(0.95, 0.62, 0.05, shiny(), 0.03), 0, 0.33, 0.23).rotation.x = 0.28;
    put(laptop, box(0.95, 0.04, 0.6, shiny(), 0.02), 0, 0.03, -0.1);
    return laptop;
  };
  /** Something long and thin, with its point at the lower end. */
  const makePen = (shaft: Parameters<typeof paint>[0], tip: Parameters<typeof paint>[0], size: number) => {
    const pen = new Group();
    put(pen, tube(size, size, 0.34, paint(shaft), 8), 0, 0.1, 0);
    put(pen, ball(size * 1.7, paint(tip)), 0, -0.08, 0).scale.y = 1.9;
    return pen;
  };

  return {
    makeLaptop,
    makeGamepad() {
      const gamepad = new Group();
      put(gamepad, box(0.36, 0.07, 0.17, paint("black"), 0.03), 0, 0, 0);
      for (const side of [-1, 1]) {
        put(gamepad, box(0.1, 0.07, 0.2, paint("black"), 0.03), side * 0.15, -0.01, -0.06).rotation.y = side * -0.3;
        put(gamepad, tube(0.03, 0.03, 0.04, paint("metal"), 12), side * 0.07, 0.05, -0.03);
      }
      put(gamepad, ball(0.022, paint("red")), 0.14, 0.04, 0.03);
      put(gamepad, ball(0.022, paint("ink")), -0.14, 0.04, 0.03);
      return gamepad;
    },
    /** A bat for ping-pong that is held upright, in the size of the arm that holds it. */
    makeBat() {
      const bat = new Group();
      put(bat, tube(0.072, 0.072, 0.012, paint("red"), 24), 0.06, 0, 0).rotation.x = Math.PI / 2;
      put(bat, tube(0.07, 0.07, 0.012, paint("black"), 24), 0.06, 0, -0.008).rotation.x = Math.PI / 2;
      put(bat, box(0.07, 0.024, 0.022, paint("wood"), 0.004), -0.03, 0, 0);
      return bat;
    },
    /** What is on the desk of someone who draws: a board with a drawing on it, and a jar with brushes. */
    makeDrawingBoard() {
      const whole = new Group();
      const board = new Group();
      put(board, box(1.15, 0.05, 0.8, paint("dark-wood"), 0.02), 0, 0, 0);
      put(board, box(1, 0.02, 0.66, paint("paper"), 0), 0, 0.035, 0);
      for (const [x, z, size, colour] of [[-0.27, 0.06, 0.14, "red"], [0.02, -0.1, 0.11, "yellow"], [0.27, 0.08, 0.16, "blue"]] as const) put(board, tube(size, size, 0.012, paint(colour)), x, 0.05, z);
      board.rotation.x = -0.16;
      put(whole, board, 0, 0.09, 0);
      put(whole, tube(0.1, 0.09, 0.2, paint("glass")), -0.72, 0.1, 0.3);
      for (const [lean, tip] of [[-0.25, "green"], [0, "red"], [0.25, "purple"]] as const) {
        const brush = put(whole, makePen("wood", tip, 0.018), -0.72 - lean * 0.3, 0.32, 0.3);
        brush.rotation.z = Math.PI + lean;
      }
      return whole;
    },
    /** Puts a tool in front of someone, between their hands. What they write or paint with is apart, so that it can move. */
    give(tool: Tool, body: Group): { thing: Group; pen: Group | null } {
      const hold = (thing: Group, [x, y, z]: [number, number, number], tilt: number) => {
        put(body, thing, x, y, z);
        thing.rotation.x = tilt;
        return thing;
      };
      const write = (pen: Group, [x, y, z]: [number, number, number]) => {
        put(body, pen, x, y, z);
        pen.rotation.set(-0.5, 0, 0.5);
        // Where it is when it rests.
        pen.userData = { across: x, height: y };
        return pen;
      };
      if (tool === "laptop") {
        const laptop = makeLaptop();
        laptop.scale.setScalar(0.72);
        return { thing: hold(laptop, [0, 0.52, 0.82], 0.15), pen: null };
      }
      if (tool === "notepad") {
        const pad = new Group();
        put(pad, box(0.4, 0.03, 0.5, paint("dark-wood"), 0.01), 0, 0, 0);
        put(pad, box(0.34, 0.02, 0.42, paint("paper"), 0), 0, 0.022, -0.01);
        put(pad, box(0.16, 0.04, 0.05, shiny(), 0.01), 0, 0.03, 0.22);
        for (const line of [0, 1, 2, 3]) put(pad, box(line === 3 ? 0.14 : 0.25, 0.006, 0.022, paint("metal"), 0), line === 3 ? 0.055 : 0, 0.035, 0.12 - line * 0.08);
        return { thing: hold(pad, [0.08, 0.6, 0.72], 0.45), pen: write(makePen("yellow", "dark-screen", 0.02), [-0.1, 0.72, 0.72]) };
      }
      const palette = new Group();
      put(palette, tube(0.25, 0.25, 0.035, paint("wood")), 0, 0, 0).scale.x = 1.25;
      for (const [index, colour] of (["red", "yellow", "green", "blue", "purple"] as const).entries()) {
        const around = index * 0.95 - 0.4;
        put(palette, ball(0.055, paint(colour)), Math.cos(around) * 0.2, 0.025, Math.sin(around) * 0.16).scale.y = 0.5;
      }
      return { thing: hold(palette, [0.2, 0.6, 0.72], 0.45), pen: write(makePen("dark-wood", "red", 0.024), [-0.22, 0.78, 0.74]) };
    },
  };
}
