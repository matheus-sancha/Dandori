import type { WaitingItem } from "@/brief";
import type { Person } from "@/model";
import { formatDay } from "@/ui/day";
import { appUrl } from "./config";
import type { Email } from "./email";

/*
 * What the daily email says and how it looks. Email apps know little of today's CSS: Outlook for Windows only lays out
 * tables, and Gmail drops variables. So the look is written on each element, and only what differs in the dark is in a
 * style sheet, for the apps that read one. Nothing depends on pictures, because many apps hide them at first.
 */

/** Light, then dark. They are the ones in `theme.css` with these names, which an email can't read. */
const colours = {
  text: ["#242424", "#fff"],
  "text-soft": ["#616161", "#adadad"],
  surface: ["#fff", "#292929"],
  page: ["#f5f5f5", "#1f1f1f"],
  line: ["#e0e0e0", "#3d3d3d"],
  "accent-fill": ["#3a4a5a", "#4d6175"],
  "on-accent": ["#fff", "#fff"],
  "tag-light-blue": ["#dcedfa", "#20547c"],
  "on-tag-light-blue": ["#20547c", "#dcedfa"],
  "critical-soft": ["#f6d1d5", "#6e0811"],
  "on-tag-cranberry": ["#6e0811", "#f6d1d5"],
  "tag-peach": ["#ffddb3", "#8f4e00"],
  "on-tag-peach": ["#8f4e00", "#ffddb3"],
} as const;
type Colour = keyof typeof colours;

const paint = (text: Colour) => ({ className: `c-${text}`, style: `color:${colours[text][0]}` });
const fill = (back: Colour) => ({ className: `b-${back}`, style: `background-color:${colours[back][0]}` });
const outline = (side: "border" | "border-top") => ({ className: "l", style: `${side}:1px solid ${colours.line[0]}` });

/** Writes the attributes of an element from its colours and the rest of its look. */
function look(style: string, ...parts: { className: string; style: string }[]): string {
  return `class="${parts.map(({ className }) => className).join(" ")}" style="${[...parts.map(({ style }) => style), style].join(";")}"`;
}

const darkStyles = [
  ...Object.entries(colours).flatMap(([name, [, dark]]) => [`.c-${name}{color:${dark}!important}`, `.b-${name}{background-color:${dark}!important}`]),
  `.l{border-color:${colours.line[1]}!important}`,
].join("");

const font = `font-family:'Segoe UI',system-ui,Roboto,Helvetica,Arial,sans-serif`;
const table = `role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"`;
const footer = "You get this email at most once a day, and only when something waits for you.";

/** The reasons to email someone, in the order in which `listWaiting` puts them. */
const groups: { needs: WaitingItem["need"][]; sign: string; back: Colour; front: Colour; one: string; many: string }[] = [
  {
    needs: ["In Review"],
    sign: "✓",
    back: "tag-light-blue",
    front: "on-tag-light-blue",
    one: "task waits for your <strong>review</strong>",
    many: "tasks wait for your <strong>review</strong>",
  },
  {
    needs: ["Blocked", "Blocked for others"],
    sign: "!",
    back: "critical-soft",
    front: "on-tag-cranberry",
    one: "task is <strong>blocked</strong>",
    many: "tasks are <strong>blocked</strong>",
  },
  {
    needs: ["Needs reviewer"],
    sign: "?",
    back: "tag-peach",
    front: "on-tag-peach",
    one: "task needs a <strong>reviewer</strong>",
    many: "tasks need a <strong>reviewer</strong>",
  },
];

export function writeDailyEmail(person: Person, items: WaitingItem[]): Omit<Email, "to"> {
  const wait = items.length === 1 ? "1 task waits for you" : `${items.length} tasks wait for you`;
  return {
    subject: `${wait} in Dandori`,
    text: [
      ...items.map((item) => `${item.task.title}\n${item.project.name}: ${shorten(item.why)}\n${linkTo(item)}`),
      footer,
    ].join("\n\n"),
    html: writePage(`Hi ${escape(person.name.split(" ")[0]!)}. ${wait}.`, items),
  };
}

