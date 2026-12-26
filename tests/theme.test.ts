import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

/* The colours in theme.css. */

const css = readFileSync("src/ui/theme.css", "utf8");

/** A colour's light and dark value. One that is the same in both is written once. */
function colour(name: string): [light: string, dark: string] {
  const [, value] = css.match(new RegExp(`--${name}: (.*);`))!;
  const values = value!.match(/#[0-9a-f]+/g)!;
  return [values[0]!, values.at(-1)!];
}

/** How bright a colour is, from 0 to 1, as WCAG works it out. */
function luminance(hex: string): number {
  const digits = hex.length === 4 ? [...hex.slice(1)].map((digit) => digit + digit) : hex.slice(1).match(/../g)!;
  const [red, green, blue] = digits
    .map((pair) => parseInt(pair, 16) / 255)
    .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}

function contrast(one: string, other: string): number {
  const [dark, light] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (light! + 0.05) / (dark! + 0.05);
}

const pairs = [
  ...["surface", "surface-hover", "page", "frame", "frame-hover"].map((background) => ["accent", background]),
  ...["accent-fill", "accent-fill-hover"].map((background) => ["on-accent", background]),
] as [string, string][];

test.each(pairs)("--%s can be read on --%s, in light and dark", (text, background) => {
  for (const theme of [0, 1]) {
    expect(contrast(colour(text)[theme]!, colour(background)[theme]!)).toBeGreaterThanOrEqual(4.5);
  }
});
