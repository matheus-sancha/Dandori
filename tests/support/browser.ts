/** A browser without JavaScript: it keeps cookies, follows links and presses buttons. */
export class Browser {
  readonly #home: string;
  readonly #cookies = new Map<string, string>();
  #html = "";
  /** The address of the page it is on. */
  url = "";

  constructor(home: string) {
    this.#home = home;
  }

  /** Opens an address and follows redirects, stopping at the first one that leaves the app for good. */
  async open(address: string, init: RequestInit = {}): Promise<void> {
    this.url = new URL(address, this.url || this.#home).href;
    if (new URL(this.url).hostname.endsWith(".example")) return;

    const inApp = this.url.startsWith(this.#home);
    const cookie = [...this.#cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    const response = await fetch(this.url, { ...init, redirect: "manual", headers: inApp ? { Cookie: cookie, Origin: this.#home } : {} });
    for (const header of response.headers.getSetCookie()) {
      const [, name, value] = header.match(/^([^=]+)=([^;]*)/)!;
      if (/max-age=0/i.test(header)) this.#cookies.delete(name!);
      else this.#cookies.set(name!, value!);
    }

    const location = response.headers.get("location");
    if (location) return this.open(location);
    this.#html = await response.text();
  }

  /** Presses a button, sending the form it is in. */
  async press(label: string): Promise<void> {
    for (const [, form] of this.#html.matchAll(/<form[^>]*>(.*?)<\/form>/gs)) {
      const button = form!.match(new RegExp(`<button([^>]*)>${label}</button>`));
      if (!button) continue;
      const fields = new FormData();
      const inputs = [...form!.matchAll(/<input([^>]*)>/g)].map((input) => input[1]!);
      for (const attributes of [...inputs, button[1]!]) {
        const name = attribute(attributes, "name");
        if (name) fields.set(name, attribute(attributes, "value"));
      }
      return this.open(this.url, { method: "POST", body: fields });
    }
    throw new Error(`There is no "${label}" button at ${this.url}.`);
  }

  /** Signs in from the page it is on, or from the app's first page. */
  async signIn(githubLogin: string): Promise<void> {
    if (!this.url) await this.open("/");
    await this.press("Sign in with GitHub");
    await this.press(`Continue as ${githubLogin}`);
  }

  /** The words on the page. */
  get text(): string {
    return this.#html.replace(/<script.*?<\/script>/gs, "").replace(/<[^>]*>/g, "");
  }
}

function attribute(attributes: string, name: string): string {
  const value = attributes.match(new RegExp(`(?:^| )${name}="([^"]*)"`))?.[1] ?? "";
  return value.replaceAll("&quot;", '"').replaceAll("&amp;", "&");
}
