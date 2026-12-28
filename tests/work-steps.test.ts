import { expect, test } from "vitest";
import { listIssuesOf, readClaim, readVerdict } from "@/team-words";
import { listSteps, type WorkEvent, type WorkIssue, type WorkPull } from "@/work-steps";

/* The path of a piece of work, from made-up things that happened on one day. */

const at = (time: string) => Date.parse(`2026-01-05T${time.padStart(5, "0")}:00Z`);
const claim = (time: string, session = "cse_1"): WorkEvent => ({ at: at(time), kind: "claim", session });
const release = (time: string, session = "cse_1"): WorkEvent => ({ at: at(time), kind: "release", session });
const verdict = (time: string, text: string): WorkEvent => ({ at: at(time), kind: "verdict", ...readVerdict(`Verdict: ${text}`)! });
const event = (time: string, kind: "axis review" | "commit" | "ready" | "draft"): WorkEvent => ({ at: at(time), kind });

const issue = (events: WorkEvent[], more: Partial<WorkIssue> = {}): WorkIssue => ({ isOpen: true, labels: [], events, ...more });
const pull = (openedAt: string, events: WorkEvent[], more: Partial<WorkPull> = {}): WorkPull => ({
  number: 45, labels: [], openedAt: at(openedAt), isDraft: true, over: null, isForDesign: false, events, ...more,
});
const merged = (time: string) => ({ over: { at: at(time), isMerged: true } });
const closed = (time: string) => ({ over: { at: at(time), isMerged: false } });

/** The steps in words, with a star at the current one. */
const say = (issue: WorkIssue | null, ...pulls: WorkPull[]) =>
  listSteps(issue, pulls).map(({ at, name, outcome, failed, isCurrent }) =>
    [`${isCurrent ? "* " : ""}${name}`, new Date(at).toISOString().slice(11, 16), [outcome, ...failed].filter(Boolean).join(" ")].filter(Boolean).join(", "),
  );

test("the example of the design, moment by moment", () => {
  const events = [
    event("10:19", "commit"), verdict("10:20", "back to Engineer\nSpec: fail"), event("10:25", "axis review"),
    verdict("10:30", "ready for Ada"), event("10:31", "commit"), event("10:32", "ready"),
  ];
  const upTo = (count: number) => say(issue([claim("9:00")]), pull("10:00", events.slice(0, count), { isDraft: count < 6 }));
  expect(say(issue([claim("9:00")]))).toEqual(["* Build, 09:00"]);
  expect(upTo(0)).toEqual(["Build, 09:00, done", "* Review, 10:00"]);
  expect(upTo(1)).toEqual(upTo(0));
  const sentBack = ["Build, 09:00, done", "Review, 10:00, sent back Spec"];
  expect(upTo(2)).toEqual([...sentBack, "* Build, 10:20"]);
  expect(upTo(3)).toEqual([...sentBack, "Build, 10:20, done", "* Review, 10:25"]);
  expect(upTo(4)).toEqual([...sentBack, "Build, 10:20, done", "* Review, 10:25, passed"]);
  expect(upTo(5)).toEqual(upTo(4));
  expect(upTo(6)).toEqual([...sentBack, "Build, 10:20, done", "Review, 10:25, passed", "* Your call, 10:32"]);
});

test("work that was sent back twice shows each round, also when nothing was committed in between", () => {
  const twice = [verdict("11:00", "back to Engineer\nStandards: fail"), event("11:30", "commit"), verdict("12:00", "back to Engineer"), verdict("13:00", "not passed\nSpec: fail")];
  const rounds = [
    "Build, 09:00, done", "Review, 10:00, sent back Standards", "Build, 11:00, done", "Review, 11:30, sent back", "Build, 12:00, done",
  ];
  expect(say(issue([claim("9:00")]), pull("10:00", twice))).toEqual([...rounds, "* Review, 13:00, not passed Spec"]);
  // The team adds a last line of its own, which nobody reviews.
  const ready = [...twice, event("13:10", "commit"), event("13:20", "ready")];
  expect(say(issue([claim("9:00")]), pull("10:00", ready, { isDraft: false }))).toEqual([
    ...rounds, "Review, 13:00, not passed Spec", "* Your call, 13:20, not passed",
  ]);
  // A closing check that passes after all takes the place of that.
  const checked = [...ready, event("13:30", "axis review"), verdict("13:40", "ready for Ada")];
  expect(say(issue([claim("9:00")]), pull("10:00", checked, { isDraft: false }))).toEqual([
    ...rounds, "Review, 13:00, not passed Spec", "Review, 13:30, passed", "* Your call, 13:40",
  ]);
});

