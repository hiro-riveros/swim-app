import { and, asc, count, eq, inArray, isNull, type SQL, sql } from "drizzle-orm";
import { Hono } from "hono";
import { type ClassInput, classInput, enrollmentInput } from "@/shared/schemas";
import { allow, type ClubEnv } from "../auth";
import { type Db, getDb } from "../db/client";
import { attendance, classes, classLanes, classSessions, enrollments, lanes, levels, members, pools } from "../db/schema";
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

const localDay = (column: SQL, timezone: string) => sql`(${column} at time zone ${timezone})::date`;

/** Sesiones que un cambio de horario puede mover: futuras y sin lista pasada. */
const movable = (classId: string) => sql`
  s.class_id = ${classId} and s.starts_at > now()
  and not exists (select 1 from attendance a where a.session_id = s.id)`;

/**
 * Horarios que le faltan por dar a una clase ya existente. Un día que conserva
 * su sesión (ya empezó o ya se pasó lista) no recibe una segunda.
 */
const futureSlotsOf = (classId: string, timezone: string) => sql`
  select f.*, ${localDay(sql`f.starts_at`, timezone)} as day
  from (${slotsOf(classId, timezone)}) f
  where f.starts_at > now() and not exists (
    select 1 from class_sessions s
    where s.class_id = f.class_id and not (${movable(classId)})
      and ${localDay(sql`s.starts_at`, timezone)} = ${localDay(sql`f.starts_at`, timezone)})`;

/** Explica con qué choca la clase en los horarios `slots`: pista o entrenador, otra clase y fecha. */
async function describeConflict(tx: Db, classId: string, slots: SQL, timezone: string, constraint?: string) {
  const when = sql`to_char(o.starts_at at time zone ${timezone}, 'DD-MM-YYYY "a las" HH24:MI')`;
  if (constraint === "coach_no_overlap") {
    const { rows } = await tx.execute<{ name: string; at: string }>(sql`
      with slots as (${slots})
      select k.name, ${when} as at
      from slots s
      join class_sessions o on o.coach_id = s.coach_id and o.class_id <> ${classId} and o.status = 'scheduled'
        and tstzrange(o.starts_at, o.ends_at) && tstzrange(s.starts_at, s.ends_at)
      join classes k on k.id = o.class_id
      order by o.starts_at limit 1`);
    if (rows[0]) return `El entrenador ya tiene «${rows[0].name}» el ${rows[0].at}`;
  }
  const { rows } = await tx.execute<{ name: string; at: string; number: number }>(sql`
    with slots as (${slots})
    select k.name, l.number, ${when} as at
    from slots s
    join class_lanes cl on cl.class_id = s.class_id
    join lane_bookings o on o.lane_id = cl.lane_id
      and tstzrange(o.starts_at, o.ends_at) && tstzrange(s.starts_at, s.ends_at)
    join lanes l on l.id = o.lane_id
    join class_sessions cs on cs.id = o.session_id and cs.class_id <> ${classId}
    join classes k on k.id = cs.class_id
    order by o.starts_at, l.number limit 1`);
  return rows[0]
    ? `La pista ${rows[0].number} ya está ocupada por «${rows[0].name}» el ${rows[0].at}`
    : "Ese horario ya está ocupado";
}

/** La clase cabe en el horario de la piscina y su entrenador sigue activo. */
async function checkPoolAndCoach(tx: Db, clubId: string, input: Omit<ClassInput, "laneIds">) {
  // Bloqueo compartido: el horario de la piscina no cambia mientras se guarda la clase.
  const [pool] = await tx
    .select()
    .from(pools)
    .where(and(eq(pools.clubId, clubId), eq(pools.id, input.poolId)))
    .for("share");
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
        eq(members.clubId, clubId),
        eq(members.id, input.coachId),
        eq(members.role, "coach"),
        eq(members.active, true),
      ),
    );
  if (!coach) throw notFound("Entrenador");
}

