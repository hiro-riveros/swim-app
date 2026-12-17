import { defineConfig, devices } from "@playwright/test";

// Recorre la app de `docker compose up`, con los datos de `npm run seed`. Con
// E2E_URL=http://localhost:3000 recorre la de `npm run dev`.
export default defineConfig({
  testDir: "./e2e",
  use: {
    ...devices["Desktop Chrome"],
    channel: "chrome",
    baseURL: process.env.E2E_URL ?? "http://localhost:8090",
    locale: "es-CL",
    trace: "retain-on-failure",
  },
});
