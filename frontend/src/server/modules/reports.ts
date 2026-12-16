import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { rangeQuery } from "@/shared/schemas";
import { allow, type ClubEnv } from "../auth";
import { getDb } from "../db/client";
import { valid } from "../http";

export const reportsRoutes = new Hono<ClubEnv>()
  // Uso de pistas: horas reservadas frente a horas que la piscina está abierta.
  .get("/lane-usage", allow("admin"), valid("query", rangeQuery), async (c) => {
    const db = await getDb();
    const { from, to } = c.req.valid("query");
    const club = c.get("club");
    const { rows } = await db.execute<{
      poolId: string;
      poolName: string;
      lane: number;
      bookedHours: number;
      openHours: number;
    }>(sql`
      select p.id as "poolId", p.name as "poolName", l.number as lane,
             coalesce(sum(extract(epoch from b.ends_at - b.starts_at)) / 3600, 0)::float as "bookedHours",
             (extract(epoch from p.closes_at - p.opens_at) / 3600 * (${to}::date - ${from}::date + 1))::float
               as "openHours"
      from lanes l join pools p on p.id = l.pool_id
      left join lane_bookings b on b.lane_id = l.id
        and b.starts_at >= ${from}::date::timestamp at time zone ${club.timezone}
        and b.starts_at < (${to}::date + 1)::timestamp at time zone ${club.timezone}
      where l.club_id = ${club.id}
      group by p.id, l.id
      order by p.name, l.number`);
    return c.json(rows);
  });