test("a ready pull request is your call whatever comes later, until someone claims it", () => {
  const work = issue([claim("9:00"), release("10:31")]);
  const passed = [verdict("10:20", "ready for Ada"), event("10:30", "ready")];
  const start = ["Build, 09:00, done", "Review, 10:00, passed"];
  const open = (events: WorkEvent[], isDraft = false) => say(work, pull("10:00", events, { isDraft }));
  expect(open([...passed, verdict("11:00", "back to Engineer\nSecurity: fail")])).toEqual([
    ...start, "Review, 11:00, sent back Security", "Build, 11:00, done", "* Your call, 11:00, not passed",
  ]);
  const taken = [...passed, claim("11:00", "cse_2")];
  expect(open(taken)).toEqual([...start, "Your call, 10:30, sent back", "* Build, 11:00"]);
  expect(open([...taken, event("11:30", "commit")])).toEqual([...start, "Your call, 10:30, sent back", "Build, 11:00, done", "* Review, 11:30"]);
  const fixed = [...taken, event("11:30", "commit"), verdict("11:40", "ready for Ada")];
  expect(open(fixed).at(-1)).toBe("* Review, 11:30, passed");
  expect(open([...fixed, release("11:50", "cse_2")])).toEqual([
    ...start, "Your call, 10:30, sent back", "Build, 11:00, done", "Review, 11:30, passed", "* Your call, 11:50",
  ]);
  expect(open([...passed, event("11:00", "draft")], true)).toEqual([start[0], "* Review, 10:00, passed"]);
  expect(open([...passed, event("11:00", "draft"), event("12:00", "ready")])).toEqual([...start, "* Your call, 12:00"]);
});

test("work that nobody reviewed goes from Build to your call", () => {
  const work = issue([claim("9:00")]);
  expect(say(work, pull("10:00", [event("10:30", "ready")], { isDraft: false }))).toEqual(["Build, 09:00, done", "* Your call, 10:30"]);
  // It never was a draft, and the review that was going on ends later.
  expect(say(work, pull("10:00", [], { isDraft: false }))).toEqual(["Build, 09:00, done", "* Your call, 10:00"]);
  expect(say(work, pull("10:00", [verdict("10:40", "ready for Ada")], { isDraft: false }))).toEqual([
    "Build, 09:00, done", "Review, 10:00, passed", "* Your call, 10:40",
  ]);
});

test("a design comes before its build, which waits until the design is merged", () => {
  const design = (more: Partial<WorkPull> = {}) =>
    pull("10:00", [verdict("10:30", "ready for Ada"), event("10:40", "ready")], { number: 43, isForDesign: true, isDraft: false, ...more });
  const drawn = ["Design, 09:00, done", "Review, 10:00, passed"];
  const claims = [claim("9:00"), release("10:41")];
  expect(say(issue([claim("9:00")], { labels: ["design-first"] }))).toEqual(["* Design, 09:00"]);
  // Its label goes when it is handed over.
  expect(say(issue(claims), design())).toEqual([...drawn, "* Your call, 10:40"]);
  expect(say(issue(claims), design(merged("12:00")))).toEqual([...drawn, "Your call, 10:40, merged", "* Build, 12:00, not started"]);
  const early = [...claims, claim("11:00", "cse_2")];
  expect(say(issue(early), design())).toEqual([...drawn, "* Your call, 10:40"]);
  expect(say(issue(early), design(merged("12:00")))).toEqual([...drawn, "Your call, 10:40, merged", "* Build, 11:00"]);
  const build = pull("13:00", [verdict("13:30", "back to Engineer\nSpec: fail")]);
  expect(say(issue(early), build, design(merged("12:00")))).toEqual([
    ...drawn, "Your call, 10:40, merged", "Build, 11:00, done", "Review, 13:00, sent back Spec", "* Build, 13:30",
  ]);
  // On an issue that is only a design, a pull request that closes it is one too.
  expect(say(issue([claim("9:00")], { labels: ["design"] }), pull("10:00", [verdict("10:30", "back to Designer")]))).toEqual([
    "Design, 09:00, done", "Review, 10:00, sent back", "* Design, 10:30",
  ]);
});

test("an issue that keeps its label after its design was merged goes on to its build", () => {
  const work = issue([claim("9:00"), release("10:41")], { labels: ["design-first"] });
  const design = pull("10:00", [event("10:40", "ready")], { isForDesign: true, ...merged("12:00") });
  expect(say(work, design)).toEqual(["Design, 09:00, done", "Your call, 10:40, merged", "* Build, 12:00, not started"]);
  expect(say(work, design, pull("13:00", [])).slice(2)).toEqual(["Build, 13:00, done", "* Review, 13:00"]);
});

