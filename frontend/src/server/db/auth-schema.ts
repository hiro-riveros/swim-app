import { pgSchema, text } from "drizzle-orm/pg-core";

// La tabla la gestiona Amplify: aquí solo se lee. Para cambiar usuarios se usa
// createServerAdmin (ver src/server/auth.ts).
export const user = pgSchema("auth").table("user", {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull(),
});
