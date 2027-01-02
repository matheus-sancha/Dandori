import { Group, Mesh, type AnimationClip, type BufferAttribute, type BufferGeometry, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { cells, type Cell, type Character, type Look } from "./clothes";

/* Opens the characters, which an artist made, and gives them other colours. Where they are from is in `characters/README.md`. */

const files: Record<Character, URL> = {
  "female-b": new URL("./characters/female-b.glb", import.meta.url),
  "female-c": new URL("./characters/female-c.glb", import.meta.url),
  "female-d": new URL("./characters/female-d.glb", import.meta.url),
  "female-e": new URL("./characters/female-e.glb", import.meta.url),
  "female-f": new URL("./characters/female-f.glb", import.meta.url),
  "male-a": new URL("./characters/male-a.glb", import.meta.url),
  "male-b": new URL("./characters/male-b.glb", import.meta.url),
  "male-c": new URL("./characters/male-c.glb", import.meta.url),
  "male-d": new URL("./characters/male-d.glb", import.meta.url),
  "male-e": new URL("./characters/male-e.glb", import.meta.url),
  "male-f": new URL("./characters/male-f.glb", import.meta.url),
  viewer: new URL("./characters/viewer.glb", import.meta.url),
};

/** Opens all characters. Gives a way to get one of them with a look, and the movements that it knows. */
export async function openCharacters() {
  const loader = new GLTFLoader();
  const opened = new Map(
    await Promise.all(Object.entries(files).map(async ([name, { href }]) => [name as Character, await loader.loadAsync(href)] as const)),
  );
  /** The shapes in other colours, each made once. */
  const shapes = new Map<string, BufferGeometry>();

  return (look: Look): { model: Object3D; moves: AnimationClip[] } => {
    const { scene, animations } = opened.get(look.character)!;
    const model = clone(scene);
    model.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      const changes = part.name === "head-mesh" ? look.head : look.body;
      const key = [look.character, part.name, ...changes].join();
      part.geometry = shapes.get(key) ?? recolour(part.geometry, changes);
      shapes.set(key, part.geometry);
      part.castShadow = part.receiveShadow = true;
      // What is around it is measured before it moves.
      part.frustumCulled = false;
    });
    return { model: new Group().add(model), moves: animations };
  };
}
export type Characters = Awaited<ReturnType<typeof openCharacters>>;

/** The same shape, of which everything in one colour has another. A corner has its colour from a place in a picture. */
function recolour(shape: BufferGeometry, changes: [Cell, Cell][]): BufferGeometry {
  const own = shape.clone();
  const places = own.getAttribute("uv") as BufferAttribute;
  const wanted = new Map(changes.map(([from, to]) => [cells[from].join(), cells[to]]));
  for (let corner = 0; corner < places.count; corner++) {
    const [across, down] = [places.getX(corner) * 8, places.getY(corner) * 4];
    const [column, row] = [Math.floor(across), Math.floor(down)];
    const to = wanted.get([column, row].join());
    if (to) places.setXY(corner, (to[0] + across - column) / 8, (to[1] + down - row) / 4);
  }
  return own;
}
