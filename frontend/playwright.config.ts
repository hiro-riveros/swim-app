import { defineConfig, devices } from "@playwright/test";

// Necesita `npm run local` en marcha y los datos de `npm run seed`.
export default defineConfig({
  testDir: "./e2e",
  use: {
    ...devices["Desktop Chrome"],
    channel: "chrome",
    baseURL: process.env.E2E_URL ?? "http://localhost:3000",
    locale: "es-CL",
    trace: "retain-on-failure",
  },
});
