import { isSameRepo, nameGitHubItem, writeGitHubAddress } from "@/github-address";
import type { Task, WorkPath, WorkStep } from "@/model";
import { describeAge } from "@/ui/day";
import { CancelIcon, CheckmarkIcon, HalfCircleIcon, SentBackIcon, WarningIcon } from "@/ui/icons";
import { useLatest } from "../../use-latest";
import { TaskSection } from "./task-section";
import styles from "./build-and-review.module.css";

/** GitHub answers a limited number of questions an hour, and this still shows a change within a minute. */
const pause = 45_000;

/** How the viewer's own team brought the work of a task to where it is on GitHub. Without a link to one of their repos there is nothing to ask. */
export function BuildAndReview({ task, teamRepos }: { task: Task; teamRepos: string[] }) {
  const links = task.githubLinks.filter(({ repo }) => teamRepos.some((other) => isSameRepo(other, repo)));
  // Another link can lead to other work, which it looks for at once.
  return links.length > 0 && <FollowedWork key={links.map(({ id }) => id).join()} taskId={task.id} />;
}

function FollowedWork({ taskId }: { taskId: string }) {
  const { latest: path, isBehind } = useLatest<WorkPath | null>(`/work-path?task=${taskId}`, null, pause);
  const { item, steps, missing } = path ?? { item: null, steps: [], missing: [] };
  const hasSteps = item !== null && steps.length > 0;
  // Nobody in the team claimed any of it.
  if (path && !hasSteps && missing.length === 0) return null;
  return (
    <TaskSection title="Build and review" aside={hasSteps && <small className={styles.quiet}>{nameGitHubItem(item)}</small>}>
      {/* It is always there, so that a screen reader says what appears in it. */}
      <div role="status" className={styles.status}>
        {hasSteps ? (
          isBehind && <Trouble>GitHub can’t be read, so this may be out of date.</Trouble>
        ) : path || isBehind ? (
          <>
            <Trouble>Can’t read GitHub</Trouble>
            <p className={styles.quiet}>
              {path
                ? `Dandori can’t find ${new Intl.ListFormat("en-GB").format(missing)}. If it is private, the Dandori GitHub App has to be installed there.`
                : "Dandori tries again by itself. The rest of the task still works."}
            </p>
          </>
        ) : (
          <p className={styles.quiet}>Looking at GitHub…</p>
        )}
      </div>
      {hasSteps && (
        <div className={styles.path}>
          <ol className={styles.steps}>
            {steps.map((step, index) => (
              <Step key={index} step={step} repo={item.repo} />
            ))}
          </ol>
        </div>
      )}
    </TaskSection>
  );
}

const Trouble = ({ children }: { children: string }) => (
  <p className={styles.trouble}>
    <WarningIcon />
    {children}
  </p>
);

const roles: Record<WorkStep["name"], string> = { Design: "Designer", Build: "Engineer", Review: "Reviewers", "Your call": "You" };

const looks = {
  now: <HalfCircleIcon />,
  done: <CheckmarkIcon />,
  back: <SentBackIcon />,
  failed: <WarningIcon />,
  closed: <CancelIcon />,
};

function Step({ step, repo }: { step: WorkStep; repo: string }) {
  const { name, isCurrent, outcome, pull, age } = step;
  const { look, words } = isCurrent ? { look: "now" as const, words: describeNow(step) } : describeOutcome(step);
  const address = pull === null ? null : { repo, number: pull };
  return (
    <li className={styles.step} data-look={look} aria-current={isCurrent ? "step" : undefined}>
      {looks[look]}
      <span className={styles.what}>
        {address ? (
          <a
            href={writeGitHubAddress(address)}
            target="_blank"
            rel="noreferrer"
            aria-label={`${name}: open the pull request ${nameGitHubItem(address)} on GitHub`}
          >
            {name}
          </a>
        ) : (
          <strong>{name}</strong>
        )}{" "}
        <span>{roles[name]}</span>
      </span>
      <span className={styles.how} data-plain={outcome === "done" || (outcome === "passed" && !isCurrent) || undefined}>
        {isCurrent && <strong>Now</strong>}
        {isCurrent && words && (
          <>
            <span aria-hidden="true">·</span>
            {name === "Your call" && <WarningIcon />}
          </>
        )}
        {words && <span>{words}</span>}
      </span>
      <span className={styles.when}>
        {name === "Your call" || outcome === "not started" ? "Ready" : "Started"} {describeAge(age).toLowerCase()}
      </span>
    </li>
  );
}

/** What else there is to know about the step that the work is at. */
function describeNow({ name, outcome }: WorkStep): string | null {
  if (outcome === "unclaimed") return "nobody has it";
  if (outcome === "not started") return "not started yet";
  if (outcome === null) return null;
  return name === "Your call" ? "the review didn’t pass" : `${outcome}, not handed over yet`;
}

function describeOutcome({ name, outcome, failed }: WorkStep): { look: keyof typeof looks; words: string } {
  const which = failed.length > 0 ? `: ${new Intl.ListFormat("en-GB").format(failed)}` : "";
  switch (outcome) {
    case "sent back":
      return { look: "back", words: name === "Your call" ? "You sent it back" : `Sent back${which}` };
    case "not passed":
      return { look: "failed", words: `Not passed${which}` };
    case "closed":
      return { look: "closed", words: "Closed" };
    case "closed without merging":
      return { look: "closed", words: "Closed without merging" };
    case "passed":
      return { look: "done", words: "Passed" };
    case "merged":
      return { look: "done", words: "Merged" };
    default:
      return { look: "done", words: "Done" };
  }
}
