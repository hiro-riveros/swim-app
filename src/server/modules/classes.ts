import { and, asc, count, eq, inArray, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { classInput, enrollmentInput } from "@/shared/schemas";
import { allow, type ClubEnv } from "../auth";
import { type Db, getDb } from "../db/client";
import { classes, classLanes, enrollments, lanes, levels, members, pools } from "../db/schema";
import { badRequest, conflict, notFound, pgError, valid } from "../http";
import { today } from "../time";

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/**
 * Horarios de una clase en la hora local del club: las 19:00 siguen siendo las
 * 19:00 al cruzar un cambio de hora.
 */
const slotsOf = (classId: string, timezone: string) => sql`
  select c.id as class_id, c.club_id, c.pool_id, c.coach_id,
         (d::date + c.start_time) at time zone ${timezone} as starts_at,
         (d::date + c.start_time) at time zone ${timezone} + make_interval(mins => c.duration_min) as ends_at
  from classes c
  cross join lateral generate_series(c.starts_on::timestamp, c.ends_on::timestamp, interval '1 day') d
  where c.id = ${classId} and extract(isodow from d)::smallint = any (c.weekdays)`;

/** Explica con qué choca la clase: pista o entrenador, otra clase y fecha. */
async function describeConflict(tx: Db, classId: string, timezone: string, constraint?: string) {
  const when = sql`to_char(o.starts_at at time zone ${timezone}, 'DD-MM-YYYY "a las" HH24:MI')`;
  if (constraint === "coach_no_overlap") {
    const { rows } = await tx.execute<{ name: string; at: string }>(sql`
      with slots as (${slotsOf(classId, timezone)})
      select k.name, ${when} as at
      from slots s
      join class_sessions o on o.coach_id = s.coach_id and o.status = 'scheduled'
        and tstzrange(o.starts_at, o.ends_at) && tstzrange(s.starts_at, s.ends_at)
      join classes k on k.id = o.class_id
      order by o.starts_at limit 1`);
    if (rows[0]) return `El entrenador ya tiene «${rows[0].name}» el ${rows[0].at}`;
  }
  const { rows } = await tx.execute<{ name: string; at: string; number: number }>(sql`
    with slots as (${slotsOf(classId, timezone)})
    select k.name, l.number, ${when} as at
    from slots s
    join class_lanes cl on cl.class_id = s.class_id
    join lane_bookings o on o.lane_id = cl.lane_id
      and tstzrange(o.starts_at, o.ends_at) && tstzrange(s.starts_at, s.ends_at)
    join lanes l on l.id = o.lane_id
    join class_sessions cs on cs.id = o.session_id
    join classes k on k.id = cs.class_id
    order by o.starts_at, l.number limit 1`);
  return rows[0]
    ? `La pista ${rows[0].number} ya está ocupada por «${rows[0].name}» el ${rows[0].at}`
    : "Ese horario ya está ocupado";
}

export const classesRoutes = new Hono<ClubEnv>()
  .use(allow("admin", "coach"))
  .get("/", async (c) => {
    const db = await getDb();
    const clubId = c.get("club").id;
    const [rows, laneRows] = await Promise.all([
      db
        .select({
          id: classes.id,
          name: classes.name,
          levelName: levels.name,
          poolName: pools.name,
          coachName: members.fullName,
          weekdays: classes.weekdays,
          startTime: classes.startTime,
          durationMin: classes.durationMin,
          startsOn: classes.startsOn,
          endsOn: classes.endsOn,
          capacity: classes.capacity,
          enrolled: sql<number>`(select count(*)::int from enrollments e
            where e.class_id = ${classes.id} and e.ends_on is null)`,
        })
        .from(classes)
        .innerJoin(pools, eq(pools.id, classes.poolId))
        .innerJoin(members, eq(members.id, classes.coachId))
        .leftJoin(levels, eq(levels.id, classes.levelId))
        .where(eq(classes.clubId, clubId))
        .orderBy(asc(classes.startTime), asc(classes.name)),
      db
        .select({ classId: classLanes.classId, number: lanes.number })
        .from(classLanes)
        .innerJoin(lanes, eq(lanes.id, classLanes.laneId))
        .where(eq(classLanes.clubId, clubId))
        .orderBy(asc(lanes.number)),
    ]);
    return c.json(
      rows.map((r) => ({
        ...r,
        startTime: r.startTime.slice(0, 5),
        lanes: laneRows.filter((l) => l.classId === r.id).map((l) => l.number),
      })),
    );
  })
  .post("/", allow("admin"), valid("json", classInput), async (c) => {
    const db = await getDb();
    const { laneIds: rawLaneIds, ...input } = c.req.valid("json");
    const laneIds = [...new Set(rawLaneIds)];
    const club = c.get("club");

    const result = await db.transaction(async (tx) => {
      const [pool] = await tx
        .select()
        .from(pools)
        .where(and(eq(pools.clubId, club.id), eq(pools.id, input.poolId)));
      if (!pool) throw notFound("Piscina");
      const start = toMinutes(input.startTime);
      if (start < toMinutes(pool.opensAt) || start + input.durationMin > toMinutes(pool.closesAt)) {
        throw badRequest(`${pool.name} abre de ${pool.opensAt.slice(0, 5)} a ${pool.closesAt.slice(0, 5)}`);
      }
      const [coach] = await tx
        .select({ id: members.id })
        .from(members)
        .where(
          and(
            eq(members.clubId, club.id),
            eq(members.id, input.coachId),
            eq(members.role, "coach"),
            eq(members.active, true),
          ),
        );
      if (!coach) throw notFound("Entrenador");

      const [cls] = await tx
        .insert(classes)
        .values({ ...input, weekdays: [...new Set(input.weekdays)].sort(), clubId: club.id })
        .returning({ id: classes.id });
      await tx
        .insert(classLanes)
        .values(laneIds.map((laneId) => ({ clubId: club.id, poolId: pool.id, classId: cls.id, laneId })));

      try {
        // En un savepoint: si choca, la clase sigue visible para explicar con qué.
        const sessions = await tx.transaction(async (sp) => {
          const { rowCount } = await sp.execute(sql`
            insert into class_sessions (club_id, class_id, coach_id, starts_at, ends_at)
            select club_id, class_id, coach_id, starts_at, ends_at
            from (${slotsOf(cls.id, club.timezone)}) slots`);
          await sp.execute(sql`
            insert into lane_bookings (club_id, session_id, pool_id, lane_id, starts_at, ends_at)
            select s.club_id, s.id, l.pool_id, l.lane_id, s.starts_at, s.ends_at
            from class_sessions s join class_lanes l on l.class_id = s.class_id
            where s.class_id = ${cls.id}`);
          return rowCount ?? 0;
        });
        if (sessions === 0) throw badRequest("Ninguno de esos días cae entre las fechas elegidas");
        return { id: cls.id, sessions };
      } catch (err) {
        const pg = pgError(err);
        if (pg?.code !== "23P01") throw err;
        throw conflict(await describeConflict(tx, cls.id, club.timezone, pg.constraint));
      }
    });
    return c.json(result, 201);
  })
  .get("/:id/enrollments", async (c) => {
    const db = await getDb();
    const rows = await db
      .select({ memberId: members.id, fullName: members.fullName, levelName: levels.name })
      .from(enrollments)
      .innerJoin(members, eq(members.id, enrollments.memberId))
      .leftJoin(levels, eq(levels.id, members.levelId))
      .where(
        and(
          eq(enrollments.clubId, c.get("club").id),
          eq(enrollments.classId, c.req.param("id")),
          isNull(enrollments.endsOn),
        ),
      )
      .orderBy(asc(members.fullName));
    return c.json(rows);
  })
  .post("/:id/enrollments", allow("admin"), valid("json", enrollmentInput), async (c) => {
    const db = await getDb();
    const club = c.get("club");
    const classId = c.req.param("id");
    const { memberId } = c.req.valid("json");
    await db.transaction(async (tx) => {
      // Bloquea la clase: dos inscripciones a la última plaza van una tras otra.
      const [cls] = await tx
        .select({ capacity: classes.capacity })
        .from(classes)
        .where(and(eq(classes.clubId, club.id), eq(classes.id, classId)))
        .for("update");
      if (!cls) throw notFound("Curso");
      const [member] = await tx
        .select({ id: members.id })
        .from(members)
        .where(
          and(
            eq(members.clubId, club.id),
            eq(members.id, memberId),
            eq(members.role, "swimmer"),
            eq(members.active, true),
          ),
        );
      if (!member) throw notFound("Nadador");
      const active = and(eq(enrollments.classId, classId), isNull(enrollments.endsOn));
      const [already] = await tx
        .select({ id: enrollments.id })
        .from(enrollments)
        .where(and(active, inArray(enrollments.memberId, [memberId])));
      if (already) throw conflict("Este nadador ya está inscrito en la clase");
      const [{ total }] = await tx.select({ total: count() }).from(enrollments).where(active);
      if (total >= cls.capacity) throw conflict("La clase está completa");
      await tx.insert(enrollments).values({ clubId: club.id, classId, memberId, startsOn: today(club.timezone) });
    });
    return c.json({ memberId }, 201);
  })
  .delete("/:id/enrollments/:memberId", allow("admin"), async (c) => {
    const db = await getDb();
    const club = c.get("club");
    const [row] = await db
      .update(enrollments)
      .set({ endsOn: today(club.timezone) })
      .where(
        and(
          eq(enrollments.clubId, club.id),
          eq(enrollments.classId, c.req.param("id")),
          eq(enrollments.memberId, c.req.param("memberId")),
          isNull(enrollments.endsOn),
        ),
      )
      .returning({ id: enrollments.id });
    if (!row) throw notFound("Inscrito");
    return c.json(row);
  });
