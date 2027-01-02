import {
  Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, PointLight, RepeatWrapping, type Object3D, type Texture,
} from "three";
import type { OfficeColours, RoomColour } from "./colours";
import { drawPicture, type Parts } from "./parts";
import { makePingPong, makeTelevision } from "./games";
import { makeOwnThings } from "./own-things";
import {
  cornerOf, countColumns, countFloors, desk, deskHeight, floorHeight, front, gameSofa, leadsDesk, leadsPlace, lounge, ownDesk, ownOffice, pingPong, room, rowDepth, stairs, table, wallHeight, widthOf,
} from "./plan";
import { screenSize } from "./screens";
import { createTools } from "./tools";

/** The pictures that are in every room, which are drawn once. */
export function drawSurroundings(colours: OfficeColours, isDark: boolean) {
  const boards = drawPicture(512, 512, (pen) => {
    pen.fillStyle = colours.floor;
    pen.fillRect(0, 0, 512, 512);
    pen.lineWidth = 2;
    pen.strokeStyle = "rgb(0 0 0 / 16%)";
    for (let row = 0; row < 8; row++) {
      for (let column = -1; column < 3; column++) {
        const board = [column * 256 + (row % 2) * 128, row * 64, 256, 64] as const;
        const shade = (row * 7 + column * 13 + 15) % 5;
        pen.fillStyle = shade < 2 ? "rgb(0 0 0 / 5%)" : shade < 4 ? "rgb(255 255 255 / 5%)" : "transparent";
        pen.fillRect(...board);
        pen.strokeRect(...board);
      }
    }
  }).texture;
  boards.wrapS = boards.wrapT = RepeatWrapping;
  return { boards, view: drawPicture(192, 192, (pen) => drawView(pen, colours, isDark)).texture };
}

type Setting = { parts: Parts; colours: OfficeColours; isDark: boolean; boards: Texture; view: Texture };

