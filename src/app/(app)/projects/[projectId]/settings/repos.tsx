"use client";

import { addRepo, removeRepo } from "../../actions";
import { RepoList } from "../../repo-list";

type ReposProps = {
  projectId: string;
  /** Each written as owner/name, in the order they were added. */
  repos: string[];
};

/** The GitHub repos that a project is about, which its Lead lists. */
export const Repos = ({ projectId, repos }: ReposProps) => (
  <RepoList title="GitHub repos" repos={repos} add={(repo) => addRepo(projectId, repo)} remove={(repo) => removeRepo(projectId, repo)}>
    The repos that this project is about, if there are any. A task can link to issues and pull requests in any repo, also one that isn’t here.
  </RepoList>
);
