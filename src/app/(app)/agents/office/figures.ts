import { CapsuleGeometry, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Shape, type Material } from "three";
import type { AgentIcon } from "@/model";
import type { OfficeColours } from "./colours";
import { drawPicture, type Parts } from "./parts";
import type { Pose } from "./plan";

/** An icon as it is drawn on a face: the path of it, and how wide the square is that the path is made for. */
export type Face = { path: string; size: number };
export type Body = ReturnType<ReturnType<typeof createFigures>["makeAgent"]>;

/** Makes those who are in the office. An agent has its hexagon as its head, and a person a circle with their letter. */
export function createFigures(parts: Parts, colours: OfficeColours, faces: Record<AgentIcon, Face>) {
  const { paint, tube, ball, put } = parts;
  const hexagon = new Shape();
  for (let corner = 0; corner < 6; corner++) {
    const around = Math.PI / 6 + (corner * Math.PI) / 3;
    hexagon[corner === 0 ? "moveTo" : "lineTo"](Math.cos(around) * 0.5, Math.sin(around) * 0.5);
  }
  hexagon.closePath();
  const headShape = new ExtrudeGeometry(hexagon, { depth: 0.3, bevelSize: 0.09, bevelThickness: 0.08, bevelSegments: 4 }).translate(0, 0, -0.15);

  const drawn = new Map<string, Material>();
  const drawFace = (name: string, draw: (pen: CanvasRenderingContext2D) => void) => {
    const face = drawn.get(name) ?? new MeshBasicMaterial({ map: drawPicture(128, 128, draw).texture, transparent: true, toneMapped: false });
    drawn.set(name, face);
    return new Mesh(new PlaneGeometry(0.62, 0.62), face);
  };

  const makeBody = (head: Group, skin: Material, belt: Material, feet: Material) => {
    const root = new Group();
    put(root, head, 0, 1.52, 0);
    put(root, new Mesh(new CapsuleGeometry(0.27, 0.28, 6, 18), skin), 0, 0.72, 0);
    put(root, tube(0.285, 0.285, 0.07, belt), 0, 0.66, 0);
    const limb = (radius: number, length: number, x: number, y: number, material: Material) => {
      const joint = new Group();
      put(joint, new Mesh(new CapsuleGeometry(radius, length, 4, 10), material), 0, -length / 2, 0);
      return put(root, joint, x, y, 0);
    };
    return {
      root,
      head,
      arms: [limb(0.075, 0.3, -0.34, 0.92, belt), limb(0.075, 0.3, 0.34, 0.92, belt)],
      legs: [limb(0.09, 0.2, -0.13, 0.36, feet), limb(0.09, 0.2, 0.13, 0.36, feet)],
    };
  };

  return {
    makeAgent(icon: AgentIcon, isLead = false) {
      const skin = paint(isLead ? "lead" : "agent", { roughness: 0.5 });
      const head = new Group();
      put(head, new Mesh(headShape, skin), 0, 0, 0);
      // It is on the back too, so that one who stands with their back to the front still shows who they are.
      for (const side of [1, -1]) {
        const face = drawFace(icon, (pen) => {
          const { path, size } = faces[icon];
          pen.scale(128 / size, 128 / size);
          pen.fillStyle = colours["on-agent"];
          pen.fill(new Path2D(path));
        });
        face.position.z = 0.25 * side;
        if (side < 0) face.rotation.y = Math.PI;
        head.add(face);
      }
      return makeBody(head, skin, paint("dark-agent", { roughness: 0.6 }), paint("on-agent"));
    },
    makePerson(letter: string) {
      const skin = paint("person", { roughness: 0.6 });
      const head = new Group();
      put(head, ball(0.5, skin), 0, 0, 0);
      const face = drawFace("person", (pen) => {
        pen.fillStyle = colours["on-person"];
        pen.font = "600 84px Segoe UI, Selawik, system-ui, sans-serif";
        pen.textAlign = "center";
        pen.textBaseline = "middle";
        pen.fillText(letter, 64, 70);
      });
      face.position.set(0, 0.17, 0.48);
      face.rotation.x = -0.34;
      head.add(face);
      return makeBody(head, skin, skin, skin);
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
export function pose({ head, arms, legs }: Body, doing: Pose, moment: number) {
  const swing = Math.sin(moment * 11);
  const isSeated = doing === "sit" || doing === "type";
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
  head.position.y = 1.52 + Math.sin(moment * (doing === "type" ? 3.2 : 1.3)) * 0.02;
  head.rotation.x = doing === "type" ? 0.12 : doing === "check" ? 0.16 + Math.sin(moment * 1.5) * 0.07 : 0;
  head.rotation.y = doing === "sit" || doing === "stand" ? Math.sin(moment * 0.5) * 0.3 : doing === "check" ? Math.sin(moment * 0.9) * 0.16 : 0;
}

/** How much higher a figure is when it sits on a sofa or at a desk. */
export const lift: Record<Pose, number> = { sit: 0.42, type: 0.22, stand: 0, check: 0, walk: 0 };
