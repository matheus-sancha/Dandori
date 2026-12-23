import { chromium } from "playwright-core";

/** Starts the Chrome installed on this computer, or the Chromium at `CHROMIUM_PATH`. */
export function launchChrome() {
  const executablePath = process.env.CHROMIUM_PATH;
  return chromium.launch(executablePath ? { executablePath } : { channel: "chrome" });
}