/** Bloquea la clase y sus sesiones: nadie pasa lista ni se inscribe mientras tanto. */
async function lockClass(tx: Db, clubId: string, classId: string) {
  const [cls] = await tx
    .select()
    .from(classes)
    .where(and(eq(classes.clubId, clubId), eq(classes.id, classId)))
    .for("update");
  if (!cls) throw notFound("Curso");
  await tx.select({ id: classSessions.id }).from(classSessions).where(eq(classSessions.classId, classId)).for("update");
  return cls;
}

const weekdaysOf = (days: number[]) => [...new Set(days)].sort();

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
          levelId: classes.levelId,
          levelName: levels.name,
          poolId: classes.poolId,
          poolName: pools.name,
          coachId: classes.coachId,
          coachName: members.fullName,
          weekdays: classes.weekdays,
          startTime: classes.startTime,
          durationMin: classes.durationMin,
          startsOn: classes.startsOn,
          endsOn: classes.endsOn,
          capacity: classes.capacity,
          enrolled: sql<number>`(select count(*)::int from enrollments e
            where e.class_id = ${classes.id} and e.ends_on is null)`,
          // Sin sesiones por delante: la clase ya terminó.
          finished: sql<boolean>`not exists (select 1 from class_sessions s
            where s.class_id = ${classes.id} and s.ends_at > now())`,
          hasHistory: sql<boolean>`exists (select 1 from attendance a join class_sessions s on s.id = a.session_id
            where s.class_id = ${classes.id})`,
        })
        .from(classes)
        .innerJoin(pools, eq(pools.id, classes.poolId))
        .innerJoin(members, eq(members.id, classes.coachId))
        .leftJoin(levels, eq(levels.id, classes.levelId))
        .where(eq(classes.clubId, clubId))
        .orderBy(asc(classes.startTime), asc(classes.name)),
      db
        .select({ classId: classLanes.classId, id: lanes.id, number: lanes.number })
        .from(classLanes)
        .innerJoin(lanes, eq(lanes.id, classLanes.laneId))
        .where(eq(classLanes.clubId, clubId))
        .orderBy(asc(lanes.number)),
    ]);
    return c.json(
      rows.map((r) => {
        const own = laneRows.filter((l) => l.classId === r.id);
        return {
          ...r,
          startTime: r.startTime.slice(0, 5),
          lanes: own.map((l) => l.number),
          laneIds: own.map((l) => l.id),
        };
      }),
    );
  })
  .post("/", allow("admin"), valid("json", classInput), async (c) => {
    const db = await getDb();
    const { laneIds: rawLaneIds, ...input } = c.req.valid("json");
    const laneIds = [...new Set(rawLaneIds)];
    const club = c.get("club");

    const result = await db.transaction(async (tx) => {
      await checkPoolAndCoach(tx, club.id, input);
      const [cls] = await tx
        .insert(classes)
        .values({ ...input, weekdays: weekdaysOf(input.weekdays), clubId: club.id })
        .returning({ id: classes.id });
      await tx
        .insert(classLanes)
        .values(laneIds.map((laneId) => ({ clubId: club.id, poolId: input.poolId, classId: cls.id, laneId })));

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
        throw conflict(await describeConflict(tx, cls.id, slotsOf(cls.id, club.timezone), club.timezone, pg.constraint));
      }
    });
    return c.json(result, 201);
  })
  /**
   * Cambia la clase de aquí en adelante. Lo ya ocurrido no se toca, y las sesiones
   * futuras se mueven en su sitio: una cancelada sigue cancelada.
   */
  .put("/:id", allow("admin"), valid("json", classInput), async (c) => {
    const db = await getDb();
    const { laneIds: rawLaneIds, ...input } = c.req.valid("json");
    const laneIds = [...new Set(rawLaneIds)];
    const club = c.get("club");
    const classId = c.req.param("id");

    const sessions = await db.transaction(async (tx) => {
      await lockClass(tx, club.id, classId);
      await checkPoolAndCoach(tx, club.id, input);
      const [{ enrolled }] = await tx
        .select({ enrolled: count() })
        .from(enrollments)
        .where(and(eq(enrollments.classId, classId), isNull(enrollments.endsOn)));
      if (enrolled > input.capacity) {
        throw conflict(`Hay ${enrolled} personas inscritas: las plazas no pueden ser menos`);
      }

      // Primero las pistas: una clase no puede cambiar de piscina con pistas de la anterior.
      await tx.delete(classLanes).where(eq(classLanes.classId, classId));
      await tx
        .update(classes)
        .set({ ...input, levelId: input.levelId ?? null, weekdays: weekdaysOf(input.weekdays) })
        .where(eq(classes.id, classId));
      await tx
        .insert(classLanes)
        .values(laneIds.map((laneId) => ({ clubId: club.id, poolId: input.poolId, classId, laneId })));

      const slots = futureSlotsOf(classId, club.timezone);
      const sameDay = sql`${localDay(sql`s.starts_at`, club.timezone)} = f.day`;
      try {
        return await tx.transaction(async (sp) => {
          await sp.execute(sql`
            delete from lane_bookings b using class_sessions s where b.session_id = s.id and ${movable(classId)}`);
          await sp.execute(sql`
            delete from class_sessions s
            where ${movable(classId)} and not exists (select 1 from (${slots}) f where ${sameDay})`);
          await sp.execute(sql`
            update class_sessions s set coach_id = f.coach_id, starts_at = f.starts_at, ends_at = f.ends_at
            from (${slots}) f where ${movable(classId)} and ${sameDay}`);
          await sp.execute(sql`
            insert into class_sessions (club_id, class_id, coach_id, starts_at, ends_at)
            select f.club_id, f.class_id, f.coach_id, f.starts_at, f.ends_at
            from (${slots}) f
            where not exists (select 1 from class_sessions s where s.class_id = f.class_id and ${sameDay})`);
          const { rowCount } = await sp.execute(sql`
            insert into lane_bookings (club_id, session_id, pool_id, lane_id, starts_at, ends_at)
            select s.club_id, s.id, l.pool_id, l.lane_id, s.starts_at, s.ends_at
            from class_sessions s join class_lanes l on l.class_id = s.class_id
            where ${movable(classId)} and s.status = 'scheduled'`);
          return (rowCount ?? 0) / laneIds.length;
        });
      } catch (err) {
        const pg = pgError(err);
        if (pg?.code !== "23P01") throw err;
        throw conflict(await describeConflict(tx, classId, slots, club.timezone, pg.constraint));
      }
    });
    return c.json({ id: classId, sessions });
  })
  // Termina la clase hoy: libera las pistas reservadas y conserva el historial.
  .post("/:id/end", allow("admin"), async (c) => {
    const db = await getDb();
    const club = c.get("club");
    const classId = c.req.param("id");
    await db.transaction(async (tx) => {
      const cls = await lockClass(tx, club.id, classId);
      const day = today(club.timezone);
      if (cls.startsOn > day) throw conflict("La clase todavía no ha empezado: puedes eliminarla");
      await tx.execute(sql`delete from class_sessions s where ${movable(classId)}`);
      if (cls.endsOn > day) await tx.update(classes).set({ endsOn: day }).where(eq(classes.id, classId));
    });
    return c.json({ id: classId });
  })
  .delete("/:id", allow("admin"), async (c) => {
    const db = await getDb();
    const classId = c.req.param("id");
    await db.transaction(async (tx) => {
      await lockClass(tx, c.get("club").id, classId);
      const [taken] = await tx
        .select({ id: attendance.sessionId })
        .from(attendance)
        .innerJoin(classSessions, eq(classSessions.id, attendance.sessionId))
        .where(eq(classSessions.classId, classId))
        .limit(1);
      if (taken) throw conflict("Esta clase tiene asistencias guardadas: termínala en vez de eliminarla");
      await tx.delete(classes).where(eq(classes.id, classId));
    });
    return c.json({ id: classId });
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
