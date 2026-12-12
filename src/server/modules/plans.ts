import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { planAssignInput, planInput } from "@/shared/schemas";
import { allow, type ClubEnv } from "../auth";
import { getDb } from "../db/client";
import { members, planAssignments, planWorkouts, trainingPlans } from "../db/schema";
import { badRequest, notFound, valid } from "../http";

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
      weeks: number;
      workouts: {
        id: string;
        week: number;
        day: number;
        title: string;
        description: string | null;
        distanceM: number;
      }[];
      assigned: { memberId: string; fullName: string }[];
    }>(sql`
      select p.id, p.name, p.goal, p.level_id as "levelId", l.name as "levelName",
        (select coalesce(max(week), 0) from plan_workouts w where w.plan_id = p.id) as weeks,
        (select coalesce(json_agg(json_build_object('id', w.id, 'week', w.week, 'day', w.day, 'title', w.title,
            'description', w.description, 'distanceM', w.distance_m) order by w.week, w.day), '[]'::json)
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
      await tx.insert(planWorkouts).values(workouts.map((w) => ({ ...w, clubId, planId: row.id })));
      return row;
    });
    return c.json(plan, 201);
  })
  // Cada nadador sigue un plan a la vez: asignar uno nuevo cierra el anterior.
  .post("/:id/assignments", valid("json", planAssignInput), async (c) => {
    const db = await getDb();
    const clubId = c.get("club").id;
    const planId = c.req.param("id");
    const { startsOn, ...input } = c.req.valid("json");
    const memberIds = [...new Set(input.memberIds)];
    await db.transaction(async (tx) => {
      const [plan] = await tx
        .select({ id: trainingPlans.id })
        .from(trainingPlans)
        .where(and(eq(trainingPlans.clubId, clubId), eq(trainingPlans.id, planId)));
      if (!plan) throw notFound("Plan");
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
  });