function writePage(greeting: string, items: WaitingItem[]): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light dark">
<title>Dandori</title>
<style>:root{color-scheme:light dark}@media (prefers-color-scheme:dark){${darkStyles}}</style>
</head>
<body ${look("margin:0;padding:0", fill("page"))}>
<table ${table} ${look("", fill("page"))}><tr><td align="center" style="padding:24px 8px">
<table ${table} ${look(`max-width:600px;text-align:left;font-size:14px;line-height:20px;${font}`, fill("surface"), paint("text"), outline("border"))}>
<tr><td style="padding:24px 24px 0;font-size:16px;font-weight:600"><img src="${escape(appUrl())}/apple-icon.png" width="24" height="24" alt="" style="vertical-align:middle;border-radius:4px;margin-right:8px">Dandori</td></tr>
<tr><td style="padding:16px 24px 24px"><h1 style="margin:0;font-size:22px;line-height:28px;font-weight:600">${greeting}</h1></td></tr>
<tr><td ${look("padding:8px 24px 24px", fill("page"), outline("border-top"))}>
${groups.map((group) => writeGroup(group, items.filter(({ need }) => group.needs.includes(need)))).join("")}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px"><tr><td ${look("border-radius:4px", fill("accent-fill"))}>
<a href="${escape(appUrl())}/brief" ${look("display:inline-block;padding:8px 16px;font-weight:600;text-decoration:none", paint("on-accent"))}>Open My brief</a>
</td></tr></table>
</td></tr>
<tr><td ${look("padding:16px 24px 24px;font-size:12px;line-height:16px", paint("text-soft"), outline("border-top"))}>${footer}</td></tr>
</table>
</td></tr></table>
</body>
</html>`;
}

function writeGroup({ sign, back, front, one, many }: (typeof groups)[number], items: WaitingItem[]): string {
  if (items.length === 0) return "";
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:16px"><tr>
<td width="32" height="32" align="center" aria-hidden="true" ${look("border-radius:16px;font-size:16px;font-weight:700", fill(back), paint(front))}>${sign}</td>
<td style="padding-left:12px;font-size:16px;line-height:22px">${items.length} ${items.length === 1 ? one : many}</td>
</tr></table>
${items.map(writeCard).join("")}`;
}

function writeCard(item: WaitingItem): string {
  const { task, project, why, finish, late } = item;
  const label = late
    ? ` <span ${look("display:inline-block;padding:0 8px;border-radius:4px", fill("critical-soft"), paint("on-tag-cranberry"))}>${escape(late)}</span>`
    : "";
  return `<table ${table} ${look("margin-top:12px;border-radius:4px", fill("surface"), outline("border"))}><tr><td style="padding:16px;word-break:break-word">
<a href="${escape(linkTo(item))}" ${look("font-size:16px;line-height:22px;font-weight:600;text-decoration:underline", paint("text"))}>${escape(task.title)}</a>
<div ${look("padding-top:4px", paint("text-soft"))}>In ${escape(project.name)}</div>
<div style="padding-top:8px">${escape(shorten(why))}</div>
<div ${look("padding-top:8px", paint("text-soft"))}><span style="display:inline-block;padding-right:8px">Planned finish ${formatDay(finish)}</span>${label}</div>
</td></tr></table>
`;
}

const linkTo = ({ project, task }: WaitingItem) => `${appUrl()}/projects/${project.id}/board?task=${task.id}`;

/** A note that says why a task is blocked can be long, and the rest of it is in the task. */
function shorten(text: string): string {
  const line = text.replace(/\s+/g, " ");
  return line.length > 200 ? `${line.slice(0, 199).trimEnd()}…` : line;
}

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
