import { and, asc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { levelInput, skillInput } from "@/shared/schemas";
import { allow, type ClubEnv } from "../auth";
import { getDb } from "../db/client";
import { levels, skills } from "../db/schema";
import { notFound, valid } from "../http";

export const levelsRoutes = new Hono<ClubEnv>()
  .get("/", async (c) => {
    const db = await getDb();
    const clubId = c.get("club").id;
    const [levelRows, skillRows] = await Promise.all([
      db.select().from(levels).where(eq(levels.clubId, clubId)).orderBy(asc(levels.position)),
      db.select().from(skills).where(eq(skills.clubId, clubId)).orderBy(asc(skills.position)),
    ]);
    return c.json(
      levelRows.map((l) => ({
        id: l.id,
        name: l.name,
        skills: skillRows.filter((s) => s.levelId === l.id).map((s) => ({ id: s.id, name: s.name })),
      })),
    );
  })
  .post("/", allow("admin"), valid("json", levelInput), async (c) => {
    const db = await getDb();
    const clubId = c.get("club").id;
    const [row] = await db
      .insert(levels)
      .values({
        clubId,
        name: c.req.valid("json").name,
        position: sql`(select coalesce(max(position), 0) + 1 from levels where club_id = ${clubId})`,
      })
      .returning({ id: levels.id });
    return c.json(row, 201);
  })
  .post("/:id/skills", allow("admin"), valid("json", skillInput), async (c) => {
    const db = await getDb();
    const levelId = c.req.param("id");
    const [row] = await db
      .insert(skills)
      .values({
        clubId: c.get("club").id,
        levelId,
        name: c.req.valid("json").name,
        position: sql`(select coalesce(max(position), 0) + 1 from skills where level_id = ${levelId})`,
      })
      .returning({ id: skills.id });
    return c.json(row, 201);
  })
  .delete("/skills/:skillId", allow("admin"), async (c) => {
    const db = await getDb();
    const [row] = await db
      .delete(skills)
      .where(and(eq(skills.clubId, c.get("club").id), eq(skills.id, c.req.param("skillId"))))
      .returning({ id: skills.id });
    if (!row) throw notFound("Objetivo");
    return c.json(row);
  });
