/** The two ways to see the agents. */
export type AgentsView = "cards" | "chart";

/** Where the browser keeps the view that was open last. The server reads it, so that the page opens in that view at once. */
export const viewCookie = "agents-view";

export const readView = (value: unknown): AgentsView | null => (value === "cards" || value === "chart" ? value : null);
