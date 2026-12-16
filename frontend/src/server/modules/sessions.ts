import { and, eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { attendanceInput, type AttendanceStatus, rangeQuery } from "@/shared/schemas";
import { allow, type ClubEnv } from "../auth";
import { type Db, getDb } from "../db/client";
import { attendance, classSessions, laneBookings } from "../db/schema";
import { badRequest, conflict, notFound, valid } from "../http";

const iso = (column: ReturnType<typeof sql>) =>
  sql`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

type SessionRow = {
  id: string;
  classId: string;
  className: string;
  levelName: string | null;
  poolId: string;
  poolName: string;
  coachId: string;
  coachName: string;
  startsAt: string;
  endsAt: string;
  status: "scheduled" | "cancelled";
  laneIds: string[];
  lanes: number[];
  capacity: number;
  enrolled: number;
  recorded: number;
};

/** Inscripciones vigentes el día (local) de la sesión `s`. */
const enrolledThatDay = (timezone: string) => sql`
  e.class_id = s.class_id
  and (s.starts_at at time zone ${timezone})::date >= e.starts_on
  and (e.ends_on is null or (s.starts_at at time zone ${timezone})::date < e.ends_on)`;

async function listSessions(db: Db, club: ClubEnv["Variables"]["club"], filter: ReturnType<typeof sql>) {
  const { rows } = await db.execute<SessionRow>(sql`
    select s.id, s.class_id as "classId", k.name as "className", lv.name as "levelName",
           p.id as "poolId", p.name as "poolName", s.coach_id as "coachId", co.full_name as "coachName",
           ${iso(sql`s.starts_at`)} as "startsAt", ${iso(sql`s.ends_at`)} as "endsAt", s.status, k.capacity,
           l.ids as "laneIds", l.numbers as lanes,
           (select count(*)::int from enrollments e where ${enrolledThatDay(club.timezone)}) as enrolled,
           (select count(*)::int from attendance a where a.session_id = s.id) as recorded
    from class_sessions s
    join classes k on k.id = s.class_id
    join members co on co.id = s.coach_id
    left join levels lv on lv.id = k.level_id
    -- Las pistas que ocupó esa sesión, aunque la clase haya cambiado después. Una
    -- cancelada no ocupa ninguna: se muestran las de la clase.
    cross join lateral (
      select la.pool_id, json_agg(la.id order by la.number) as ids, json_agg(la.number order by la.number) as numbers
      from lanes la
      where la.id in (select b.lane_id from lane_bookings b where b.session_id = s.id)
         or (s.status = 'cancelled' and la.id in (select cl.lane_id from class_lanes cl where cl.class_id = k.id))
      group by la.pool_id
    ) l
    join pools p on p.id = l.pool_id
    where s.club_id = ${club.id} and ${filter}
    order by s.starts_at, p.name, k.name`);
  return rows;
}

export const sessionsRoutes = new Hono<ClubEnv>()
  // Agenda. Un nadador solo recibe las clases en las que está inscrito.
  .get("/", valid("query", rangeQuery.and(z.object({ mine: z.literal("1").optional() }))), async (c) => {
    const { from, to, mine } = c.req.valid("query");
    const club = c.get("club");
    const me = c.get("me");
    const own =
      me.role === "swimmer"
        ? sql`exists (select 1 from enrollments e where e.member_id = ${me.id} and ${enrolledThatDay(club.timezone)})`
        : mine
          ? sql`s.coach_id = ${me.id}`
          : sql`true`;
    const rows = await listSessions(
      await getDb(),
      club,
      sql`s.starts_at >= ${from}::date::timestamp at time zone ${club.timezone}
        and s.starts_at < (${to}::date + 1)::timestamp at time zone ${club.timezone}
        and ${own}`,
    );
    return c.json(rows);
  })
  .post("/:id/cancel", allow("admin"), async (c) => {
    const db = await getDb();
    const clubId = c.get("club").id;
    const id = c.req.param("id");
    await db.transaction(async (tx) => {
      const [row] = await tx
        .update(classSessions)
        .set({ status: "cancelled" })
        .where(and(eq(classSessions.clubId, clubId), eq(classSessions.id, id)))
        .returning({ id: classSessions.id });
      if (!row) throw notFound("Entrenamiento");
      const [taken] = await tx.select().from(attendance).where(eq(attendance.sessionId, id)).limit(1);
      if (taken) throw conflict("Ya se pasó lista en esta sesión, no se puede cancelar");
      // Libera las pistas.
      await tx.delete(laneBookings).where(eq(laneBookings.sessionId, id));
    });
    return c.json({ id });
  })
  .post("/:id/restore", allow("admin"), async (c) => {
    const db = await getDb();
    const id = c.req.param("id");
    await db.transaction(async (tx) => {
      const [row] = await tx
        .update(classSessions)
        .set({ status: "scheduled" })
        .where(
          and(
            eq(classSessions.clubId, c.get("club").id),
            eq(classSessions.id, id),
            eq(classSessions.status, "cancelled"),
          ),
        )
        .returning({ id: classSessions.id });
      if (!row) throw notFound("Entrenamiento cancelado");
      // Si otra clase tomó la pista mientras tanto, la base lo rechaza (409).
      await tx.execute(sql`
        insert into lane_bookings (club_id, session_id, pool_id, lane_id, starts_at, ends_at)
        select s.club_id, s.id, l.pool_id, l.lane_id, s.starts_at, s.ends_at
        from class_sessions s join class_lanes l on l.class_id = s.class_id where s.id = ${id}`);
    });
    return c.json({ id });
  })
  // Lista para pasar asistencia, con el siguiente entrenamiento del plan de cada uno.
  .get("/:id/attendance", allow("admin", "coach"), async (c) => {
    const db = await getDb();
    const club = c.get("club");
    const [session] = await listSessions(db, club, sql`s.id = ${c.req.param("id")}`);
    if (!session) throw notFound("Entrenamiento");
    const { rows: roster } = await db.execute<{
      memberId: string;
      fullName: string;
      levelName: string | null;
      status: AttendanceStatus | null;
      distanceM: number | null;
      effort: number | null;
      notes: string | null;
      planWorkoutId: string | null;
      workout: { id: string; week: number; day: number; title: string; distanceM: number } | null;
    }>(sql`
      select m.id as "memberId", m.full_name as "fullName", lv.name as "levelName",
             a.status, a.distance_m as "distanceM", a.effort, a.notes, a.plan_workout_id as "planWorkoutId",
             w.workout
      from class_sessions s
      join members m on m.club_id = s.club_id and (
        exists (select 1 from enrollments e where e.member_id = m.id and ${enrolledThatDay(club.timezone)})
        or exists (select 1 from attendance x where x.session_id = s.id and x.member_id = m.id))
      left join levels lv on lv.id = m.level_id
      left join attendance a on a.session_id = s.id and a.member_id = m.id
      left join lateral (
        select json_build_object('id', pw.id, 'week', pw.week, 'day', pw.day,
                                 'title', pw.title, 'distanceM', pw.distance_m) as workout
        from plan_workouts pw
        left join plan_assignments pa on pa.plan_id = pw.plan_id and pa.member_id = m.id and pa.ended_on is null
        where pw.id = a.plan_workout_id
           or (a.plan_workout_id is null and pa.id is not null and not exists (
                 select 1 from attendance d join class_sessions ds on ds.id = d.session_id
                 where d.member_id = m.id and d.plan_workout_id = pw.id
                   and (ds.starts_at at time zone ${club.timezone})::date >= pa.starts_on))
        order by pw.week, pw.day limit 1
      ) w on true
      where s.id = ${session.id} and s.club_id = ${club.id}
      order by m.full_name`);
    return c.json({ session, roster });
  })
  .put("/:id/attendance", allow("admin", "coach"), valid("json", attendanceInput), async (c) => {
    const db = await getDb();
    const club = c.get("club");
    const sessionId = c.req.param("id");
    const { entries } = c.req.valid("json");
    const memberIds = [...new Set(entries.map((e) => e.memberId))];
    if (memberIds.length !== entries.length) throw badRequest("Hay un nadador repetido en la lista");

    await db.transaction(async (tx) => {
      const [session] = await tx
        .select({ status: classSessions.status, startsAt: classSessions.startsAt })
        .from(classSessions)
        .where(and(eq(classSessions.clubId, club.id), eq(classSessions.id, sessionId)))
        .for("update");
      if (!session) throw notFound("Entrenamiento");
      if (session.status === "cancelled") throw conflict("Esta sesión está cancelada");
      // Margen de una hora para quien prepara la lista antes de empezar.
      if (session.startsAt.getTime() > Date.now() + 3_600_000) {
        throw conflict("Todavía no se puede pasar lista: la clase no ha empezado");
      }
      const { rows: allowed } = await tx.execute<{ id: string }>(sql`
        select distinct e.member_id as id from class_sessions s join enrollments e on ${enrolledThatDay(club.timezone)}
        where s.id = ${sessionId}`);
      const known = await tx
        .select({ id: attendance.memberId })
        .from(attendance)
        .where(and(eq(attendance.sessionId, sessionId), inArray(attendance.memberId, memberIds)));
      const ok = new Set([...allowed, ...known].map((r) => r.id));
      if (memberIds.some((id) => !ok.has(id))) throw badRequest("Hay un nadador que no está inscrito en esta clase");

      const workouts = entries.filter((e) => e.planWorkoutId);
      for (const e of workouts) {
        const { rows } = await tx.execute(sql`
          select 1 from plan_workouts w join plan_assignments a on a.plan_id = w.plan_id
          where w.id = ${e.planWorkoutId} and a.member_id = ${e.memberId} and a.club_id = ${club.id}`);
        if (rows.length === 0) throw badRequest("Ese entrenamiento no es del plan del nadador");
      }

      await tx
        .insert(attendance)
        .values(entries.map((e) => ({ ...e, clubId: club.id, sessionId, recordedBy: c.get("me").id })))
        .onConflictDoUpdate({
          target: [attendance.sessionId, attendance.memberId],
          set: {
            status: sql`excluded.status`,
            distanceM: sql`excluded.distance_m`,
            effort: sql`excluded.effort`,
            notes: sql`excluded.notes`,
            planWorkoutId: sql`excluded.plan_workout_id`,
            recordedBy: sql`excluded.recorded_by`,
            recordedAt: sql`now()`,
          },
        });
    });
    return c.json({ saved: entries.length });
  });
