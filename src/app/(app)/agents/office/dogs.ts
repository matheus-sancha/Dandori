import { ExtrudeGeometry, Group, MathUtils, Mesh, Shape, TorusGeometry, Vector3, type Object3D } from "three";
import type { OfficeColours } from "./colours";
import type { Parts } from "./parts";
import { dogHomes, findWayBetween, listSpots, type DogName, type Spot } from "./plan";

/** What a dog looks like. */
type Coat = { fur: keyof OfficeColours; chest: keyof OfficeColours; paws: keyof OfficeColours; tail: keyof OfficeColours; eyes: keyof OfficeColours; isLongHaired: boolean; hasBandana: boolean };

/** What each dog looks like, and how many metres it walks in a second. */
const dogs: { name: DogName; coat: Coat; pace: number }[] = [
  { name: "Brigitte", coat: { fur: "black", chest: "grey-fur", paws: "grey-fur", tail: "black", eyes: "leather", isLongHaired: false, hasBandana: true }, pace: 2.1 },
  { name: "Thor", coat: { fur: "gold-fur", chest: "light-fur", paws: "light-fur", tail: "light-fur", eyes: "black", isLongHaired: true, hasBandana: false }, pace: 2.5 },
];

/** How high the hips are and how far everything is turned. The front legs reach the floor by themselves, unless they lie. */
const poses = {
  walk: { hips: 0.5, back: 0, hindLegs: 0, thighs: 0.45, frontLegs: 0, head: 0, nod: 0 },
  sit: { hips: 0.25, back: 0.66, hindLegs: 1.5, thighs: 0.1, frontLegs: 0, head: 0, nod: 0 },
  lie: { hips: 0.23, back: 0, hindLegs: 1.5, thighs: 0.1, frontLegs: 1.4, head: -0.24, nod: 0.12 },
};
const legLength = 0.45;
const shoulder = { y: -0.05, z: 0.6 };

