import { asc, eq, and, sql } from "drizzle-orm";
import { Hono } from "hono";
import { csrf } from "hono/csrf";
import { clubPatch } from "@/shared/schemas";
import { allow, type ClubEnv, requireClub, requireUser, type UserEnv } from "./auth";
import { getDb } from "./db/client";
import { clubs, members } from "./db/schema";
import { onError, valid } from "./http";
import { classesRoutes } from "./modules/classes";
import { clubsRoutes } from "./modules/clubs";
import { levelsRoutes } from "./modules/levels";
import { membersRoutes } from "./modules/members";
import { plansRoutes } from "./modules/plans";
import { poolsRoutes } from "./modules/pools";
import { progressRoutes } from "./modules/progress";
import { reportsRoutes } from "./modules/reports";
import { sessionsRoutes } from "./modules/sessions";

const clubRoutes = new Hono<ClubEnv>()
  .use(requireUser)
  .use(requireClub)
  .patch("/", allow("admin"), valid("json", clubPatch), async (c) => {
    const db = await getDb();
    const { id } = c.get("club");
    await db.update(clubs).set(c.req.valid("json")).where(eq(clubs.id, id));
    return c.json({ id });
  })
  .route("/levels", levelsRoutes)
  .route("/members", membersRoutes)
  .route("/members", progressRoutes)
  .route("/pools", poolsRoutes)
  .route("/classes", classesRoutes)
  .route("/sessions", sessionsRoutes)
  .route("/plans", plansRoutes)
  .route("/reports", reportsRoutes);

const meRoutes = new Hono<UserEnv>().use(requireUser).get("/", async (c) => {
  const db = await getDb();
  const user = c.get("user");
  const memberships = await db
    .select({
      clubId: clubs.id,
      clubName: clubs.name,
      timezone: clubs.timezone,
      memberId: members.id,
      fullName: members.fullName,
      role: members.role,
    })
    .from(members)
    .innerJoin(clubs, eq(clubs.id, members.clubId))
    .where(and(eq(members.userId, user.id), eq(members.active, true)))
    .orderBy(asc(clubs.name));
  return c.json({ user, memberships });
});

/** API completa. Es independiente de Next.js: se puede servir sola con @hono/node-server. */
export const app = new Hono()
  .basePath("/api")
  .use(csrf())
  .get("/health", async (c) => {
    const db = await getDb();
    await db.execute(sql`select 1`);
    return c.json({ ok: true });
  })
  .route("/me", meRoutes)
  .route("/clubs", clubsRoutes)
  .route("/clubs/:clubId", clubRoutes);

app.onError(onError);
app.notFound((c) => c.json({ error: "No encontrado" }, 404));

export type AppType = typeof app;