test("no step is the current one when the work is over", () => {
  const passed = [verdict("10:20", "ready for Ada"), event("10:30", "ready"), claim("13:00", "cse_9")];
  const start = ["Build, 09:00, done", "Review, 10:00, passed"];
  const over = { isOpen: false };
  expect(say(issue([claim("9:00")], over), pull("10:00", passed, merged("12:00")))).toEqual([...start, "Your call, 10:30, merged"]);
  expect(say(issue([claim("9:00")], over), pull("10:00", passed, closed("12:00")))).toEqual([...start, "Your call, 10:30, closed without merging"]);
  expect(say(issue([claim("9:00")], over))).toEqual(["Build, 09:00, closed"]);
  // It was merged while it was still a draft, or was being changed.
  expect(say(issue([claim("9:00")], over), pull("10:00", [], merged("12:00")))).toEqual(["Build, 09:00, done", "Your call, 12:00, merged"]);
  const changing = [...passed.slice(0, 2), claim("11:00", "cse_2")];
  expect(say(issue([claim("9:00")], over), pull("10:00", changing, merged("12:00")))).toEqual([
    ...start, "Your call, 10:30, sent back", "Build, 11:00, done", "Your call, 12:00, merged",
  ]);
  // Someone claimed the issue again before the merge closed it.
  expect(say(issue([claim("9:00"), release("10:31"), claim("11:00", "cse_2")], over), pull("10:00", passed, merged("12:00")))).toEqual([
    ...start, "Your call, 10:30, merged",
  ]);
  // Its issue is still open, so there is more to do.
  expect(say(issue([claim("9:00")]), pull("10:00", passed, closed("12:00"))).slice(2)).toEqual([
    "Your call, 10:30, closed without merging", "* Build, 12:00, not started",
  ]);
});

test("the current build says when nobody has it, and goes on when someone claims it again", () => {
  const left = [claim("9:00"), release("9:30")];
  expect(say(issue(left))).toEqual(["* Build, 09:00, unclaimed"]);
  expect(say(issue([...left, claim("11:00", "cse_2")]))).toEqual(["* Build, 09:00"]);
  const sentBack = pull("10:00", [verdict("10:30", "back to Engineer")]);
  expect(say(issue(left), sentBack).at(-1)).toBe("* Build, 10:30, unclaimed");
  expect(say(issue([...left, claim("11:00", "cse_2")]), sentBack).at(-1)).toBe("* Build, 10:30");
});

test("a pull request without an issue has the same steps, from when it was opened", () => {
  const events = [claim("10:05"), verdict("10:30", "ready for Ada"), event("10:40", "ready"), release("10:41")];
  expect(say(null, pull("10:00", events, { isDraft: false }))).toEqual(["Build, 10:00, done", "Review, 10:00, passed", "* Your call, 10:41"]);
  expect(say(null, pull("10:00", events, { labels: ["design"], ...merged("11:00") }))).toEqual([
    "Design, 10:00, done", "Review, 10:00, passed", "Your call, 10:41, merged",
  ]);
});

test("a pull request that takes the place of an open one is followed instead of it", () => {
  const work = issue([claim("9:00")]);
  const old = pull("10:00", [verdict("10:30", "back to Engineer")], { number: 44 });
  const next = pull("11:00", [], { number: 45 });
  expect(say(work, old, next)).toEqual(["Build, 09:00, done", "* Review, 11:00"]);
  expect(say(work, old, { ...next, ...merged("11:30") })).toEqual(["Build, 09:00, done", "Your call, 11:30, merged", "* Build, 11:30, not started"]);
  // One that was opened by mistake changes nothing.
  const ready = pull("10:00", [verdict("10:20", "ready for Ada"), event("10:30", "ready")], { number: 44, isDraft: false });
  expect(say(work, ready, { ...next, ...closed("11:05") })).toEqual(["Build, 09:00, done", "Review, 10:00, passed", "* Your call, 10:30"]);
  expect(say(work, { ...old, ...closed("10:50") }, next)).toEqual([
    "Build, 09:00, done", "Review, 10:00, sent back", "Build, 10:30, done", "Your call, 10:50, closed without merging", "Build, 11:00, done", "* Review, 11:00",
  ]);
});