/** Makes a dog of about a metre long, which looks to the front and stands on the floor. */
export function makeDog({ paint, box, tube, ball, put }: Parts, coat: Coat) {
  const fur = paint(coat.fur);
  const root = new Group();
  const torso = new Group();
  put(torso, box(0.44, 0.46, 1.02, fur, 0.2), 0, 0, 0.28);
  put(torso, box(0.48, 0.52, 0.5, fur, 0.22), 0, 0, 0.5);
  put(torso, box(coat.isLongHaired ? 0.36 : 0.24, 0.4, 0.2, paint(coat.chest), 0.09), 0, -0.04, 0.71);
  for (const side of [-1, 1]) put(torso, ball(0.2, fur), side * 0.13, -0.03, -0.03).scale.set(0.75, 1.1, 1.1);
  if (coat.isLongHaired) put(torso, box(0.38, 0.14, 0.72, paint(coat.chest), 0.06), 0, -0.2, 0.28);
  root.add(torso);

  const makeLeg = (parent: Object3D, x: number, y: number, z: number) => {
    const leg = new Group();
    put(leg, box(0.15, legLength, 0.17, fur, 0.06), 0, -legLength / 2 + 0.02, 0);
    put(leg, box(0.17, 0.12, 0.25, paint(coat.paws), 0.055), 0, -legLength + 0.06, 0.04);
    return put(parent, leg, x, y, z);
  };
  const frontLegs = [-0.13, 0.13].map((x) => makeLeg(torso, x, shoulder.y, shoulder.z));
  const hindLegs = [-0.15, 0.15].map((x) => makeLeg(root, x, 0, 0));

  const head = put(torso, new Group(), 0, 0.14, 0.68);
  put(head, box(0.27, 0.36, 0.27, fur, 0.12), 0, 0.06, -0.02);
  put(head, box(0.45, 0.4, 0.42, fur, 0.17), 0, 0.32, 0.1);
  put(head, box(0.25, 0.2, 0.3, coat.isLongHaired ? paint(coat.chest) : fur, 0.09), 0, 0.25, 0.37);
  put(head, box(0.19, 0.06, 0.2, fur, 0.03), 0, 0.135, 0.35);
  const tongue = put(head, box(0.1, 0.025, 0.16, paint("pink"), 0.012), 0, 0.165, 0.45);
  tongue.rotation.x = 0.35;
  put(head, ball(0.055, paint(coat.isLongHaired ? "black" : "dark-screen", { roughness: 0.3 })), 0, 0.315, 0.52).scale.set(1.2, 0.85, 0.7);
  const eyes = [-1, 1].map((side) => {
    const open = put(head, new Group(), side * 0.115, 0.37, 0.285);
    put(open, ball(0.042, paint(coat.eyes, { roughness: 0.25 })), 0, 0, 0);
    put(open, ball(0.03, paint("black", { roughness: 0.2 })), 0, 0, 0.018);
    put(open, ball(0.012, paint("trim", { roughness: 0.2 })), 0.012, 0.016, 0.04);
    const closed = put(head, new Mesh(new TorusGeometry(0.038, 0.009, 6, 12, Math.PI), paint(coat.isLongHaired ? "black" : "grey-fur")), side * 0.115, 0.38, 0.312);
    closed.rotation.z = Math.PI;
    return { open, closed };
  });
  const ears = [-1, 1].map((side) => {
    const ear = put(head, new Group(), side * 0.195, 0.42, 0.06);
    put(ear, box(0.075, 0.34, 0.22, fur, 0.036), side * 0.03, -0.14, 0);
    return ear;
  });

  const tail = put(torso, new Group(), 0, 0.12, -0.2);
  const pieces = 15;
  for (let piece = 0; piece < pieces; piece++) {
    const along = piece / (pieces - 1);
    const thick = coat.isLongHaired ? 0.045 + Math.sin(along * Math.PI) * 0.055 : 0.05 - along * 0.025;
    const colour = along < 0.25 ? coat.fur : along > 0.85 ? coat.paws : coat.tail;
    put(tail, ball(thick, paint(colour)), 0, along * 0.27 + along * along * 0.1, -along * 0.38);
  }
  const bandana = coat.hasBandana ? makeBandana() : null;
  if (bandana) put(head, bandana.whole, 0, 0, 0);

  /** A red cloth with sunflowers round the neck, and a tag in the shape of a bone. */
  function makeBandana() {
    const whole = new Group();
    const red = paint("red");
    put(whole, tube(0.19, 0.22, 0.1, red), 0, 0.05, -0.01);
    const corner = new Shape();
    corner.moveTo(-0.23, 0.05);
    corner.lineTo(0.23, 0.05);
    corner.lineTo(0, -0.33);
    const cloth = new Group();
    put(cloth, new Mesh(new ExtrudeGeometry(corner, { depth: 0.014, bevelSize: 0.008, bevelThickness: 0.008 }), red), 0, 0, 0);
    for (const [x, y] of [[-0.13, -0.02], [0.13, -0.02], [0, -0.07], [0.02, -0.21]] as const) {
      put(cloth, tube(0.05, 0.05, 0.012, paint("yellow"), 9), x, y, 0.024).rotation.x = Math.PI / 2;
      put(cloth, tube(0.022, 0.022, 0.016, paint("leather"), 12), x, y, 0.026).rotation.x = Math.PI / 2;
    }
    put(cloth, box(0.07, 0.03, 0.014, paint("trim"), 0), 0, 0.02, 0.035);
    for (const x of [-0.035, 0.035]) for (const y of [0.007, 0.033]) put(cloth, ball(0.018, paint("trim")), x, y, 0.035);
    put(whole, cloth, 0, 0.05, 0.19);
    return { whole, cloth };
  }

  const now = { ...poses.walk };
  return {
    root,
    /** Moves it to what it does. `step` is how far it has walked, in metres, and `part` how much of the way to another pose it goes, where 1 is at once. */
    pose(doing: keyof typeof poses, moment: number, step: number, part: number) {
      for (const key of Object.keys(now) as (keyof typeof now)[]) now[key] += (poses[doing][key] - now[key]) * part;
      const isWalking = doing === "walk";
      const stride = (leg: number) => (isWalking ? Math.sin(step * 6.5 + (leg % 2) * Math.PI) * 0.55 : 0);
      torso.position.set(0, now.hips + (isWalking ? Math.abs(Math.sin(step * 6.5)) * 0.03 : 0), -0.33);
      torso.rotation.x = -now.back;
      const shoulderHeight = now.hips + Math.sin(now.back) * shoulder.z + Math.cos(now.back) * shoulder.y;
      frontLegs.forEach((leg, index) => {
        leg.rotation.x = now.back - now.frontLegs + stride(index);
        leg.scale.y = MathUtils.lerp(shoulderHeight / legLength, 1, now.frontLegs / poses.lie.frontLegs);
      });
      hindLegs.forEach((leg, index) => {
        leg.position.set(index === 0 ? -0.15 : 0.15, now.thighs, -0.33);
        leg.rotation.x = -now.hindLegs + stride(index + 1);
      });
      // Who lies down sleeps, and breathes slowly.
      const isAsleep = doing === "lie";
      const breath = Math.sin(moment * 1.7) * 0.012;
      torso.scale.y = 1 + (isAsleep ? breath : 0);
      head.position.y = 0.14 + now.head;
      head.rotation.set(now.back + now.nod + (isWalking ? Math.sin(step * 6.5) * 0.04 : 0), doing === "sit" ? Math.sin(moment * 0.6) * 0.45 : 0, doing === "sit" ? Math.sin(moment * 0.37) * 0.14 : 0);
      const isShut = isAsleep || (moment + 1) % 4 < 0.12;
      for (const { open, closed } of eyes) [open.visible, closed.visible] = [!isShut, isShut];
      tongue.visible = !isAsleep;
      // The cloth hangs down, or lies on the floor in front of who lies down.
      if (bandana) bandana.cloth.rotation.x = -0.12 - (now.frontLegs / poses.lie.frontLegs) * 1.2;
      ears.forEach((ear, index) => (ear.rotation.z = (index === 0 ? -1 : 1) * (0.14 + (isWalking ? Math.abs(Math.sin(step * 6.5)) * 0.2 : 0))));
      tail.rotation.set(isAsleep ? -1.1 : 0, isAsleep ? 0.5 : Math.sin(moment * (isWalking ? 11 : 7)) * 0.5, 0);
    },
  };
}

