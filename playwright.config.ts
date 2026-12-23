import { defineConfig } from "@playwright/test";

/** Checks the running app (`npm start`) with real links, at desktop and phone size. */
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 20_000 },
  // All tests share the one owner's list.
  workers: 1,
  use: {
    baseURL: "http://localhost:8787",
    channel: "chrome",
    proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost" } : undefined,
    // Lets Chrome on Linux use the system's voices; other systems ignore it.
    launchOptions: { args: ["--enable-speech-dispatcher"] },
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 940 }, deviceScaleFactor: 1.5 } },
    { name: "phone", use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } },
  ],
});