/** Puts up the building with this many rooms, and nobody in it. */
export function createBuilding({ parts, colours, isDark, boards, view }: Setting, roomCount: number) {
  const { paint, box, tube, ball, put } = parts;
  const { makeLaptop, makeDrawingBoard } = createTools(parts);
  const building = new Group();
  const add = <T extends Object3D>(thing: T, x: number, y: number, z: number) => put(building, thing, x, y, z);
  const width = widthOf(roomCount);
  const hasUpperFloor = countFloors(roomCount) > 1;

  // By day the sun lights everything. At night most of the light is from the lamps.
  building.add(new HemisphereLight(isDark ? 0xa9b0bd : 0xffffff, isDark ? 0x1b1512 : 0xd8c6b0, isDark ? 1.15 : 1.75));
  const sun = new DirectionalLight(isDark ? 0xc9d4ea : 0xfff3dd, isDark ? 0.9 : 2.3);
  const middle = hasUpperFloor ? (front - rowDepth) / 2 : front / 2;
  const reach = hasUpperFloor ? 23 : width / 2 + 5;
  sun.position.set(width / 2 - 9, 20, middle + 13);
  sun.target.position.set(width / 2, 0, middle);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach * 0.8, bottom: -reach * 0.8, near: 1, far: 60 });
  Object.assign(sun.shadow, { bias: -0.0006, normalBias: 0.03, radius: 4 });
  building.add(sun, sun.target);
  const lamp = (x: number, y: number, z: number, strength: number, reach: number) => {
    const light = new PointLight(0xffd9a3, strength, reach, 1.4);
    light.position.set(x, y, z);
    building.add(light);
    return light;
  };

  const layFloor = (x: number, y: number, z: number, floorWidth: number, floorDepth: number) => {
    const map = boards.clone();
    map.repeat.set(floorWidth / 3, floorDepth / 3);
    const material = new MeshStandardMaterial({ map, roughness: 0.8 });
    const floor = new Mesh(new PlaneGeometry(floorWidth, floorDepth), material);
    floor.rotation.x = -Math.PI / 2;
    add(floor, x + floorWidth / 2, y + 0.012, z + floorDepth / 2).castShadow = false;
    return material;
  };
  const glass = new MeshStandardMaterial({ color: colours.glass, transparent: true, opacity: isDark ? 0.13 : 0.28, roughness: 0.1, depthWrite: false });
  /** A low wall of glass, along x or along z. */
  const addGlass = (x: number, y: number, z: number, length: number, high: number, isAlongZ = false) => {
    const wall = new Group();
    put(wall, box(length, high, 0.05, glass, 0), 0, high / 2, 0);
    for (const bar of [0.04, high]) put(wall, box(length, 0.07, 0.09, paint("metal"), 0.02), 0, bar, 0);
    for (const end of [-length / 2, length / 2]) put(wall, box(0.09, high, 0.09, paint("metal"), 0.02), end, high / 2, 0);
    if (isAlongZ) wall.rotation.y = Math.PI / 2;
    add(wall, isAlongZ ? x : x + length / 2, y, isAlongZ ? z + length / 2 : z);
  };
  const addPlant = (x: number, y: number, z: number, scale: number) => {
    const plant = new Group();
    put(plant, tube(0.3, 0.22, 0.5, paint("pot")), 0, 0.25, 0);
    for (let index = 0; index < 9; index++) {
      const leaf = ball(0.24, paint(index % 2 ? "leaf" : "dark-leaf"));
      const [around, tilt] = [(index / 9) * Math.PI * 2, index % 3 === 0 ? 0.15 : 0.55];
      leaf.scale.set(0.45, 1.9, 0.18);
      leaf.rotation.set(Math.cos(around) * tilt, -around, Math.sin(around) * tilt);
      put(plant, leaf, Math.sin(around) * tilt * 0.35, 0.85 + (index % 3) * 0.1, Math.cos(around) * tilt * 0.35);
    }
    plant.scale.setScalar(scale);
    add(plant, x, y, z);
  };
  /** A table lamp, of which the shade shines as much as its room is lit. */
  const addDeskLamp = (x: number, y: number, z: number, scale: number, strength: number) => {
    const shade = new MeshStandardMaterial({ color: colours.lamp, emissive: 0xffc76b, emissiveIntensity: strength });
    const whole = new Group();
    put(whole, tube(0.16, 0.18, 0.05, paint("metal")), 0, 0.02, 0);
    put(whole, tube(0.03, 0.03, 0.6, paint("metal"), 8), 0, 0.32, 0);
    put(whole, tube(0.14, 0.27, 0.26, shade), 0, 0.67, 0);
    whole.scale.setScalar(scale);
    add(whole, x, y + deskHeight, z);
    return shade;
  };
  const addRoundTable = (x: number, y: number, z: number, radius: number, high: number) => {
    add(tube(radius, radius, 0.1, paint("wood"), 48), x, y + high - 0.05, z);
    add(tube(0.1, 0.14, high - 0.1, paint("metal")), x, y + (high - 0.1) / 2, z);
    add(tube(radius * 0.5, radius * 0.55, 0.06, paint("metal")), x, y + 0.05, z);
  };
  const addCup = (colour: keyof OfficeColours, x: number, y: number, z: number) => add(tube(0.1, 0.08, 0.2, paint(colour)), x, y + 0.1, z);
  // The ground, and the walls of each floor.
  const ground = hasUpperFloor ? front + rowDepth : front;
  add(box(width + 0.7 + (hasUpperFloor ? stairs : 0), 0.5, ground + 0.7, paint("ground"), 0.12), (width + (hasUpperFloor ? stairs : 0)) / 2, -0.26, front - ground / 2);
  add(box(width, 0.02, front, paint("aisle"), 0), width / 2, -0.005, front / 2);
  for (let floor = 0; floor < countFloors(roomCount); floor++) {
    const back = -floor * rowDepth;
    const y = floor * floorHeight;
    const deep = floor === 0 ? front : rowDepth - 0.2;
    add(box(width + 0.5, wallHeight, 0.22, paint("wall"), 0.03), width / 2, y + wallHeight / 2, back - 0.11);
    add(box(0.22, wallHeight, deep, paint("wall"), 0.03), -0.11, y + wallHeight / 2, back + deep / 2);
    add(box(width + 0.5, 0.18, 0.06, paint("dark-wood")), width / 2, y + 0.09, back + 0.03);
    add(box(0.06, 0.18, deep, paint("dark-wood")), 0.03, y + 0.09, back + deep / 2);
  }
  if (hasUpperFloor) {
    add(box(width, floorHeight - 0.02, rowDepth - 0.22, paint("wall"), 0), width / 2, floorHeight / 2 - 0.01, -rowDepth / 2 - 0.11);
    add(box(width, 0.02, rowDepth - 0.22, paint("aisle"), 0), width / 2, floorHeight - 0.005, -rowDepth / 2 - 0.11);
    addGlass(0, floorHeight, -0.2, width, 0.75);
    const steps = 14;
    for (let step = 1; step <= steps; step++) {
      const high = (floorHeight * step) / steps;
      add(box(stairs - 0.2, high, rowDepth / steps + 0.02, paint(step % 2 ? "wood" : "dark-wood"), 0.02), width + stairs / 2 + 0.1, high / 2, 7.9 - (rowDepth * (step - 0.5)) / steps);
    }
    add(box(stairs - 0.2, floorHeight, 1.5, paint("aisle"), 0.02), width + stairs / 2 + 0.1, floorHeight / 2, 7.9 - rowDepth - 0.75);
    // What isn't a room yet is a terrace.
    const last = cornerOf(roomCount - 1);
    for (let x = last.x + room.width; x < width; x += room.width) {
      for (const [dx, dz, scale] of [[1.2, 1.2, 1.4], [3.4, 0.9, 1.1], [6.8, 1.3, 1.5], [1.4, 5.6, 1], [6.6, 5.4, 1.2]] as const) addPlant(x + dx, last.y, last.z + dz, scale);
      addRoundTable(x + 4, last.y, last.z + 3.6, 0.9, 0.7);
    }
  }

  const rooms = Array.from({ length: roomCount }, (_, index) => {
    const { x: left, y, z: back } = cornerOf(index);
    const floor = layFloor(left, y, back, room.width, room.depth);
    const rug = new MeshStandardMaterial({ color: colours.rug, roughness: 1 });
    add(tube(2.05, 2.05, 0.05, rug, 48), left + table.x, y + 0.03, back + table.z);
    add(box(3.4, 0.05, 2.7, rug, 0.02), left + desk.x, y + 0.03, back + 3.3);

    add(box(1.76, 1.66, 0.1, paint("trim"), 0.03), left + 1.35, y + 1.65, back + 0.03);
    add(new Mesh(new PlaneGeometry(1.6, 1.5), new MeshBasicMaterial({ map: view, toneMapped: false })), left + 1.35, y + 1.65, back + 0.09).castShadow = false;
    add(box(0.05, 1.5, 0.05, paint("trim"), 0), left + 1.35, y + 1.65, back + 0.1);
    add(box(1.9, 0.07, 0.26, paint("trim"), 0.02), left + 1.35, y + 0.83, back + 0.12);

    const wall = new MeshStandardMaterial({ color: colours.wall, roughness: 0.9 });
    add(box(4.5, wallHeight - 0.25, 0.06, wall, 0.02), left + 5, y + wallHeight / 2 + 0.1, back + 0.03);
    add(box(3.5, 1.78, 0.1, paint("dark-screen"), 0.06), left + 5, y + 1.72, back + 0.1);
    const screen = drawPicture(screenSize.width, screenSize.height, () => {});
    const shown = new MeshBasicMaterial({ map: screen.texture, toneMapped: false });
    add(new Mesh(new PlaneGeometry(3.34, 1.6), shown), left + 5, y + 1.72, back + 0.16);

    const [deskX, deskZ] = [left + desk.x, back + desk.z];
    add(box(2.7, 0.1, 1.15, paint("wood"), 0.04), deskX, y + deskHeight - 0.05, deskZ);
    for (const side of [-1.2, 1.2]) add(box(0.09, 0.88, 0.95, paint("metal"), 0.02), deskX + side, y + 0.45, deskZ);
    const laptop = add(makeLaptop(), deskX, y + deskHeight, deskZ);
    const drawing = add(makeDrawingBoard(), deskX, y + deskHeight, deskZ - 0.05);
    addCup("pot", deskX + 0.95, y + deskHeight, deskZ + 0.05);
    addRoundTable(left + table.x, y, back + table.z, 1.05, deskHeight);

    // Its front is open in the middle, as a door.
    addGlass(left, y, back + room.depth, 3.1, 0.75);
    addGlass(left + 4.9, y, back + room.depth, 3.1, 0.75);
    if (left > 0) addGlass(left, y, back, room.depth, 1.25, true);
    addPlant(left + 7.5, y, back + 0.62, 1.05);
    return { laptop, drawing, floor, rug, wall, screen, shown, shade: addDeskLamp(deskX - 1.05, y, deskZ - 0.1, 1, 0), light: lamp(left + 4, y + 3.1, back + 3.6, 0, 11) };
  });

  // Pictures on the wall at the left.
  for (const [z, high, colour, dot] of [[2.2, 1.1, "yellow", "red"], [3.9, 1.35, "blue", "ink"], [10.1, 1.1, "green", "trim"]] as const) {
    add(box(0.07, high + 0.14, 1.04, paint("trim"), 0.02), 0.05, 1.75, z);
    add(box(0.07, high, 0.9, paint(colour), 0), 0.07, 1.75, z);
    add(tube(0.27, 0.27, 0.03, paint(dot)), 0.12, 1.82, z).rotation.z = Math.PI / 2;
  }

  // The lounge.
  layFloor(lounge.from, 0, rowDepth, leadsPlace.to - 0.1, front - rowDepth);
  add(box(4, 0.05, 4.6, paint("rug"), 0.02), 2.4, 0.03, 11.6);
  add(box(5.4, 0.05, 2.9, paint("other-sofa", { roughness: 1, opacity: 0.45, transparent: true }), 0.02), pingPong.x, 0.03, pingPong.z);
  const addSofa = (colour: keyof OfficeColours, x: number, z: number, places: number, wide = 1.23, turn = 0) => {
    const sofa = new Group();
    const long = places * wide + 0.51;
    const cloth = paint(colour, { roughness: 1 });
    put(sofa, box(long, 0.4, 1.05, cloth, 0.14), 0, 0.33, 0);
    put(sofa, box(long, 0.72, 0.3, cloth, 0.13), 0, 0.72, -0.5);
    for (const side of [-1, 1]) put(sofa, box(0.3, 0.62, 1.1, cloth, 0.13), side * (long / 2 - 0.05), 0.5, 0);
    for (let place = 0; place < places; place++) put(sofa, box(wide - 0.06, 0.18, 0.8, cloth, 0.08), (place - (places - 1) / 2) * wide, 0.58, 0.06);
    add(sofa, x, 0, z).rotation.y = turn;
  };
  addSofa("sofa", gameSofa.x - Math.sin(gameSofa.turn) * 0.1, gameSofa.z - Math.cos(gameSofa.turn) * 0.1, 2, 1.55, gameSofa.turn);
  addSofa("other-sofa", 8.1, 9.55, 3);
  addRoundTable(1.75, 0, 11.35, 0.45, 0.5);
  addCup("trim", 1.65, 0.5, 11.25);
  const games = makeTelevision(parts, colours);
  const pingPongTable = makePingPong(parts);
  building.add(games.whole, pingPongTable.whole);
  add(box(2.3, 1.35, 0.4, paint("dark-wood"), 0.03), 2.5, 0.68, 8.98);
  const spines = ["red", "yellow", "blue", "green", "purple", "trim"] as const;
  for (let shelf = 0; shelf < 2; shelf++) {
    for (let book = 0; book < 9; book++) {
      const high = 0.34 + ((book * 7 + shelf * 3) % 4) * 0.045;
      add(box(0.17, high, 0.3, paint(spines[(book * 5 + shelf * 2) % spines.length]!), 0.01), 1.55 + book * 0.235, 0.2 + shelf * 0.6 + high / 2, 9.1);
    }
  }

  // The Lead's desk, with a screen for every room on a stand behind it.
  add(box(4.6, 0.05, 3.9, paint("lead", { roughness: 1, opacity: 0.45, transparent: true }), 0.02), leadsDesk.x, 0.03, 12);
  add(box(3.4, 0.1, 0.9, paint("wood"), 0.04), leadsDesk.x, deskHeight - 0.05, leadsDesk.z);
  for (const side of [-1.5, 1.5]) add(box(0.09, 0.88, 0.75, paint("metal"), 0.02), leadsDesk.x + side, 0.45, leadsDesk.z);
  add(makeLaptop(), leadsDesk.x - 0.9, deskHeight, leadsDesk.z).rotation.y = Math.PI;
  addCup("red", leadsDesk.x + 1.3, deskHeight, leadsDesk.z);
  const inRow = countColumns(roomCount);
  const rows = countFloors(roomCount);
  const screenWidth = 4.2 / inRow - 0.08;
  add(box(4.5, rows === 1 ? 1 : 1.35, 0.1, paint("dark-screen"), 0.05), leadsDesk.x, rows === 1 ? 2.05 : 2.2, 10.9);
  for (const side of [-1.9, 1.9]) add(box(0.1, 1.7, 0.1, paint("metal"), 0.02), leadsDesk.x + side, 0.85, 10.86);
  const monitors = rooms.map(({ shown }, index) => {
    const frame = new MeshStandardMaterial({ color: colours["dark-screen"] });
    const monitor = new Group();
    put(monitor, box(screenWidth, screenWidth * 0.5, 0.05, frame, 0.02), 0, 0, 0);
    put(monitor, new Mesh(new PlaneGeometry(screenWidth * 0.92, screenWidth * 0.42), shown), 0, 0, 0.035);
    const row = Math.floor(index / 4);
    add(monitor, leadsDesk.x + ((index % 4) - (inRow - 1) / 2) * (screenWidth + 0.08), rows === 1 ? 2.05 : 2.5 - row * (screenWidth * 0.5 + 0.08), 10.99);
    return { monitor, frame };
  });

  // The viewer's own office.
  layFloor(ownOffice.from, 0, rowDepth, ownOffice.to - ownOffice.from, front - rowDepth);
  addGlass(ownOffice.from, 0, rowDepth, front - rowDepth, 1.25, true);
  addGlass(ownOffice.from, 0, rowDepth, 2.6, 0.75);
  addGlass(ownOffice.to - 3.4, 0, rowDepth, 3.4, 0.75);
  add(box(6.2, 0.05, 3.7, paint("person", { roughness: 1, opacity: 0.55, transparent: true }), 0.02), ownDesk.x, 0.03, 11.85);
  add(box(4.4, 0.12, 1.9, paint("wood")), ownDesk.x, deskHeight - 0.06, ownDesk.z + 0.2);
  for (const side of [-1.85, 1.85]) add(box(0.5, 0.9, 1.7, paint("dark-wood"), 0.03), ownDesk.x + side, 0.45, ownDesk.z + 0.2);
  add(box(1.1, 1.5, 0.22, paint("dark-wood"), 0.1), ownDesk.x, 1.05, 10.35);
  add(box(1.1, 0.16, 0.9, paint("dark-wood"), 0.07), ownDesk.x, 0.55, 10.75);
  addDeskLamp(ownDesk.x + 1.8, 0, ownDesk.z - 0.3, 1.25, isDark ? 1.5 : 0.25);
  building.add(makeOwnThings(parts));
  for (const [x, z, scale] of [[0.7, 9.5, 1.2], [5.3, 9.3, 1], [15, 13.4, 1.1], [23.2, 12.9, 1.1], [16.4, 13.3, 1]] as const) addPlant(x, 0, z, scale);

  // Next to it there is place for a bar once the office is wider.
  if (width > ownOffice.to) {
    layFloor(ownOffice.to, 0, rowDepth, width - ownOffice.to, front - rowDepth);
    addGlass(ownOffice.to, 0, rowDepth, front - rowDepth, 1.25, true);
    add(box(4.4, 1.05, 0.75, paint("dark-wood")), 28, 0.53, 10);
    add(box(4.6, 0.1, 0.95, paint("trim"), 0.04), 28, 1.1, 10);
    add(box(0.7, 0.75, 0.5, paint("red", { roughness: 0.4 }), 0.08), 26.6, 1.52, 9.95);
    add(box(0.46, 0.2, 0.12, paint("dark-screen"), 0.03), 26.6, 1.5, 10.22);
    for (const x of [28.4, 28.7, 29]) addCup("trim", x, 1.15, 10);
    for (const x of [26.6, 28, 29.4]) {
      add(tube(0.3, 0.3, 0.1, paint("pot")), x, 0.72, 11.2);
      add(tube(0.05, 0.05, 0.68, paint("metal"), 10), x, 0.35, 11.2);
      add(tube(0.24, 0.26, 0.04, paint("metal")), x, 0.04, 11.2);
    }
    for (const [x, z] of [[31.2, 9.6], [31, 13.3], [25, 13.2]] as const) addPlant(x, 0, z, 1.2);
  }
  if (isDark) {
    lamp(5.5, 3.2, 11.6, 24, 12);
    lamp(leadsDesk.x, 3.2, 12.6, 16, 9);
    // In front of the viewer, because right above them it would bleach their hair.
    lamp(ownDesk.x, 3.6, 13.2, 20, 11);
    if (width > ownOffice.to) lamp(28, 3.2, 11.8, 18, 11);
  }

  const wallColour = new Color(colours.wall);
  const rugColour = new Color(colours.rug);
  return {
    building,
    television: games,
    pingPong: pingPongTable,
    screens: rooms.map(({ screen }) => screen),
    /** Gives a room the colour of its project, or its own when it is free. */
    paintRoom(index: number, colour: RoomColour | null) {
      const { wall, rug } = rooms[index]!;
      wall.color.set(colour ? colours[colour] : colours.wall).lerp(wallColour, colour ? 0.25 : 0);
      rug.color.set(colour ? colours[colour] : colours.rug).lerp(rugColour, colour ? 0.5 : 0);
      monitors[index]!.frame.color.set(colour ? colours[colour] : colours["dark-screen"]);
    },
    /** Puts on a desk what someone who draws needs, or a laptop. */
    setDesk(index: number, isForDrawing: boolean) {
      const { laptop, drawing } = rooms[index]!;
      laptop.visible = !isForDrawing;
      drawing.visible = isForDrawing;
    },
    /** Turns the lights of a room on or off, from 0 to 1. */
    lightRoom(index: number, strength: number) {
      const { light, shade, floor } = rooms[index]!;
      light.intensity = strength * (isDark ? 30 : 9);
      shade.emissiveIntensity = strength * (isDark ? 1.5 : 0.5);
      floor.color.setScalar(isDark ? 0.55 + strength * 0.45 : 0.74 + strength * 0.26);
    },
    /** Brings one of the Lead's screens forward, or none. */
    pointOut: (index: number | null) => monitors.forEach(({ monitor }, other) => monitor.scale.setScalar(other === index ? 1.18 : 1)),
  };
}