/** Chooses where to go next: anywhere else, but not where the other dog is or goes. `chance` is from 0 to 1. */
export function chooseSpot(spots: Spot[], taken: string[], chance: number): Spot {
  const free = spots.filter(({ name }) => !taken.includes(name));
  return free[Math.min(free.length - 1, Math.floor(chance * free.length))]!;
}

/** Brings the dogs, which have a rest somewhere, walk to somewhere else, and so on. */
export function bringDogs(parts: Parts, scene: Object3D) {
  let rooms = 0;
  let spots: Spot[] = [];
  const pack = dogs.map(({ name, coat, pace }, index) => {
    const body = makeDog(parts, coat);
    scene.add(body.root);
    return { name, body, pace, spot: null as Spot | null, path: [] as Vector3[], at: body.root.position, step: 0, rested: 0, rest: 7 + index * 6 };
  });
  type Dog = (typeof pack)[number];

  const goHome = (dog: Dog) => {
    dog.spot = spots.find(({ name }) => name === dogHomes[dog.name])!;
    dog.path = [];
    dog.at.copy(dog.spot);
    dog.body.root.rotation.y = dog.spot.turn;
    dog.body.pose(dog.spot.rest, 0, 0, 1);
  };
  return {
    /** Tells them how many rooms there are. Who was on a floor or at a place that is gone is at home again. */
    setRooms(count: number) {
      if (count === rooms) return;
      rooms = count;
      spots = listSpots(count);
      for (const dog of pack) if (!dog.spot || dog.at.y > 0 || !spots.some(({ name }) => name === dog.spot!.name)) goHome(dog);
    },
    /** Lets time pass, and says whether one of them is on its way. */
    move(passed: number, moment: number): boolean {
      for (const dog of pack) {
        const { body, at, path } = dog;
        const next = path[0];
        if (next) {
          const way = next.clone().sub(at);
          const distance = way.length();
          const reach = dog.pace * passed;
          if (distance <= reach) at.copy(path.shift()!);
          else at.addScaledVector(way, reach / distance);
          dog.step += Math.min(distance, reach);
          if (distance > 0.05) turn(body.root, Math.atan2(way.x, way.z), passed * 6);
        } else {
          turn(body.root, dog.spot!.turn, passed * 4);
          dog.rested += passed;
          if (dog.rested > dog.rest) {
            const from = dog.spot!;
            dog.spot = chooseSpot(spots, pack.map(({ spot }) => spot!.name), Math.random());
            dog.path = findWayBetween(from, dog.spot, rooms).map(({ x, y, z }) => new Vector3(x, y, z));
            dog.rested = 0;
            dog.rest = 10 + Math.random() * 15;
          }
        }
        body.pose(dog.path.length > 0 ? "walk" : dog.spot!.rest, moment, dog.step, Math.min(1, passed * 5));
      }
      return pack.some(({ path }) => path.length > 0);
    },
    /** Where the name of each belongs. */
    list: () => pack.map(({ name, at, spot, path }) => ({ name: `dog ${name}`, x: at.x, y: at.y + (path.length === 0 && spot!.rest === "lie" ? 0.95 : 1.3), z: at.z })),
  };
}
const turn = (thing: Object3D, to: number, part: number) => {
  const from = thing.rotation.y;
  thing.rotation.y += Math.atan2(Math.sin(to - from), Math.cos(to - from)) * Math.min(1, part);
};
