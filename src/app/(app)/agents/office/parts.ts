import {
  BoxGeometry, CanvasTexture, CylinderGeometry, Mesh, MeshStandardMaterial, SphereGeometry, SRGBColorSpace, type Material, type MeshStandardMaterialParameters,
  type Object3D,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { OfficeColours } from "./colours";

/** Makes the parts that everything here is put together from. */
export function createParts(colours: OfficeColours) {
  const materials = new Map<string, MeshStandardMaterial>();
  /** One material for everything of a colour. */
  const paint = (colour: keyof OfficeColours, more: MeshStandardMaterialParameters = {}) => {
    const key = colour + JSON.stringify(more);
    const material = materials.get(key) ?? new MeshStandardMaterial({ color: colours[colour], roughness: 0.85, ...more });
    materials.set(key, material);
    return material;
  };
  const box = (width: number, height: number, depth: number, material: Material, round = 0.05) =>
    new Mesh(round > 0 ? new RoundedBoxGeometry(width, height, depth, 3, Math.min(round, width / 2.01, height / 2.01, depth / 2.01)) : new BoxGeometry(width, height, depth), material);
  const tube = (top: number, bottom: number, height: number, material: Material, sides = 28) => new Mesh(new CylinderGeometry(top, bottom, height, sides), material);
  const ball = (radius: number, material: Material) => new Mesh(new SphereGeometry(radius, 24, 16), material);
  /** Puts something somewhere, where it casts a shadow and catches those of others. */
  const put = <T extends Object3D>(parent: Object3D, thing: T, x: number, y: number, z: number): T => {
    thing.position.set(x, y, z);
    thing.traverse((part) => {
      if (part instanceof Mesh && !part.material.transparent) part.castShadow = part.receiveShadow = true;
    });
    parent.add(thing);
    return thing;
  };
  return { paint, box, tube, ball, put };
}
export type Parts = ReturnType<typeof createParts>;

/** A picture that is drawn with a pen, for on a wall, a screen or a face. */
export function drawPicture(width: number, height: number, draw: (pen: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width, height });
  const pen = canvas.getContext("2d")!;
  draw(pen);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return { pen, texture };
}
