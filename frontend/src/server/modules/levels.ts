import { and, asc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { levelInput, levelOrderInput, skillInput } from "@/shared/schemas";
import { allow, type ClubEnv } from "../auth";
import { getDb } from "../db/client";
import { levels, skills } from "../db/schema";
import { badRequest, conflict, notFound, valid } from "../http";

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
  // Recibe todos los niveles del club, del más inicial al más avanzado.
  .put("/order", allow("admin"), valid("json", levelOrderInput), async (c) => {
    const db = await getDb();
    const clubId = c.get("club").id;
    const { ids } = c.req.valid("json");
    await db.transaction(async (tx) => {
      const current = await tx.select({ id: levels.id }).from(levels).where(eq(levels.clubId, clubId)).for("update");
      if (current.length !== ids.length || current.some((l) => !ids.includes(l.id))) {
        throw badRequest("Los niveles han cambiado. Recarga la página y ordénalos de nuevo.");
      }
      for (const [i, id] of ids.entries()) {
        await tx.update(levels).set({ position: i + 1 }).where(eq(levels.id, id));
      }
    });
    return c.json({ ids });
  })
  .patch("/:id", allow("admin"), valid("json", levelInput), async (c) => {
    const db = await getDb();
    const [row] = await db
      .update(levels)
      .set(c.req.valid("json"))
      .where(and(eq(levels.clubId, c.get("club").id), eq(levels.id, c.req.param("id"))))
      .returning({ id: levels.id });
    if (!row) throw notFound("Nivel");
    return c.json(row);
  })
  // Solo si no se usa: borrar un nivel usado quitaría objetivos logrados e historial.
  .delete("/:id", allow("admin"), async (c) => {
    const db = await getDb();
    const id = c.req.param("id");
    await db.transaction(async (tx) => {
      // El bloqueo impide que alguien empiece a usarlo mientras se comprueba.
      const [level] = await tx
        .select({ name: levels.name })
        .from(levels)
        .where(and(eq(levels.clubId, c.get("club").id), eq(levels.id, id)))
        .for("update");
      if (!level) throw notFound("Nivel");
      const { rows } = await tx.execute<{ people: number; classes: number; plans: number; history: boolean }>(sql`
        select (select count(*)::int from members where level_id = ${id}) as people,
               (select count(*)::int from classes where level_id = ${id}) as classes,
               (select count(*)::int from training_plans where level_id = ${id}) as plans,
               exists (select 1 from level_changes where level_id = ${id})
                 or exists (select 1 from member_skills ms join skills k on k.id = ms.skill_id where k.level_id = ${id})
                 as history`);
      const uses = [
        rows[0].people && `${rows[0].people} ${rows[0].people === 1 ? "nadador" : "nadadores"}`,
        rows[0].classes && `${rows[0].classes} ${rows[0].classes === 1 ? "clase" : "clases"}`,
        rows[0].plans && `${rows[0].plans} ${rows[0].plans === 1 ? "plan" : "planes"}`,
      ].filter(Boolean);
      if (uses.length) throw conflict(`«${level.name}» está en uso: ${uses.join(", ")}`);
      if (rows[0].history) throw conflict(`«${level.name}» aparece en el historial de sus nadadores y no se puede eliminar`);
      await tx.delete(levels).where(eq(levels.id, id));
    });
    return c.json({ id });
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
  .patch("/skills/:skillId", allow("admin"), valid("json", skillInput), async (c) => {
    const db = await getDb();
    const [row] = await db
      .update(skills)
      .set(c.req.valid("json"))
      .where(and(eq(skills.clubId, c.get("club").id), eq(skills.id, c.req.param("skillId"))))
      .returning({ id: skills.id });
    if (!row) throw notFound("Objetivo");
    return c.json(row);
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
