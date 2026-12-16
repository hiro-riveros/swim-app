import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { getDb } from "@/server/db/client";
import { enrollments } from "@/server/db/schema";
import { cleanup, makeClub, type TestClub } from "./helpers";

let club: TestClub;
let past: string[];
let future: string;

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const attendance = (id: string, entry: Record<string, unknown>) =>
  club.coach.call("PUT", `/sessions/${id}/attendance`, { entries: [{ memberId: club.swimmer.id, ...entry }] });

beforeAll(async () => {
  club = await makeClub("Evolución");
  const { body: cls } = await club.admin.call(
    "POST",
    "/classes",
    club.classBody({ weekdays: [1, 2, 3, 4, 5, 6, 7], startsOn: day(-5), endsOn: day(3) }),
  );
  await club.admin.call("POST", `/classes/${cls.id}/enrollments`, { memberId: club.swimmer.id });
  const db = await getDb();
  await db.update(enrollments).set({ startsOn: day(-10) }).where(eq(enrollments.classId, cls.id));
  const { body } = await club.admin.call("GET", `/sessions?from=${day(-5)}&to=${day(3)}`);
  past = body.slice(0, 3).map((s: { id: string }) => s.id);
  future = body.at(-1).id;
});
afterAll(cleanup);

it("el plan avanza al pasar lista y el nadador lo ve en su progreso", async () => {
  const { body: plan } = await club.coach.call("POST", "/plans", {
    name: "Base aeróbica",
    workouts: [
      { week: 1, day: 1, title: "Técnica", distanceM: 1200 },
      { week: 1, day: 3, title: "Ritmo", distanceM: 1500 },
    ],
  });
  await club.coach.call("POST", `/plans/${plan.id}/assignments`, { memberIds: [club.swimmer.id], startsOn: day(-6) });

  const first = (await club.coach.call("GET", `/sessions/${past[0]}/attendance`)).body.roster[0];
  expect(first.workout).toMatchObject({ title: "Técnica" });
  const saved = await attendance(past[0], {
    status: "present",
    distanceM: 1200,
    effort: 6,
    notes: "Cae la cadera",
    planWorkoutId: first.workout.id,
  });
  expect(saved.status).toBe(200);

  const second = (await club.coach.call("GET", `/sessions/${past[1]}/attendance`)).body.roster[0];
  expect(second.workout).toMatchObject({ title: "Ritmo" });

  const { body } = await club.swimmer.call("GET", `/members/${club.swimmer.id}/progress`);
  expect(body.summary).toEqual({ attended: 1, total: 1, distanceM: 1200 });
  expect(body.plan.workouts.map((w: { doneOn: string | null }) => Boolean(w.doneOn))).toEqual([true, false]);
  expect(body.weekly).toHaveLength(12);
  expect(body.weekly.reduce((sum: number, w: { distanceM: number }) => sum + w.distanceM, 0)).toBe(1200);
});

it("las notas del entrenador no llegan al nadador", async () => {
  const path = `/members/${club.swimmer.id}/progress`;
  expect((await club.coach.call("GET", path)).body.notes[0].notes).toBe("Cae la cadera");
  expect(JSON.stringify((await club.swimmer.call("GET", path)).body)).not.toContain("cadera");
});

it("corregir la lista sustituye el registro en vez de duplicarlo", async () => {
  await attendance(past[0], { status: "absent", distanceM: 900 });
  const { body } = await club.coach.call("GET", `/members/${club.swimmer.id}/progress`);
  expect(body.summary).toEqual({ attended: 0, total: 1, distanceM: 0 });
});

it("no se pasa lista de una clase que aún no empieza", async () => {
  expect((await attendance(future, { status: "present" })).status).toBe(409);
});

it("no se registra a quien no está inscrito", async () => {
  const memberId = await club.addMember("swimmer", "Sin inscripción");
  expect((await attendance(past[2], { memberId, status: "present" })).status).toBe(400);
});

it("guarda tiempos, objetivos y cambios de nivel", async () => {
  const base = `/members/${club.swimmer.id}`;
  const trial = { stroke: "freestyle", distanceM: 100, poolLengthM: 25, timeMs: 71_230, swumOn: day(-1) };
  expect((await club.coach.call("POST", `${base}/time-trials`, trial)).status).toBe(201);

  const { body: skill } = await club.admin.call("POST", `/levels/${club.level.id}/skills`, { name: "Viraje" });
  expect((await club.coach.call("PUT", `${base}/skills/${skill.id}`, { achieved: true })).status).toBe(200);

  const { body: next } = await club.admin.call("POST", "/levels", { name: "Intermedio" });
  expect((await club.coach.call("POST", `${base}/level`, { levelId: next.id })).status).toBe(200);

  const { body } = await club.swimmer.call("GET", `${base}/progress`);
  expect(body.trials[0]).toMatchObject(trial);
  expect(body.skills[0]).toMatchObject({ name: "Viraje", achievedOn: expect.any(String) });
  expect(body.member.levelName).toBe("Intermedio");
  expect(body.levelHistory.at(-1).levelName).toBe("Intermedio");
});

it("el equipo técnico elimina un tiempo mal anotado; quien nada, no", async () => {
  const base = `/members/${club.swimmer.id}`;
  const trial = { stroke: "backstroke", distanceM: 50, poolLengthM: 25, timeMs: 9_990, swumOn: day(-1) };
  const { body: wrong } = await club.coach.call("POST", `${base}/time-trials`, trial);
  const path = `${base}/time-trials/${wrong.id}`;
  const recorded = async () => (await club.coach.call("GET", `${base}/progress`)).body.trials.some((t: { id: string }) => t.id === wrong.id);

  expect((await club.swimmer.call("DELETE", path)).status).toBe(403);
  // Desde la ficha de otra persona tampoco.
  const other = await club.addMember("swimmer", "Otra ficha");
  expect((await club.coach.call("DELETE", `/members/${other}/time-trials/${wrong.id}`)).status).toBe(404);
  expect(await recorded()).toBe(true);

  expect((await club.coach.call("DELETE", path)).status).toBe(200);
  expect(await recorded()).toBe(false);
  expect((await club.coach.call("DELETE", path)).status).toBe(404);
});
