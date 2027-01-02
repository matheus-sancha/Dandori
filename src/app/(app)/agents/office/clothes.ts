import type { AgentIcon } from "@/model";

/* Who in the office looks how. Everyone is one of the characters in `characters/`, in their own colours or in others. */

/** What someone is dressed for. */
export type Job = AgentIcon | "Designer" | "Guard" | "Lead" | "viewer";

/** The places of the colours in the picture that all characters share, which is 8 wide and 4 high. */
export const cells = {
  cream: [0, 2], green: [1, 2], yellow: [2, 2], orange: [3, 2], red: [4, 2], blue: [5, 2], sky: [6, 2], purple: [7, 2],
  black: [0, 3], slate: [1, 3], charcoal: [2, 3], grey: [3, 3], white: [4, 3], tan: [5, 3], brown: [6, 3], fair: [7, 3],
} as const;
export type Cell = keyof typeof cells;
type Skin = "fair" | "tan" | "brown";
type Colours = { skin: Skin; hair?: Cell; cloth: Cell };

/** What colours a character was made with. Hair that is as black as the eyes isn't named, because it can't get another colour. */
const characters = {
  "female-b": { skin: "fair", hair: "tan", cloth: "yellow" },
  "female-c": { skin: "tan", hair: "slate", cloth: "blue" },
  "female-d": { skin: "fair", hair: "tan", cloth: "slate" },
  "female-e": { skin: "fair", cloth: "grey" },
  "female-f": { skin: "fair", hair: "brown", cloth: "yellow" },
  "male-a": { skin: "brown", cloth: "green" },
  "male-b": { skin: "fair", hair: "tan", cloth: "red" },
  "male-c": { skin: "fair", hair: "tan", cloth: "blue" },
  "male-d": { skin: "fair", hair: "tan", cloth: "black" },
  "male-e": { skin: "fair", hair: "brown", cloth: "yellow" },
  "male-f": { skin: "tan", cloth: "green" },
  viewer: { skin: "fair", cloth: "charcoal" },
} as const satisfies Record<string, Colours>;
export type Character = keyof typeof characters;

/** A character in its colours, with what each colour on the head and on the body becomes. */
export type Look = Colours & { character: Character; head: [Cell, Cell][]; body: [Cell, Cell][] };

type Wish = Partial<Colours> & { character: Character };
/** Who does a job. The first ones with it look like these, and the next ones like them in other colours. */
const casts: Record<Job, [Wish, ...Wish[]]> = {
  Engineer: [{ character: "female-f" }, { character: "male-f" }, { character: "male-e" }],
  Writer: [{ character: "female-c", cloth: "green" }, { character: "male-b", cloth: "purple" }],
  Designer: [{ character: "female-b" }, { character: "female-c" }],
  Reviewer: [{ character: "female-d" }, { character: "male-d", skin: "brown", hair: "black", cloth: "blue" }],
  // A police officer, for who looks after security.
  Guard: [{ character: "male-c" }],
  Researcher: [{ character: "female-e" }],
  Planner: [{ character: "female-d", skin: "tan", hair: "black", cloth: "purple" }, { character: "male-e", cloth: "green" }],
  Teacher: [{ character: "male-b" }, { character: "female-c", cloth: "red" }],
  Analyst: [{ character: "male-d", skin: "tan", hair: "brown", cloth: "slate" }, { character: "female-d", hair: "brown", cloth: "blue" }],
  Assistant: [{ character: "male-a", skin: "fair", cloth: "purple" }, { character: "female-b", cloth: "green" }],
  Lead: [{ character: "male-d" }],
  viewer: [{ character: "viewer" }],
};

const skins: Skin[] = ["fair", "brown", "tan"];
const hairs: Cell[] = ["brown", "black", "yellow", "tan", "slate", "white"];
const cloths: Cell[] = ["purple", "green", "red", "blue", "orange", "sky", "yellow"];
/** The colour this many places further in a row of them. */
const further = <T,>(row: T[], from: T, steps: number) => (steps === 0 ? from : row[(row.indexOf(from) + steps) % row.length]!);

/** How someone with a job looks. Those with the same job look different when they have different numbers. */
export function chooseLook(job: Job, number: number): Look {
  const cast = casts[job];
  const { character, ...wish } = cast[number % cast.length]!;
  const round = Math.floor(number / cast.length);
  const own: Colours = characters[character];
  const first = { ...own, ...wish };
  const skin = further(skins, first.skin, round);
  const cloth = further(cloths, first.cloth, round);
  const hair = first.hair && further(hairs, first.hair, round);
  const isSeen = hair !== skin;
  const colours: Colours = { skin, cloth, ...(hair && { hair: isSeen ? hair : "black" }) };
  const body: [Cell, Cell][] = [[own.skin, skin], [own.cloth, cloth]];
  return {
    character, ...colours, body,
    head: [...(own.hair ? [[own.hair, colours.hair!] as [Cell, Cell]] : []), [own.skin, skin], ...(own.cloth === "black" ? [] : [[own.cloth, cloth] as [Cell, Cell]])],
  };
}
