import { asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { poolInput } from "@/shared/schemas";
import { allow, type ClubEnv } from "../auth";
import { getDb } from "../db/client";
import { lanes, pools } from "../db/schema";
import { valid } from "../http";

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
  });
