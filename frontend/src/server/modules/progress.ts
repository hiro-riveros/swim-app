import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { skillCheckInput, type Stroke, timeTrialInput } from "@/shared/schemas";
import { allow, assertCanView, type ClubEnv } from "../auth";
import { type Db, getDb } from "../db/client";
import { levels, members, memberSkills, skills, timeTrials } from "../db/schema";
import { notFound, valid } from "../http";
import { today } from "../time";

async function findSwimmer(db: Db, clubId: string, memberId: string) {
  const [row] = await db
    .select({ id: members.id, fullName: members.fullName, levelId: members.levelId, levelName: levels.name })
    .from(members)
    .leftJoin(levels, eq(levels.id, members.levelId))
    .where(and(eq(members.clubId, clubId), eq(members.id, memberId), eq(members.role, "swimmer")));
  if (!row) throw notFound("Nadador");
  return row;
}

// Se monta en /members/:memberId
export const progressRoutes = new Hono<ClubEnv>()
  .get("/:memberId/progress", async (c) => {
    const db = await getDb();
    const club = c.get("club");
    const me = c.get("me");
    const memberId = c.req.param("memberId");
    assertCanView(me, memberId);
    const member = await findSwimmer(db, club.id, memberId);
    const localDate = sql`(s.starts_at at time zone ${club.timezone})::date`;

    const [summary, weekly, trials, skillRows, history, plan, notes] = await Promise.all([
      db.execute<{ attended: number; total: number; distanceM: number }>(sql`
        select count(*) filter (where a.status = 'present')::int as attended, count(*)::int as total,
               coalesce(sum(a.distance_m), 0)::int as "distanceM"
        from attendance a where a.club_id = ${club.id} and a.member_id = ${memberId}`),
      // Últimas 12 semanas, con ceros en las semanas sin entrenar.
      db.execute<{ week: string; distanceM: number }>(sql`
        select to_char(w, 'YYYY-MM-DD') as week, coalesce(sum(a.distance_m), 0)::int as "distanceM"
        from generate_series(
          date_trunc('week', ${today(club.timezone)}::timestamp) - interval '11 weeks',
          date_trunc('week', ${today(club.timezone)}::timestamp), interval '1 week') w
        left join (attendance a join class_sessions s on s.id = a.session_id)
          on a.member_id = ${memberId} and a.club_id = ${club.id}
          and date_trunc('week', ${localDate}::timestamp) = w
        group by w order by w`),
      db.execute<{
        id: string;
        stroke: Stroke;
        distanceM: number;
        poolLengthM: number;
        timeMs: number;
        swumOn: string;
      }>(sql`
        select id, stroke, distance_m as "distanceM", pool_length_m as "poolLengthM", time_ms as "timeMs",
               to_char(swum_on, 'YYYY-MM-DD') as "swumOn"
        from time_trials where club_id = ${club.id} and member_id = ${memberId}
        order by swum_on, id`),
      db.execute<{ id: string; name: string; levelId: string; levelName: string; achievedOn: string | null }>(sql`
        select k.id, k.name, l.id as "levelId", l.name as "levelName",
               to_char(ms.achieved_on, 'YYYY-MM-DD') as "achievedOn"
        from skills k join levels l on l.id = k.level_id
        left join member_skills ms on ms.skill_id = k.id and ms.member_id = ${memberId}
        where k.club_id = ${club.id}
        order by l.position, k.position`),
      db.execute<{ levelName: string; changedOn: string }>(sql`
        select l.name as "levelName", to_char(h.changed_on, 'YYYY-MM-DD') as "changedOn"
        from level_changes h join levels l on l.id = h.level_id
        where h.club_id = ${club.id} and h.member_id = ${memberId}
        order by h.changed_on, h.id`),
      db.execute<{
        name: string;
        goal: string | null;
        startsOn: string;
        workouts: {
          id: string;
          week: number;
          day: number;
          title: string;
          description: string | null;
          distanceM: number;
          doneOn: string | null;
        }[];
      }>(sql`
        select p.name, p.goal, to_char(pa.starts_on, 'YYYY-MM-DD') as "startsOn", (
          select coalesce(json_agg(json_build_object(
            'id', w.id, 'week', w.week, 'day', w.day, 'title', w.title, 'description', w.description,
            'distanceM', w.distance_m,
            'doneOn', (select to_char(min(${localDate}), 'YYYY-MM-DD')
                       from attendance a join class_sessions s on s.id = a.session_id
                       where a.member_id = pa.member_id and a.plan_workout_id = w.id
                         and ${localDate} >= pa.starts_on)
          ) order by w.week, w.day), '[]'::json)
          from plan_workouts w where w.plan_id = p.id) as workouts
        from plan_assignments pa join training_plans p on p.id = pa.plan_id
        where pa.club_id = ${club.id} and pa.member_id = ${memberId} and pa.ended_on is null`),
      // Las notas son del equipo técnico: un nadador nunca las recibe.
      me.role === "swimmer"
        ? null
        : db.execute<{ date: string; notes: string; author: string | null }>(sql`
            select to_char(${localDate}, 'YYYY-MM-DD') as date, a.notes, r.full_name as author
            from attendance a join class_sessions s on s.id = a.session_id
            left join members r on r.id = a.recorded_by
            where a.club_id = ${club.id} and a.member_id = ${memberId} and a.notes <> ''
            order by s.starts_at desc limit 10`),
    ]);

    return c.json({
      member,
      summary: summary.rows[0],
      weekly: weekly.rows,
      trials: trials.rows,
      skills: skillRows.rows,
      levelHistory: history.rows,
      plan: plan.rows[0] ?? null,
      notes: notes?.rows ?? [],
    });
  })
  .post("/:memberId/time-trials", allow("admin", "coach"), valid("json", timeTrialInput), async (c) => {
    const db = await getDb();
    const clubId = c.get("club").id;
    const memberId = c.req.param("memberId");
    await findSwimmer(db, clubId, memberId);
    const [row] = await db
      .insert(timeTrials)
      .values({ ...c.req.valid("json"), clubId, memberId, recordedBy: c.get("me").id })
      .returning({ id: timeTrials.id });
    return c.json(row, 201);
  })
  .delete("/:memberId/time-trials/:id", allow("admin", "coach"), async (c) => {
    const db = await getDb();
    const [row] = await db
      .delete(timeTrials)
      .where(
        and(
          eq(timeTrials.clubId, c.get("club").id),
          eq(timeTrials.memberId, c.req.param("memberId")),
          eq(timeTrials.id, c.req.param("id")),
        ),
      )
      .returning({ id: timeTrials.id });
    if (!row) throw notFound("Tiempo");
    return c.json(row);
  })
  .put("/:memberId/skills/:skillId", allow("admin", "coach"), valid("json", skillCheckInput), async (c) => {
    const db = await getDb();
    const club = c.get("club");
    const { memberId, skillId } = c.req.param();
    await findSwimmer(db, club.id, memberId);
    const [skill] = await db
      .select({ id: skills.id })
      .from(skills)
      .where(and(eq(skills.clubId, club.id), eq(skills.id, skillId)));
    if (!skill) throw notFound("Objetivo");

    if (c.req.valid("json").achieved) {
      await db
        .insert(memberSkills)
        .values({
          clubId: club.id,
          memberId,
          skillId,
          achievedOn: today(club.timezone),
          assessedBy: c.get("me").id,
        })
        .onConflictDoNothing();
    } else {
      await db
        .delete(memberSkills)
        .where(
          and(
            eq(memberSkills.clubId, club.id),
            eq(memberSkills.memberId, memberId),
            eq(memberSkills.skillId, skillId),
          ),
        );
    }
    return c.json({ skillId });
  });
