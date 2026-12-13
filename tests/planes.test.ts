import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/server/db/client";
import { attendance } from "@/server/db/schema";
import { cleanup, makeClub, type TestClub } from "./helpers";

let club: TestClub;
let sessionId: string;
beforeAll(async () => {
  club = await makeClub("Planes");
  await club.admin.call("POST", "/classes", club.classBody());
  sessionId = (await club.admin.call("GET", "/sessions?from=2027-01-04&to=2027-01-04")).body[0].id;
});
afterAll(cleanup);

type Workout = { id?: string; week: number; day: number; title: string; distanceM: number; doneBy?: number };
type Plan = { id: string; name: string; archived: boolean; workouts: Workout[]; assigned: { memberId: string }[] };
const workout = (week: number, day: number, title: string): Workout => ({ week, day, title, distanceM: 1000 });
const find = async (id: string) =>
  ((await club.coach.call("GET", "/plans")).body as Plan[]).find((p) => p.id === id)!;
const create = async (name: string, ...workouts: Workout[]) =>
  (await club.coach.call("POST", "/plans", { name, workouts })).body.id as string;
const follow = (id: string) =>
  club.coach.call("POST", `/plans/${id}/assignments`, { memberIds: [club.swimmer.id], startsOn: "2026-12-01" });
/** El nadador hace ese entrenamiento. Directo en la base: la clase de prueba es futura. */
const complete = async (planWorkoutId: string) => {
  const db = await getDb();
  await db.delete(attendance).where(eq(attendance.sessionId, sessionId));
  await db.insert(attendance).values({
    clubId: club.id,
    sessionId,
    memberId: club.swimmer.id,
    status: "present",
    planWorkoutId,
  });
};

describe("editar planes", () => {
  it("intercambia días, añade y quita sin perder lo hecho", async () => {
    const id = await create("Base", workout(1, 1, "A"), workout(1, 3, "B"), workout(2, 1, "C"));
    const [a, b] = (await find(id)).workouts;
    await complete(a.id!);

    const res = await club.coach.call("PUT", `/plans/${id}`, {
      name: "Base 2",
      goal: "Ritmo",
      workouts: [
        { id: a.id, ...workout(1, 3, "A") },
        { id: b.id, ...workout(1, 1, "B mejor") },
        workout(3, 2, "D"),
      ],
    });
    expect(res.status).toBe(200);
    const plan = await find(id);
    expect(plan).toMatchObject({ name: "Base 2", goal: "Ritmo" });
    expect(plan.workouts.map((w) => [w.week, w.day, w.title, w.doneBy])).toEqual([
      [1, 1, "B mejor", 0],
      [1, 3, "A", 1],
      [3, 2, "D", 0],
    ]);
    expect(plan.workouts[1].id).toBe(a.id);
  });

  it("no quita un entrenamiento que alguien hizo, y no guarda nada a medias", async () => {
    const id = await create("Con historial", workout(1, 1, "Hecho"), workout(1, 2, "Otro"));
    const before = await find(id);
    await complete(before.workouts[0].id!);
    const res = await club.coach.call("PUT", `/plans/${id}`, { name: "Cambiado", workouts: [workout(5, 5, "Nuevo")] });
    expect(res).toMatchObject({
      status: 409,
      body: { error: "«Hecho» (semana 1, día 1) ya lo hizo alguien y no se puede quitar" },
    });
    const after = await find(id);
    expect(after.name).toBe("Con historial");
    expect(after.workouts.map((w) => w.id)).toEqual(before.workouts.map((w) => w.id));
  });

  it("no acepta entrenamientos de otro plan ni días repetidos", async () => {
    const [one, two] = [await create("Uno", workout(1, 1, "X")), await create("Dos", workout(1, 1, "Y"))];
    const foreign = (await find(two)).workouts[0];
    const put = (workouts: Workout[]) => club.coach.call("PUT", `/plans/${one}`, { name: "Uno", workouts });
    expect((await put([{ id: foreign.id, ...workout(1, 1, "robado") }])).status).toBe(409);
    expect((await put([workout(1, 1, "a"), workout(1, 1, "b")])).status).toBe(400);
    expect((await find(two)).workouts[0].title).toBe("Y");
  });

  it("elimina un plan sin historial; con historial lo archiva", async () => {
    const unused = await create("Sin usar", workout(1, 1, "A"));
    await follow(unused);
    expect((await club.coach.call("DELETE", `/plans/${unused}`)).status).toBe(200);
    expect(await find(unused)).toBeUndefined();

    const used = await create("Usado", workout(1, 1, "A"));
    await follow(used);
    await complete((await find(used)).workouts[0].id!);
    expect((await club.coach.call("DELETE", `/plans/${used}`)).status).toBe(409);
    expect((await club.coach.call("PATCH", `/plans/${used}`, { archived: true })).status).toBe(200);
    expect(await find(used)).toMatchObject({ archived: true, assigned: [] });
    expect((await follow(used)).status).toBe(409);
    expect((await club.swimmer.call("GET", `/members/${club.swimmer.id}/progress`)).body.plan).toBeNull();

    await club.coach.call("PATCH", `/plans/${used}`, { archived: false });
    expect((await follow(used)).status).toBe(201);
  });

  it("un nadador puede dejar el plan", async () => {
    const id = await create("De paso", workout(1, 1, "A"));
    await follow(id);
    const path = `/plans/${id}/assignments/${club.swimmer.id}`;
    expect((await club.coach.call("DELETE", path)).status).toBe(200);
    expect((await find(id)).assigned).toEqual([]);
    expect((await club.coach.call("DELETE", path)).status).toBe(404);
  });
});