/** What is outside the windows: a city, by day or at night. */
function drawView(pen: CanvasRenderingContext2D, colours: OfficeColours, isDark: boolean) {
  const sky = pen.createLinearGradient(0, 0, 0, 192);
  sky.addColorStop(0, colours.sky);
  sky.addColorStop(1, colours.horizon);
  pen.fillStyle = sky;
  pen.fillRect(0, 0, 192, 192);
  pen.fillStyle = "#fff";
  if (isDark) {
    for (let star = 0; star < 26; star++) pen.fillRect((star * 73) % 192, (star * 41) % 110, 2, 2);
  } else {
    for (const [x, y, radius] of [[50, 60, 16], [72, 54, 22], [96, 62, 15], [140, 96, 12], [156, 92, 16]] as const) {
      pen.beginPath();
      pen.arc(x, y, radius, 0, Math.PI * 2);
      pen.fill();
    }
  }
  for (let house = 0; house < 7; house++) {
    const high = 30 + ((house * 37) % 48);
    pen.fillStyle = colours.city;
    pen.fillRect(house * 29, 192 - high, 27, high);
    if (!isDark) continue;
    pen.fillStyle = colours.lamp;
    for (let light = 0; light < 6; light++) {
      if ((house * 3 + light * 5) % 4 < 2) pen.fillRect(house * 29 + 5 + (light % 2) * 11, 198 - high + Math.floor(light / 2) * 12, 5, 6);
    }
  }
}
