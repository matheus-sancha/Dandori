/** The ways to see the agents. */
const views = ["cards", "chart", "office"] as const;
export type AgentsView = (typeof views)[number];

/** Where the browser keeps the view that was open last. The server reads it, so that the page opens in that view at once. */
export const viewCookie = "agents-view";

export const readView = (value: unknown): AgentsView | null => views.find((view) => view === value) ?? null;
