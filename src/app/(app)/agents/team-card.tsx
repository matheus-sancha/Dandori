import { nameGitHubItem, writeGitHubAddress } from "@/github-address";
import type { TeamWork } from "@/model";
import { describeAge } from "@/ui/day";
import { HalfCircleIcon, RepeatIcon, WarningIcon } from "@/ui/icons";
import tasks from "./agent-tasks.module.css";
import { ChartCard, Status } from "./chart-card";
import styles from "./team-card.module.css";
import { useLatest } from "../use-latest";

/** GitHub answers a limited number of questions an hour, and this still shows a change within a minute. */
const pause = 45_000;

/**
 * What the viewer's team is building on GitHub. It is called Team and not Hourly run, because an hourly run claims its work
 * there in the same words as a live session.
 */
export function TeamCard({ repoCount }: { repoCount: number }) {
  const { latest: work, isBehind } = useLatest<TeamWork | null>("/agents/team", null, pause);
  const isUnread = isBehind || (work !== null && (work.isIncomplete || work.missing.length > 0));
  const items = work?.items ?? [];
  return (
    <ChartCard
      look="outside"
      picture={
        <span className={styles.square}>
          <RepeatIcon />
        </span>
      }
      name="Team"
      from="From GitHub"
      status={
        isUnread ? (
          <Status look="warning" icon={<WarningIcon />}>
            Can’t read GitHub
          </Status>
        ) : !work ? (
          <Status look="idle">Looking at GitHub…</Status>
        ) : items.length > 0 ? (
          <Status icon={<HalfCircleIcon />}>Building {items.length === 1 ? "1 item" : `${items.length} items`}</Status>
        ) : (
          <Status look="idle">Nothing being built</Status>
        )
      }
    >
      {items.length > 0 && (
        <ul className={tasks.tasks}>
          {items.map((item) => (
            <li key={nameGitHubItem(item)}>
              <a href={writeGitHubAddress(item)} target="_blank" rel="noreferrer" className={tasks.task}>
                <strong>{item.title}</strong>
                <small>{item.repo}</small>
                <small>
                  {item.isInReview ? "Being reviewed" : "Being built"} · started {describeAge(item.age).toLowerCase()}
                </small>
              </a>
            </li>
          ))}
        </ul>
      )}
      {work && work.missing.length > 0 && (
        <p className={styles.say}>
          Dandori can’t find {new Intl.ListFormat("en").format(work.missing)}. If it is private, the Dandori GitHub App has to be installed there.
        </p>
      )}
      {isBehind || work?.isIncomplete ? (
        <p className={styles.say}>Dandori tries again by itself. The rest of the chart still works.</p>
      ) : !work ? (
        <p className={styles.say}>This can take a few seconds.</p>
      ) : (
        !isUnread &&
        items.length === 0 && (
          <p className={styles.say}>No issue or pull request is claimed in the {repoCount === 1 ? "repo" : `${repoCount} repos`} you chose.</p>
        )
      )}
    </ChartCard>
  );
}
