/** The two sides of an open task. */
export type TaskTab = "details" | "activity";
export const readTaskTab = (value: unknown): TaskTab => (value === "activity" ? value : "details");

/** The task that is open over a view, and which side of it. */
export type OpenTaskAddress = { task?: string; tab?: TaskTab };

/** Reads the open task from an address. */
export const readOpenTask = ({ task, tab }: Record<string, string | string[] | undefined>): OpenTaskAddress => ({
  task: typeof task === "string" ? task : undefined,
  tab: readTaskTab(tab),
});

/** Where a view is, with what it shows and the task that is open over it. What is left out is as the view starts. */
export function writeViewAddress(path: string, { task, tab, ...shown }: OpenTaskAddress & Record<string, string | undefined>) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries({ ...shown, task, tab: task && tab === "activity" ? tab : undefined })) {
    if (value) query.set(name, value);
  }
  return query.size > 0 ? `${path}?${query}` : path;
}

/** Opens an address of this same page when its link is clicked. What it shows is already here, so nothing is fetched. */
export const openInPage = (address: string) => (event: { preventDefault: () => void }) => {
  event.preventDefault();
  window.history.pushState(null, "", address);
};
