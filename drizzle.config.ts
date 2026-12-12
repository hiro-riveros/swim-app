import { defineConfig } from "drizzle-kit";

// Solo para `npm run db:types`: lee la base local y genera los tipos.
// El esquema se cambia con SQL en migrations/, nunca con `drizzle-kit push`.
export default defineConfig({
  dialect: "postgresql",
  out: "./.drizzle",
  schemaFilter: ["public"],
  dbCredentials: { url: process.env.LOCAL_DB_URL ?? "" },
});
