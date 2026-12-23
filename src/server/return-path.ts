/** A path inside this app to go to after sign-in. Anything that could leave the app becomes "/". */
export function safeReturnPath(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/")) return "/";
  const base = "http://app.invalid";
  try {
    const url = new URL(value, base);
    const path = `${url.pathname}${url.search}`;
    // "/..//other.site" keeps the origin but resolves to "//other.site", which leaves the app.
    return url.origin === base && !path.startsWith("//") ? path : "/";
  } catch {
    return "/";
  }
}
