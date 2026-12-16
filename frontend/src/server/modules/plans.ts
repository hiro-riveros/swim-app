import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { planAssignInput, planInput, planPatch } from "@/shared/schemas";
import { allow, type ClubEnv } from "../auth";
import { type Db, getDb } from "../db/client";
import { members, planAssignments, planWorkouts, trainingPlans } from "../db/schema";
import { badRequest, conflict, notFound, pgError, valid } from "../http";
import { today } from "../time";

/** Bloquea el plan: las ediciones, los archivados y las asignaciones van de una en una. */
async function lockPlan(tx: Db, clubId: string, planId: string) {
  const [plan] = await tx
    .select()
    .from(trainingPlans)
    .where(and(eq(trainingPlans.clubId, clubId), eq(trainingPlans.id, planId)))
    .for("update");
  if (!plan) throw notFound("Plan");
  return plan;
}

export const plansRoutes = new Hono<ClubEnv>()
  .use(allow("admin", "coach"))
  .get("/", async (c) => {
    const db = await getDb();
    const { rows } = await db.execute<{
      id: string;
      name: string;
      goal: string | null;
      levelId: string | null;
      levelName: string | null;
      archived: boolean;
      weeks: number;
      workouts: {
        id: string;
        week: number;
        day: number;
        title: string;
        description: string | null;
        distanceM: number;
        /** Cuántos nadadores lo han hecho ya. */
        doneBy: number;
      }[];
      assigned: { memberId: string; fullName: string }[];
    }>(sql`
      select p.id, p.name, p.goal, p.level_id as "levelId", l.name as "levelName", p.archived,
        (select coalesce(max(week), 0) from plan_workouts w where w.plan_id = p.id) as weeks,
        (select coalesce(json_agg(json_build_object('id', w.id, 'week', w.week, 'day', w.day, 'title', w.title,
            'description', w.description, 'distanceM', w.distance_m,
            'doneBy', (select count(distinct t.member_id) from attendance t where t.plan_workout_id = w.id)) order by w.week, w.day), '[]'::json)
         from plan_workouts w where w.plan_id = p.id) as workouts,
        (select coalesce(json_agg(json_build_object('memberId', m.id, 'fullName', m.full_name)
            order by m.full_name), '[]'::json)
         from plan_assignments a join members m on m.id = a.member_id
         where a.plan_id = p.id and a.ended_on is null) as assigned
      from training_plans p left join levels l on l.id = p.level_id
      where p.club_id = ${c.get("club").id}
      order by l.position nulls last, p.name`);
    return c.json(rows);
  })
  .post("/", valid("json", planInput), async (c) => {
    const db = await getDb();
    const { workouts, ...input } = c.req.valid("json");
    const clubId = c.get("club").id;
    const plan = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(trainingPlans)
        .values({ ...input, clubId })
        .returning({ id: trainingPlans.id });
      await tx.insert(planWorkouts).values(workouts.map((w) => ({ ...w, id: undefined, clubId, planId: row.id })));
      return row;
    });
    return c.json(plan, 201);
  })
  // Cambia el plan sin perder lo hecho: cada entrenamiento se actualiza en su sitio.
  .put("/:id", valid("json", planInput), async (c) => {
    const db = await getDb();
    const clubId = c.get("club").id;
    const planId = c.req.param("id");
    const { workouts, ...input } = c.req.valid("json");
    await db.transaction(async (tx) => {
      await lockPlan(tx, clubId, planId);
      await tx
        .update(trainingPlans)
        .set({ name: input.name, goal: input.goal ?? null, levelId: input.levelId ?? null })
        .where(eq(trainingPlans.id, planId));

      const current = await tx.select().from(planWorkouts).where(eq(planWorkouts.planId, planId));
      const kept = workouts.filter((w) => w.id);
      const keptIds = new Set(kept.map((w) => w.id));
      if (kept.some((w) => !current.some((old) => old.id === w.id))) {
        throw conflict("Otra persona cambió este plan. Ciérralo y vuelve a abrirlo.");
      }
      for (const old of current.filter((w) => !keptIds.has(w.id))) {
        try {
          await tx.delete(planWorkouts).where(eq(planWorkouts.id, old.id));
        } catch (err) {
          if (pgError(err)?.code !== "23503") throw err;
          throw conflict(`«${old.title}» (semana ${old.week}, día ${old.day}) ya lo hizo alguien y no se puede quitar`);
        }
      }
      // En una sola orden, para que dos entrenamientos puedan intercambiar su día.
      await tx.execute(sql`
        update plan_workouts w
        set week = v.week, day = v.day, title = v.title, description = v.description, distance_m = v."distanceM"
        from jsonb_to_recordset(${JSON.stringify(kept)}::jsonb)
          as v (id uuid, week smallint, day smallint, title text, description text, "distanceM" integer)
        where w.id = v.id and w.plan_id = ${planId}`);
      const added = workouts.filter((w) => !w.id);
      if (added.length) await tx.insert(planWorkouts).values(added.map((w) => ({ ...w, clubId, planId })));
    });
    return c.json({ id: planId });
  })
  // Archivar deja el plan sin seguidores y conserva lo que cada uno hizo.
  .patch("/:id", valid("json", planPatch), async (c) => {
    const db = await getDb();
    const club = c.get("club");
    const planId = c.req.param("id");
    const { archived } = c.req.valid("json");
    await db.transaction(async (tx) => {
      await lockPlan(tx, club.id, planId);
      await tx.update(trainingPlans).set({ archived }).where(eq(trainingPlans.id, planId));
      if (archived) {
        await tx
          .update(planAssignments)
          .set({ endedOn: today(club.timezone) })
          .where(and(eq(planAssignments.planId, planId), isNull(planAssignments.endedOn)));
      }
    });
    return c.json({ id: planId });
  })
  .delete("/:id", async (c) => {
    const db = await getDb();
    const where = and(eq(trainingPlans.clubId, c.get("club").id), eq(trainingPlans.id, c.req.param("id")));
    try {
      const [row] = await db.delete(trainingPlans).where(where).returning({ id: trainingPlans.id });
      if (!row) throw notFound("Plan");
      return c.json(row);
    } catch (err) {
      if (pgError(err)?.code !== "23503") throw err;
      throw conflict("Ya hay entrenamientos hechos con este plan: archívalo en vez de eliminarlo");
    }
  })
  // Cada nadador sigue un plan a la vez: asignar uno nuevo cierra el anterior.
  .post("/:id/assignments", valid("json", planAssignInput), async (c) => {
    const db = await getDb();
    const clubId = c.get("club").id;
    const planId = c.req.param("id");
    const { startsOn, ...input } = c.req.valid("json");
    const memberIds = [...new Set(input.memberIds)];
    await db.transaction(async (tx) => {
      const plan = await lockPlan(tx, clubId, planId);
      if (plan.archived) throw conflict("Este plan está archivado: recupéralo antes de asignarlo");
      const swimmers = await tx
        .select({ id: members.id })
        .from(members)
        .where(and(eq(members.clubId, clubId), eq(members.role, "swimmer"), inArray(members.id, memberIds)))
        .for("update");
      if (swimmers.length !== memberIds.length) throw badRequest("Solo se pueden asignar planes a nadadores del club");
      await tx
        .update(planAssignments)
        .set({ endedOn: startsOn })
        .where(
          and(
            eq(planAssignments.clubId, clubId),
            inArray(planAssignments.memberId, memberIds),
            isNull(planAssignments.endedOn),
          ),
        );
      await tx
        .insert(planAssignments)
        .values(memberIds.map((memberId) => ({ clubId, planId, memberId, startsOn, assignedBy: c.get("me").id })));
    });
    return c.json({ assigned: memberIds.length }, 201);
  })
  .delete("/:id/assignments/:memberId", async (c) => {
    const db = await getDb();
    const club = c.get("club");
    const [row] = await db
      .update(planAssignments)
      .set({ endedOn: today(club.timezone) })
      .where(
        and(
          eq(planAssignments.clubId, club.id),
          eq(planAssignments.planId, c.req.param("id")),
          eq(planAssignments.memberId, c.req.param("memberId")),
          isNull(planAssignments.endedOn),
        ),
      )
      .returning({ id: planAssignments.id });
    if (!row) throw notFound("Nadador");
    return c.json(row);
  });