describe("niveles", () => {
  const levels = async () => (await club.admin.call("GET", "/levels")).body as { id: string; name: string }[];
  const add = async (name: string) => (await club.admin.call("POST", "/levels", { name })).body.id as string;

  it("se renombran y se reordenan", async () => {
    const [b, c] = [await add("Medio"), await add("Alto")];
    expect((await club.admin.call("PATCH", `/levels/${b}`, { name: "Intermedio" })).status).toBe(200);
    expect((await club.admin.call("PATCH", `/levels/${b}`, { name: "Alto" })).status).toBe(409);
    const order = [c, club.level.id, b];
    expect((await club.admin.call("PUT", "/levels/order", { ids: order })).status).toBe(200);
    expect((await levels()).map((l) => l.name)).toEqual(["Alto", "Inicial", "Intermedio"]);
    for (const ids of [[c, b], [c, b, b], [...order, club.swimmer.id]]) {
      expect((await club.admin.call("PUT", "/levels/order", { ids })).status).toBe(400);
    }
  });

  it("corregir un objetivo no borra a quienes lo lograron", async () => {
    const { body: skill } = await club.admin.call("POST", `/levels/${club.level.id}/skills`, { name: "Flotasión" });
    await club.coach.call("PUT", `/members/${club.swimmer.id}/skills/${skill.id}`, { achieved: true });
    await club.admin.call("PATCH", `/levels/skills/${skill.id}`, { name: "Flotación" });
    const { body } = await club.swimmer.call("GET", `/members/${club.swimmer.id}/progress`);
    expect(body.skills).toContainEqual(expect.objectContaining({ name: "Flotación", achievedOn: expect.any(String) }));
  });

  it("solo se elimina un nivel que nadie usa ni ha usado", async () => {
    const id = await add("Temporal");
    const remove = () => club.admin.call("DELETE", `/levels/${id}`);
    const classId = (await club.admin.call("POST", "/classes", club.classBody({ weekdays: [2], levelId: id }))).body.id;
    const memberId = (await club.admin.call("POST", "/members", { role: "swimmer", fullName: "Ana", levelId: id })).body.id;
    expect(await remove()).toMatchObject({ status: 409, body: { error: "«Temporal» está en uso: 1 nadador, 1 clase" } });

    await club.admin.call("DELETE", `/classes/${classId}`);
    await club.admin.call("POST", `/members/${memberId}/level`, { levelId: club.level.id });
    expect((await remove()).body.error).toContain("aparece en el historial");

    await club.admin.call("DELETE", `/members/${memberId}`);
    expect((await remove()).status).toBe(200);
    expect((await levels()).map((l) => l.id)).not.toContain(id);
  });
});
