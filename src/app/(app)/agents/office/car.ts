import { ExtrudeGeometry, Group, Mesh, Shape } from "three";
import type { Parts } from "./parts";

const wheels = { front: 0.31, back: -0.29, radius: 0.1 };
const wide = 0.42;

/** A model of a black muscle car from 1970 with white stripes, a metre long, that drives to the right. */
export function makeCar({ paint, box, tube, ball, put }: Parts): Group {
  const car = new Group();
  const black = paint("black", { roughness: 0.25, metalness: 0.15 });
  const chrome = paint("metal", { roughness: 0.25, metalness: 0.5 });
  const white = paint("trim");
  /** What has this outline from the side, and is this wide. */
  const cut = (shape: Shape, width: number, round: number) => {
    const geometry = new ExtrudeGeometry(shape, { depth: width - round * 2, bevelThickness: round, bevelSize: round, bevelOffset: -round, bevelSegments: 3, curveSegments: 16 });
    return geometry.translate(0, 0, round - width / 2);
  };

  // A long bonnet and a short back, open round the wheels.
  const side = new Shape();
  side.moveTo(-0.5, 0.1);
  side.lineTo(-0.5, 0.235);
  side.quadraticCurveTo(-0.49, 0.262, -0.44, 0.264);
  side.quadraticCurveTo(-0.25, 0.285, -0.1, 0.266);
  side.lineTo(0.12, 0.262);
  side.lineTo(0.44, 0.24);
  side.quadraticCurveTo(0.5, 0.235, 0.505, 0.2);
  side.lineTo(0.49, 0.1);
  for (const along of [wheels.front, wheels.back]) {
    side.lineTo(along + 0.118, 0.075);
    side.absarc(along, 0.1, 0.12, -0.21, Math.PI + 0.21, false);
  }
  put(car, new Mesh(cut(side, wide, 0.025), black), 0, 0, 0);

  // Windows all round, with the roof over them and slats over the one at the back.
  const windows = new Shape();
  windows.moveTo(-0.37, 0.25);
  windows.lineTo(-0.13, 0.367);
  windows.lineTo(0.0, 0.367);
  windows.lineTo(0.14, 0.25);
  put(car, new Mesh(cut(windows, wide * 0.84, 0.02), paint("glass", { roughness: 0.1 })), 0, 0, 0);
  put(car, box(0.19, 0.022, wide * 0.8, black, 0.01), -0.065, 0.373, 0);
  for (const across of [-1, 1]) {
    const z = across * wide * 0.415;
    put(car, box(0.26, 0.06, 0.016, black, 0.005), -0.235, 0.318, z).rotation.z = 0.45;
    put(car, box(0.155, 0.018, 0.016, black, 0.005), 0.065, 0.312, z).rotation.z = -0.695;
    put(car, box(0.016, 0.1, 0.016, black, 0.005), -0.085, 0.315, z);
  }
  for (let slat = 0; slat < 5; slat++) put(car, box(0.05, 0.01, wide * 0.72, black, 0), -0.16 - slat * 0.043, 0.366 - slat * 0.0205, 0);

  // The stripes go over the bonnet and along the sides.
  for (const across of [-1, 1]) {
    put(car, box(0.3, 0.006, 0.035, white, 0), 0.3, 0.2535, across * 0.11).rotation.z = -0.069;
    put(car, box(0.62, 0.028, 0.006, white, 0), -0.13, 0.215, across * (wide / 2));
    put(car, box(0.03, 0.085, 0.006, white, 0), 0.165, 0.187, across * (wide / 2));
  }
  put(car, box(0.1, 0.035, 0.11, black, 0.015), 0.24, 0.27, 0);

  // A wing at the back and a lip at the front.
  put(car, box(0.075, 0.014, wide * 0.94, black, 0.006), -0.455, 0.315, 0);
  for (const across of [-0.13, 0.13]) put(car, box(0.03, 0.05, 0.016, black, 0), -0.45, 0.288, across);
  put(car, box(0.06, 0.03, wide * 0.9, black, 0.008), 0.475, 0.088, 0);

  put(car, box(0.012, 0.07, wide * 0.82, paint("dark-screen"), 0), 0.503, 0.19, 0);
  for (const across of [-0.135, 0.135]) put(car, ball(0.03, paint("lamp")), 0.497, 0.19, across);
  put(car, box(0.03, 0.03, wide * 0.96, chrome, 0.012), 0.507, 0.135, 0);
  put(car, box(0.03, 0.03, wide * 0.96, chrome, 0.012), -0.507, 0.14, 0);
  for (const across of [-0.16, -0.13, -0.1, 0.1, 0.13, 0.16]) put(car, box(0.012, 0.055, 0.018, paint("red"), 0), -0.502, 0.2, across);

  for (const along of [wheels.front, wheels.back]) {
    for (const across of [-1, 1]) {
      const wheel = new Group();
      put(wheel, tube(wheels.radius, wheels.radius, 0.085, paint("dark-screen", { roughness: 0.9 }), 28), 0, 0, 0);
      put(wheel, tube(0.062, 0.062, 0.09, chrome, 20), 0, 0, 0);
      for (let gap = 0; gap < 5; gap++) {
        const turn = (gap / 5) * Math.PI * 2;
        put(wheel, tube(0.013, 0.013, 0.093, black, 8), Math.sin(turn) * 0.041, 0, Math.cos(turn) * 0.041);
      }
      wheel.rotation.x = Math.PI / 2;
      put(car, wheel, along, wheels.radius, across * (wide / 2 - 0.035));
    }
  }
  return car;
}