test("of pull requests that did the same work at the same time, those that led nowhere stay left out when they are over", () => {
  const work = issue([claim("9:00")]);
  const over = issue([claim("9:00")], { isOpen: false });
  const ready = [verdict("10:20", "ready for Ada"), event("10:30", "ready")];
  const first = pull("10:00", ready, { number: 44 });
  const second = pull("11:00", [], { number: 45 });
  const [mergedFirst, mergedSecond] = [{ ...first, ...merged("12:00") }, { ...second, ...merged("12:00") }];
  const upToFirst = ["Build, 09:00, done", "Review, 10:00, passed", "Your call, 10:30, merged"];
  const onlySecond = ["Build, 09:00, done", "Your call, 12:00, merged"];

  // The later one was a mistake, and is closed before or after the merge, or never.
  for (const mistake of [closed("11:05"), closed("12:30"), {}]) {
    expect(say(over, mergedFirst, { ...second, ...mistake })).toEqual(upToFirst);
  }
  expect(say(work, mergedFirst, { ...second, ...closed("11:05") })).toEqual([...upToFirst, "* Build, 12:00, not started"]);
  // The later one took the place of the first, which is closed before or after the merge, or never.
  for (const givenUp of [closed("11:35"), closed("12:30"), {}]) {
    expect(say(over, { ...first, ...givenUp }, mergedSecond)).toEqual(onlySecond);
    expect(say(work, { ...first, ...givenUp }, mergedSecond)).toEqual([...onlySecond, "* Build, 12:00, not started"]);
  }
  expect(say(work, { ...first, ...closed("11:35") }, second)).toEqual(["Build, 09:00, done", "* Review, 11:00"]);

  // Both were closed, so the one that went on longest counts, or else the later one.
  const isFirst = ["Build, 09:00, done", "Review, 10:00, passed", "Your call, 10:30, closed without merging"];
  const isSecond = ["Build, 09:00, done", expect.stringMatching(/^Your call, 1\d:\d\d, closed without merging$/)];
  expect(say(over, { ...first, ...closed("13:00") }, { ...second, ...closed("11:05") })).toEqual(isFirst);
  expect(say(over, { ...first, ...closed("11:35") }, { ...second, ...closed("13:00") })).toEqual(isSecond);
  expect(say(over, { ...first, ...closed("13:00") }, { ...second, ...closed("13:00") })).toEqual(isSecond);

  // All that were merged count, and what is still to do begins after the last merge.
  expect(say(work, mergedFirst, { ...second, ...merged("11:30") })).toEqual([
    ...upToFirst, "Build, 11:00, done", "Your call, 11:30, merged", "* Build, 12:00, not started",
  ]);
  // The rest of the work, which is still open.
  expect(say(work, mergedFirst, second)).toEqual([...upToFirst, "Build, 11:00, done", "* Review, 11:00"]);
  // A design is other work than its build.
  expect(say(over, { ...first, isForDesign: true, ...closed("11:35") }, mergedSecond)).toHaveLength(5);
});

test.each([
  ["Verdict: ready for Ada\nStandards: pass — https://example.com", "passed", []],
  ["Verdict: back to Engineer\nStandards: fail — link\nSpec: pass — link\nSecurity: fail — link", "sent back", ["Standards", "Security"]],
  ["Verdict: back to the Engineer (round 1)\n\n- Spec: [fail](link)\n- Standards: pass", "sent back", ["Spec"]],
  ["Verdict: back to Engineer\n\nRound 1. Standards: pass. Spec: fail, one wording change. Spec: fail again.", "sent back", ["Spec"]],
  ["Verdict: not passed\nDesign: fail — link\nOpen: the button moves", "not passed", ["Design"]],
  ["Verdict: back to Engineer\n- Axis: standards — fail: link", "sent back", []],
])("the verdict %j is read", (text, result, failed) => {
  expect(readVerdict(text)).toEqual({ result, failed });
});

test("other words are no verdict, claim or issue of a pull request", () => {
  for (const text of ["> Verdict: ready for Ada", "Verdict: I like it", "The verdict: back to Engineer", ""]) expect(readVerdict(text)).toBeNull();
  for (const text of ["> Claimed by session cse_1", "Claimed by session cse_1, I think", ""]) expect(readClaim(text)).toBeNull();
  expect(readClaim("Released by session cse_1\r\n\r\n---")).toEqual({ kind: "release", session: "cse_1" });
  expect(listIssuesOf("Closes #4, fixes Ada-L/Website#5 and closes ada-l/budget#6. Design for #7. See #8 and #9.", "ada-l/website")).toEqual([
    { number: 4, isDesign: false }, { number: 5, isDesign: false }, { number: 7, isDesign: true },
  ]);
});
