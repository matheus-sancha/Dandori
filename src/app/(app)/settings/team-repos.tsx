"use client";

import { RepoList } from "../projects/repo-list";
import { addTeamRepo, removeTeamRepo } from "./actions";

/** More GitHub repos where someone's own team of agents works, for the office on the Agents screen and the open task. */
export const TeamRepos = ({ repos }: { repos: string[] }) => (
  <RepoList title="Other repos your agents work in" repos={repos} add={addTeamRepo} remove={removeTeamRepo}>
    The office on the Agents screen shows what your agents are building on GitHub, and a task how its work came through build and
    review. Dandori looks in the repos of your projects by itself. Add a repo here only when it belongs to none of them. Only what
    your own GitHub account has claimed there counts, and only you see it.
  </RepoList>
);
