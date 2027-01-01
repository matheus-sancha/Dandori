const names = [
  "ground", "wall", "trim", "floor", "aisle", "rug", "wood", "dark-wood", "metal", "glass", "sofa", "other-sofa", "leaf", "dark-leaf", "pot", "lamp",
  "paper", "sky", "horizon", "city", "screen", "dark-screen", "ink", "soft-ink", "lead", "person", "cloth", "suit", "denim",
  "fair-skin", "tan-skin", "brown-skin", "dark-skin", "black-hair", "brown-hair", "red-hair", "blond-hair", "grey-hair",
  "purple", "orange", "green", "blue", "red", "yellow", "pink", "brown",
] as const;
export type OfficeColours = Record<(typeof names)[number], string>;

/** The colours that a project can have. */
export const roomColours = ["purple", "orange", "green", "blue", "red", "yellow", "pink", "brown"] as const;
export type RoomColour = (typeof roomColours)[number];

/** Reads the colours of the office from `theme.css`, as they are now in light or dark. */
export function readColours(near: HTMLElement): OfficeColours {
  const probe = near.appendChild(document.createElement("i"));
  const colours = Object.fromEntries(
    names.map((name) => {
      probe.style.color = `var(--office-${name})`;
      return [name, getComputedStyle(probe).color];
    }),
  ) as OfficeColours;
  probe.remove();
  return colours;
}

/**
 * Gives each place a colour of its own, which it also has on another day, unless another one that is here
 * has it already.
 */
export function chooseColours(before: Record<string, RoomColour>, places: string[]): Record<string, RoomColour> {
  const chosen = Object.fromEntries(Object.entries(before).filter(([place]) => places.includes(place)));
  for (const place of places) {
    if (chosen[place]) continue;
    const start = [...place].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)!) % 9973, 7);
    const wanted = roomColours.map((_, index) => roomColours[(start + index) % roomColours.length]!);
    chosen[place] = wanted.find((colour) => !Object.values(chosen).includes(colour)) ?? wanted[0]!;
  }
  return chosen;
}
