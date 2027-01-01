import type { OfficeColours } from "./colours";
import type { Screen } from "./rooms";

/** How many dots the screen on the wall of a room has. */
export const screenSize = { width: 368, height: 176 };
/** How many seconds it takes to show the work once. */
export const round = 6.5;

type Pen = CanvasRenderingContext2D;

/** Draws the work that is being done, at a moment from 0 to 1. Without work the screen is off. */
export function drawScreen(pen: Pen, screen: Screen | null, moment: number, colours: OfficeColours) {
  pen.globalAlpha = 1;
  pen.fillStyle = screen ? colours.screen : colours["dark-screen"];
  pen.fillRect(0, 0, screenSize.width, screenSize.height);
  if (!screen) return;
  /** How much of something that appears between two moments is there. */
  const grow = (from: number, to: number) => 1 - (1 - Math.min(1, Math.max(0, (moment - from) / (to - from)))) ** 3;
  // It all goes away before the next round.
  pen.globalAlpha = Math.min(1, (1 - moment) / 0.07);
  pen.lineCap = pen.lineJoin = "round";
  scenes[screen]({ pen, grow, moment, colours });
}

type Scene = { pen: Pen; grow: (from: number, to: number) => number; moment: number; colours: OfficeColours };

function bar(pen: Pen, colour: string, x: number, y: number, width: number, height = 12) {
  if (width <= 0) return;
  pen.fillStyle = colour;
  pen.beginPath();
  pen.roundRect(x, y, width, height, Math.min(5, width / 2));
  pen.fill();
}

function line(pen: Pen, colour: string, width: number, draw: () => void) {
  pen.strokeStyle = colour;
  pen.lineWidth = width;
  pen.beginPath();
  draw();
  pen.stroke();
}

const scenes: Record<Screen, (scene: Scene) => void> = {
  // Lines of code are typed.
  build({ pen, grow, colours }) {
    const lines = [
      [24, 96, "ink"], [52, 168, "orange"], [52, 226, "soft-ink"], [80, 140, "purple"], [52, 110, "ink"], [24, 60, "soft-ink"],
    ] as const;
    lines.forEach(([x, width, colour], index) => {
      const part = grow(index * 0.13, index * 0.13 + 0.12);
      bar(pen, colours[colour], x, 20 + index * 24, width * part);
      if (part > 0 && part < 1) bar(pen, colours.trim, x + width * part + 6, 16 + index * 24, 5, 20);
    });
  },
  // Shapes are drawn.
  design({ pen, grow, colours }) {
    const shape = (from: number, colour: string, draw: () => void) => {
      const part = grow(from, from + 0.2);
      if (part === 0) return;
      pen.setLineDash([part * 420, 999]);
      line(pen, colour, 7, draw);
      pen.setLineDash([]);
    };
    shape(0, colours.ink, () => {
      pen.moveTo(74, 34);
      pen.lineTo(122, 132);
      pen.lineTo(26, 132);
      pen.closePath();
    });
    shape(0.25, colours.orange, () => pen.arc(188, 86, 48, -Math.PI / 2, Math.PI * 1.5));
    shape(0.5, colours.purple, () => pen.roundRect(262, 38, 84, 96, 10));
  },
  // A list is ticked off.
  review({ pen, grow, colours }) {
    [200, 142, 236, 176].forEach((width, index) => {
      const y = 20 + index * 38;
      const part = grow(0.08 + index * 0.2, 0.2 + index * 0.2);
      line(pen, colours["soft-ink"], 4, () => pen.rect(28, y, 24, 24));
      bar(pen, colours["soft-ink"], 74, y + 7, width);
      if (part === 0) return;
      bar(pen, colours.ink, 74, y + 7, width * part);
      line(pen, colours.green, 6, () => {
        const [down, up] = [Math.min(1, part * 2), Math.max(0, part * 2 - 1)];
        pen.moveTo(32, y + 11);
        pen.lineTo(32 + 8 * down, y + 11 + 8 * down);
        if (up > 0) pen.lineTo(40 + 16 * up, y + 19 - 20 * up);
      });
    });
  },
  // A magnifier goes over a text and finds something.
  read({ pen, grow, moment, colours }) {
    [[28, 300], [28, 250], [28, 286], [28, 210]].forEach(([x, width], index) => bar(pen, colours["soft-ink"], x!, 26 + index * 36, width!));
    bar(pen, colours.yellow, 120, 62, 90 * grow(0.25, 0.4));
    bar(pen, colours.yellow, 60, 134, 110 * grow(0.65, 0.8));
    const [x, y] = [184 + Math.cos(moment * Math.PI * 2 + 2.4) * 110, 84 + Math.sin(moment * Math.PI * 2 + 2.4) * 44];
    line(pen, colours.ink, 7, () => {
      pen.arc(x, y, 24, 0.8, 0.8 + Math.PI * 2);
      pen.lineTo(x + 38, y + 40);
    });
  },
  // A plan is laid out.
  plan({ pen, grow, colours }) {
    for (const x of [96, 184, 272]) line(pen, colours["soft-ink"], 2, () => (pen.moveTo(x, 14), pen.lineTo(x, 162)));
    const bars = [[24, 110, "ink"], [110, 96, "orange"], [110, 150, "purple"], [236, 104, "ink"]] as const;
    bars.forEach(([x, width, colour], index) => bar(pen, colours[colour], x, 24 + index * 36, width * grow(index * 0.18, index * 0.18 + 0.16), 20));
  },
};
