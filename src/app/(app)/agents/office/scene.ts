import {
  MathUtils, Mesh, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer, type Group, type Material, type Object3D,
} from "three";
import { createBuilding, drawSurroundings } from "./building";
import type { Characters } from "./characters";
import type { Job } from "./clothes";
import type { OfficeColours, RoomColour } from "./colours";
import { bringCoffee } from "./coffee";
import { bringDogs } from "./dogs";
import { createFigures, lift, pose, type Body } from "./figures";
import { ballAt, ballSize, besideBall, playerAt, swingArm } from "./games";
import { createParts } from "./parts";
import {
  atDesk, atLeadsDesk, atOwnDesk, atTable, besideDesk, cornerOf, countColumns, findWay, front, inLounge, leadsDesk, mostAtTable, outline, ownDesk, paperOnDesk, paperOnOwnDesk, paperOnTable, pingPong, room,
  wallHeight, type Place, type Point, type Pose,
} from "./plan";
import { drawScreen, round } from "./screens";
import { isDesigner, isGuard, type Figure, type Screen } from "./rooms";

/** Who is where in the office, and what they do. */
export type OfficeState = {
  rooms: ({
    id: string;
    colour: RoomColour;
    screen: Screen;
    /** Who sits at the desk, and whether there is nothing to do there but wait. */
    maker: Figure;
    isWaiting: boolean;
    /** Who stands at the table. */
    others: Figure[];
    /** A pull request, which the reviewers have on the table. */
    paper: { id: string; isReviewed: boolean } | null;
  } | null)[];
  lounge: Figure[];
  /** The Lead, and the room that it went to. */
  lead: { figure: Figure; room: number | null } | null;
  /** The pull requests on the viewer's desk. */
  onOwnDesk: { id: string; colour: RoomColour }[];
  /** How everyone looks, by the name of their place. */
  looks: Record<string, number>;
  /** The place of who was clicked. The camera is closer to them, and goes along when they walk. */
  chosen: string | null;
};

/** Where something is in the picture, in pixels. What belongs there is known by its name. A person also has a height. */
export type Mark = { name: string; x: number; y: number; height?: number };

type OfficeOptions = {
  colours: OfficeColours;
  characters: Characters;
  isDark: boolean;
  /** Nothing moves for someone who wants less motion. */
  isStill: boolean;
  onMarks: (marks: Mark[]) => void;
};

type Walker = { figure: Figure; body: Body; at: Vector3; turn: number; path: Vector3[]; doing: Pose; goal: Place; isLeaving: boolean; offset: number };
type Paper = { sheet: Group; from: Vector3; to: Vector3; progress: number };

/** From where one looks at the office: how far from the right, how high and through which lens, in degrees. A wide one is seen more from the front. */
const view = { angle: 13, angleWhenWide: 8, height: 40, lens: 17 };
/** How much of the picture stays free at the sides, below and above, where the names of the rooms are. */
const margin = { side: 0.03, below: 0.07, above: 0.13 };
/** Which part of the way to the office the camera keeps when it is close to someone. */
const closeBy = 0.55;
/** Metres in a second. */
const pace = 4.6;
/** Milliseconds between two pictures. Three that are slow are enough to stand still, and so is one that is far too slow. */
const tooSlow = { thrice: 400, once: 1_200 };

