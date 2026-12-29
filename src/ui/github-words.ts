/** Says that repos on GitHub can't be found, and what may help. */
export const describeMissingRepos = (repos: string[]) =>
  `Dandori can’t find ${new Intl.ListFormat("en-GB").format(repos)}. If it is private, the Dandori GitHub App has to be installed there.`;
