"use client";

import { RepoList } from "../projects/repo-list";
import { addTeamRepo, removeTeamRepo } from "./actions";

/** The GitHub repos where someone's own team of agents builds, for the org chart and the open task. */
export const TeamRepos = ({ repos }: { repos: string[] }) => (
  <RepoList title="Your team on GitHub" repos={repos} add={addTeamRepo} remove={removeTeamRepo}>
    The org chart can also show what your team is building now, and a task how its work came through build and review. Choose the
    repos to look in. Only what your own GitHub account has claimed there counts, and only you see it.
  </RepoList>
);