/** What someone is dressed for. */
const jobOf = (figure: Figure): Job => (isDesigner(figure) ? "Designer" : isGuard(figure) ? "Guard" : figure.icon);
const vector = ({ x, y, z }: Point) => new Vector3(x, y, z);
/** The shortest way to turn from one direction to another. */
const turnBetween = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Draws the office on a canvas, and keeps it alive until it is taken down. Throws when the browser can't draw in 3D. */
export function createOffice(canvas: HTMLCanvasElement, { colours, characters, isDark, isStill: isAskedToBeStill, onMarks }: OfficeOptions) {
  let isStill = isAskedToBeStill;
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = isDark ? 1.05 : 1;
  const scene = new Scene();
  const camera = new PerspectiveCamera(view.lens, 1.7, 1, 400);
  const parts = createParts(colours);
  const figures = createFigures(parts, characters);
  const surroundings = drawSurroundings(colours, isDark);

  const put = (thing: Object3D, { x, y, z }: Point) => {
    thing.position.set(x, y, z);
    scene.add(thing);
  };
  const viewer = figures.makePerson("viewer");
  viewer.root.scale.setScalar(1.05);
  put(viewer.root, { ...atOwnDesk, y: lift[atOwnDesk.pose] });
  const drink = bringCoffee(viewer, parts);
  const poseViewer = (moment: number) => {
    pose(viewer, atOwnDesk.pose, moment, 1);
    // They look up from their laptop, so that their face can be seen from above.
    viewer.head.rotateX(-0.22);
    drink(moment);
  };
  poseViewer(0);
  const dogs = bringDogs(parts, scene);

  let state: OfficeState = { rooms: [], lounge: [], lead: null, onOwnDesk: [], looks: {}, chosen: null };
  let house: ReturnType<typeof createBuilding> | null = null;
  /** How brightly each room is lit. */
  let lit: number[] = [];
  let isFirst = true;
  const walkers = new Map<string, Walker>();
  const papers = new Map<string, Paper>();

  function update(next: OfficeState) {
    const isGrown = state.rooms.length !== next.rooms.length;
    state = next;
    if (isGrown) {
      if (house) {
        scene.remove(house.building);
        takeDown(house.building);
      }
      house = createBuilding({ parts, colours, isDark, ...surroundings }, next.rooms.length);
      scene.add(house.building);
      dogs.setRooms(next.rooms.length);
      lit = next.rooms.map((project, index) => lit[index] ?? (isFirst && project ? 1 : 0));
    }
    next.rooms.forEach((project, index) => {
      house!.paintRoom(index, project?.colour ?? null);
      house!.setDesk(index, project !== null && isDesigner(project.maker));
    });
    house!.pointOut(next.lead?.room ?? null);
    placeWalkers();
    placePapers();
    if (isGrown) aim();
    isFirst = false;
    wake();
  }

  function placeWalkers() {
    const wanted = new Set<string>();
    const count = state.rooms.length;
    const seatOf = ({ id }: Figure) => inLounge(Math.max(0, state.lounge.findIndex((figure) => figure.id === id)), state.lounge.length);
    /** Sends someone to a place. Who wasn't there yet comes from the lounge. */
    const send = (name: string, figure: Figure, goal: Place, isLead = false) => {
      wanted.add(name);
      const known = walkers.get(name);
      if (!known) {
        const isInPlace = isFirst || isStill || isLead || goal.room === null;
        const from = isInPlace ? goal : seatOf(figure);
        const body = figures.makePerson(isLead ? "Lead" : jobOf(figure), isLead ? 0 : state.looks[name]);
        const path = isInPlace ? [] : findWay(from, goal, count).map(vector);
        walkers.set(name, { figure, body, at: vector(from), turn: from.turn, path, doing: from.pose, goal, isLeaving: false, offset: walkers.size * 1.7 });
        put(body.root, from);
        return;
      }
      const isElsewhere = known.goal.x !== goal.x || known.goal.y !== goal.y || known.goal.z !== goal.z;
      if (isElsewhere || known.isLeaving) {
        if (isStill) known.at.copy(vector(goal));
        else known.path = findWay({ ...known.goal, ...pick(known.at) }, goal, count).map(vector);
      }
      known.isLeaving = false;
      known.goal = goal;
    };

    state.rooms.forEach((project, index) => {
      if (!project) return;
      const { id, maker, others, isWaiting } = project;
      send(`${id}/${maker.id}`, maker, atDesk(index, isWaiting));
      others.slice(0, mostAtTable).forEach((other, place, { length }) => send(`${id}/${other.id}`, other, atTable(index, place, length)));
    });
    if (state.lead) send("lead", state.lead.figure, state.lead.room === null ? atLeadsDesk : besideDesk(state.lead.room), true);
    state.lounge.forEach((figure, seat) => {
      // Who is still on the way back isn't there yet.
      const isOnTheWay = [...walkers].some(([name, walker]) => walker.figure.id === figure.id && name.includes("/") && !name.startsWith("lounge/"));
      if (!isOnTheWay) send(`lounge/${figure.id}`, figure, inLounge(seat, state.lounge.length));
    });

    for (const [name, walker] of walkers) {
      if (wanted.has(name) || walker.isLeaving) continue;
      if (isStill || walker.goal.room === null || walker.goal.room >= count) {
        remove(name);
        continue;
      }
      const seat = seatOf(walker.figure);
      walker.isLeaving = true;
      walker.path = findWay({ ...walker.goal, ...pick(walker.at) }, seat, count).map(vector);
      walker.goal = seat;
    }
  }

  const pick = ({ x, y, z }: Vector3) => ({ x, y, z });
  function remove(name: string) {
    scene.remove(walkers.get(name)!.body.root);
    walkers.delete(name);
  }

  function placePapers() {
    const wanted = new Map<string, { from: Point; to: Point; colour: RoomColour }>();
    state.rooms.forEach((project, index) => {
      if (project?.paper) wanted.set(project.paper.id, { from: paperOnDesk(index), to: project.paper.isReviewed ? paperOnTable(index) : paperOnDesk(index), colour: project.colour });
    });
    state.onOwnDesk.forEach(({ id, colour }, index) => wanted.set(id, { from: paperOnOwnDesk(index), to: paperOnOwnDesk(index), colour }));
    for (const [id, { sheet }] of papers) {
      if (wanted.has(id)) continue;
      scene.remove(sheet);
      papers.delete(id);
    }
    for (const [id, { from, to, colour }] of wanted) {
      const known = papers.get(id);
      if (!known) {
        const isInPlace = isFirst || isStill;
        const sheet = figures.makePaper(colour);
        put(sheet, isInPlace ? to : from);
        papers.set(id, { sheet, from: vector(from), to: vector(to), progress: isInPlace ? 1 : 0 });
      } else if (!known.to.equals(vector(to))) {
        papers.set(id, { ...known, from: known.sheet.position.clone(), to: vector(to), progress: isStill ? 1 : 0 });
        if (isStill) known.sheet.position.copy(vector(to));
      }
    }
  }

  // The camera looks at the whole office, and steps back when that grows.
  let width = 0;
  let height = 0;
  const look = { at: new Vector3(), distance: 0 };
  const goal = { at: new Vector3(), distance: 0 };
  const setCamera = ({ at, distance }: typeof look) => {
    const angle = MathUtils.degToRad(countColumns(state.rooms.length) > 3 ? view.angleWhenWide : view.angle);
    const direction = new Vector3().setFromSphericalCoords(1, MathUtils.degToRad(90 - view.height), angle);
    camera.position.copy(at).addScaledVector(direction, distance);
    camera.lookAt(at);
    camera.updateMatrixWorld();
  };
  /** Finds from where everything just fits, by looking a few times and moving to what was off. */
  function aim() {
    if (!width || state.rooms.length === 0) return;
    const corners = outline(state.rooms.length).map(vector);
    goal.at.copy(corners.reduce((sum, corner) => sum.add(corner), new Vector3()).divideScalar(corners.length));
    goal.distance = 60;
    const right = new Vector3();
    const up = new Vector3();
    for (let turn = 0; turn < 8; turn++) {
      setCamera(goal);
      const seen = corners.map((corner) => corner.clone().project(camera));
      const [left, far, low, high] = [
        Math.min(...seen.map(({ x }) => x)), Math.max(...seen.map(({ x }) => x)), Math.min(...seen.map(({ y }) => y)), Math.max(...seen.map(({ y }) => y)),
      ];
      const size = Math.max((far - left) / (2 - 4 * margin.side), (high - low) / (2 - 2 * margin.below - 2 * margin.above));
      const half = Math.tan((camera.fov * Math.PI) / 360) * goal.distance;
      camera.matrixWorld.extractBasis(right, up, new Vector3());
      goal.at.addScaledVector(right, ((left + far) / 2) * half * camera.aspect);
      goal.at.addScaledVector(up, ((low + high) / 2 + (margin.above - margin.below) * size) * half);
      goal.distance *= size;
    }
    if (look.distance === 0 || isStill) {
      look.at.copy(goal.at);
      look.distance = goal.distance;
    }
    wake();
  }

  function resize(newWidth: number, newHeight: number) {
    if (newWidth === 0 || newHeight === 0) return;
    [width, height] = [newWidth, newHeight];
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    look.distance = 0;
    aim();
  }

  /** Everything that has words beside it. */
  function listMarks(): Mark[] {
    const mark = (name: string, x: number, y: number, z: number): Mark => {
      const { x: across, y: up } = new Vector3(x, y, z).project(camera);
      return { name, x: ((across + 1) / 2) * width, y: ((1 - up) / 2) * height };
    };
    return [
      ...state.rooms.map((_, index) => {
        const { x, y, z } = cornerOf(index);
        return mark(`room ${index}`, x + room.width / 2, y + wallHeight + 0.15, z);
      }),
      mark("lounge", 5.3, 0, front + 0.3),
      mark("lead's desk", leadsDesk.x, 0, front + 0.3),
      mark("own office", ownDesk.x, 0, front + 0.3),
      ...[...walkers].map(([name, walker]) => {
        const { x, y, z } = walker.body.root.position;
        const top = mark(placeOf(name, walker), x, y + 2.15, z);
        return { ...top, height: mark("", x, y, z).y - top.y };
      }),
      ...dogs.list().map(({ name, x, y, z }) => mark(name, x, y, z)),
      ...[...papers].filter(([, { progress }]) => progress === 1).map(([id, { sheet }]) => mark(`paper ${id}`, sheet.position.x, sheet.position.y + 0.1, sheet.position.z + 0.55)),
    ];
  }

  /** Who walks back to the lounge belongs there already. */
  const placeOf = (name: string, { figure, isLeaving }: Walker) => (isLeaving ? `lounge/${figure.id}` : name);
  /** Where the camera should be now. */
  function findView(): typeof look {
    const chosen = state.chosen && [...walkers].find(([name, walker]) => placeOf(name, walker) === state.chosen)?.[1];
    return chosen ? { at: chosen.at.clone().setY(chosen.at.y + 1), distance: goal.distance * closeBy } : goal;
  }

  let clock = 0;
  let last = 0;
  let frame = 0;
  let pause = 0;
  let isShown = true;
  let lastPicture = -1;
  let mustDrawScreens = true;
  let pictures = 0;
  let slowPictures = 0;

  /** Puts everything where it was going, and from then on draws only what changed. */
  function standStill() {
    isStill = true;
    for (const name of [...walkers.keys()]) remove(name);
    for (const { sheet } of papers.values()) scene.remove(sheet);
    papers.clear();
    isFirst = true;
    update(state);
  }

  function draw(now: number) {
    frame = 0;
    if (!isShown || !width || !house) return;
    // A computer that can't keep up, such as one without a graphics card, has better things to do than this.
    // The first picture is always slow, because everything has to get to the graphics card.
    const wait = pictures++ > 1 && last ? now - last : 0;
    slowPictures = wait > tooSlow.thrice ? slowPictures + 1 : 0;
    if (!isStill && (slowPictures === 3 || wait > tooSlow.once)) return standStill();
    const passed = Math.min(0.06, last ? (now - last) / 1000 : 0.016);
    last = now;
    if (!isStill) clock += passed;
    /** How far something gets in this picture that slows down towards its end. */
    const near = (speed: number) => (isStill ? 1 : Math.min(1, passed * speed));

    const wanted = findView();
    look.at.lerp(wanted.at, near(3));
    look.distance += (wanted.distance - look.distance) * near(3);
    setCamera(look);
    let isMoving = Math.abs(wanted.distance - look.distance) > 0.02 || look.at.distanceTo(wanted.at) > 0.02;
    for (const [name, walker] of walkers) if (moveWalker(name, walker, passed, near)) isMoving = true;
    if (playGames()) isMoving = true;
    if (!isStill && dogs.move(passed, clock)) isMoving = true;
    poseViewer(clock);
    for (const paper of papers.values()) {
      if (paper.progress === 1) continue;
      isMoving = true;
      movePaper(paper, passed);
    }

    const picture = Math.floor(clock * 20);
    const mustDraw = picture !== lastPicture || mustDrawScreens;
    state.rooms.forEach((project, index) => {
      const wanted = project ? 1 : 0;
      if (Math.abs(wanted - lit[index]!) > 0.01) isMoving = true;
      lit[index]! += (wanted - lit[index]!) * near(4);
      house!.lightRoom(index, lit[index]!);
      if (!mustDraw) return;
      const { pen, texture } = house!.screens[index]!;
      drawScreen(pen, project?.screen ?? null, isStill ? 0.9 : (clock / round + index * 0.37) % 1, colours);
      texture.needsUpdate = true;
    });
    if (mustDraw) house.television.show(clock, whoIs("play").length);
    lastPicture = picture;
    mustDrawScreens = false;

    // The words come first, because the first picture can take a while.
    onMarks(listMarks());
    renderer.render(scene, camera);
    if (isStill) return;
    // Without anyone at work only heads turn and tails wag a little, for which fewer pictures are enough.
    if (isMoving || state.rooms.some(Boolean)) frame = requestAnimationFrame(draw);
    else pause = window.setTimeout(wake, 70);
  }

  /** Moves someone along their path, and says whether they are still on their way. */
  function moveWalker(name: string, walker: Walker, passed: number, near: (speed: number) => number): boolean {
    const { body, at, path, goal } = walker;
    const next = path[0];
    if (next) {
      const way = next.clone().sub(at);
      const distance = way.length();
      if (distance <= pace * passed) at.copy(path.shift()!);
      else at.addScaledVector(way, (pace * passed) / distance);
      if (distance > 0.05) walker.turn += turnBetween(walker.turn, Math.atan2(way.x, way.z)) * near(10);
      if (path.length === 0 && walker.isLeaving) {
        remove(name);
        // They are back in the lounge.
        placeWalkers();
        return true;
      }
    } else walker.turn += turnBetween(walker.turn, goal.turn) * near(8);
    walker.doing = path.length > 0 ? "walk" : goal.pose;
    const moment = clock + walker.offset;
    body.root.position.set(at.x, at.y + lift[walker.doing], at.z);
    body.root.rotation.y = walker.turn;
    pose(body, walker.doing, moment, near(12));
    return path.length > 0;
  }

  /** Who is at a place where they do this, and not on their way any more. */
  const whoIs = (doing: Pose) => [...walkers.values()].filter((walker) => walker.doing === doing);

  /** Lets the ball go to and fro once there are two at the table, and says whether it does. */
  function playGames(): boolean {
    const { ball } = house!.pingPong;
    const players = whoIs("rally");
    const isPlaying = players.length === 2;
    if (isPlaying) {
      const { x, y, z } = ballAt(clock);
      ball.position.set(x, pingPong.high + ballSize + y, z);
      for (const { body, at } of players) {
        const isLeft = at.x < pingPong.x;
        const { side, swing } = playerAt(clock, isLeft);
        body.root.position.z = pingPong.z + side - besideBall;
        swingArm(body.arms, isLeft, swing);
      }
    } else ball.position.set(0.5, pingPong.high + ballSize, 0.3);
    return isPlaying;
  }

  function movePaper(paper: Paper, passed: number) {
    const { sheet, from, to } = paper;
    const isFar = from.distanceTo(to) > 5;
    paper.progress = Math.min(1, paper.progress + passed / (isFar ? 1.7 : 0.9));
    const part = paper.progress ** 2 * (3 - 2 * paper.progress);
    sheet.position.lerpVectors(from, to, part);
    sheet.position.y += Math.sin(Math.PI * part) * (isFar ? 3.4 : 1.3);
    sheet.rotation.set(Math.sin(Math.PI * part) * 0.9, part * Math.PI * 2, 0);
  }

  function wake() {
    mustDrawScreens = true;
    clearTimeout(pause);
    if (!frame && isShown) frame = requestAnimationFrame(draw);
  }

  /** Stops drawing while nobody can see it. */
  function show(isVisible: boolean) {
    isShown = isVisible;
    last = 0;
    if (isVisible) return wake();
    cancelAnimationFrame(frame);
    clearTimeout(pause);
    frame = 0;
  }

  return {
    update,
    resize,
    show,
    remove() {
      show(false);
      takeDown(scene);
      renderer.dispose();
    },
  };
}
export type Office = ReturnType<typeof createOffice>;

/** Frees what the graphics card holds of something. Materials that are used again are sent there again. */
function takeDown(whole: Object3D) {
  whole.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    part.geometry.dispose();
    for (const material of [part.material].flat() as (Material & { map?: { dispose(): void } | null })[]) {
      material.map?.dispose();
      material.dispose();
    }
  });
}
