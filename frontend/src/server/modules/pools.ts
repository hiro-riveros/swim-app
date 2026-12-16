import { and, asc, eq, gt, sql } from "drizzle-orm";
import { Hono } from "hono";
import { poolInput } from "@/shared/schemas";
import { allow, type ClubEnv } from "../auth";
import { getDb } from "../db/client";
import { lanes, pools } from "../db/schema";
import { conflict, notFound, pgError, valid } from "../http";

const inUse = (what: string) => conflict(`${what} tiene clases, actuales o pasadas, y no se puede quitar`);

export const poolsRoutes = new Hono<ClubEnv>()
  .get("/", async (c) => {
    const db = await getDb();
    const clubId = c.get("club").id;
    const [poolRows, laneRows] = await Promise.all([
      db.select().from(pools).where(eq(pools.clubId, clubId)).orderBy(asc(pools.name)),
      db.select().from(lanes).where(eq(lanes.clubId, clubId)).orderBy(asc(lanes.number)),
    ]);
    return c.json(
      poolRows.map((p) => ({
        id: p.id,
        name: p.name,
        lengthM: p.lengthM,
        opensAt: p.opensAt.slice(0, 5),
        closesAt: p.closesAt.slice(0, 5),
        lanes: laneRows.filter((l) => l.poolId === p.id).map((l) => ({ id: l.id, number: l.number })),
      })),
    );
  })
  .post("/", allow("admin"), valid("json", poolInput), async (c) => {
    const db = await getDb();
    const { laneCount, ...input } = c.req.valid("json");
    const clubId = c.get("club").id;
    const pool = await db.transaction(async (tx) => {
      const [row] = await tx.insert(pools).values({ ...input, clubId }).returning({ id: pools.id });
      await tx
        .insert(lanes)
        .values(Array.from({ length: laneCount }, (_, i) => ({ clubId, poolId: row.id, number: i + 1 })));
      return row;
    });
    return c.json(pool, 201);
  })
  .put("/:id", allow("admin"), valid("json", poolInput), async (c) => {
    const db = await getDb();
    const { laneCount, ...input } = c.req.valid("json");
    const clubId = c.get("club").id;
    const poolId = c.req.param("id");
    await db.transaction(async (tx) => {
      const [pool] = await tx
        .update(pools)
        .set(input)
        .where(and(eq(pools.clubId, clubId), eq(pools.id, poolId)))
        .returning({ id: pools.id });
      if (!pool) throw notFound("Piscina");

      // Ninguna clase con sesiones por delante puede quedar fuera del horario nuevo.
      const { rows: outside } = await tx.execute<{ name: string; time: string }>(sql`
        select k.name, to_char(k.start_time, 'HH24:MI') as time from classes k
        where k.pool_id = ${poolId}
          and (k.start_time < ${input.opensAt}::time
            or extract(epoch from k.start_time) / 60 + k.duration_min > extract(epoch from ${input.closesAt}::time) / 60)
          and exists (select 1 from class_sessions s where s.class_id = k.id and s.starts_at > now())
        order by k.start_time limit 1`);
      if (outside[0]) throw conflict(`«${outside[0].name}» empieza a las ${outside[0].time} y quedaría fuera del horario`);

      const { rows: taken } = await tx.execute<{ name: string; number: number }>(sql`
        select k.name, l.number from lanes l
        join class_lanes cl on cl.lane_id = l.id join classes k on k.id = cl.class_id
        where l.pool_id = ${poolId} and l.number > ${laneCount} order by l.number, k.name limit 1`);
      if (taken[0]) throw conflict(`«${taken[0].name}» usa la pista ${taken[0].number}: cámbiala de pista primero`);
      try {
        await tx.delete(lanes).where(and(eq(lanes.poolId, poolId), gt(lanes.number, laneCount)));
      } catch (err) {
        if (pgError(err)?.code === "23503") throw inUse("Alguna de esas pistas");
        throw err;
      }
      await tx
        .insert(lanes)
        .values(Array.from({ length: laneCount }, (_, i) => ({ clubId, poolId, number: i + 1 })))
        .onConflictDoNothing({ target: [lanes.poolId, lanes.number] });
    });
    return c.json({ id: poolId });
  })
  .delete("/:id", allow("admin"), async (c) => {
    const db = await getDb();
    const where = and(eq(pools.clubId, c.get("club").id), eq(pools.id, c.req.param("id")));
    try {
      const [row] = await db.delete(pools).where(where).returning({ id: pools.id });
      if (!row) throw notFound("Piscina");
      return c.json(row);
    } catch (err) {
      if (pgError(err)?.code === "23503") throw inUse("Esta piscina");
      throw err;
    }
  });
