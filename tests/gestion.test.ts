import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/server/db/client";
import { attendance, classSessions, clubs, members } from "@/server/db/schema";
import { user } from "@/server/db/auth-schema";
import { today } from "@/server/time";
import { cleanup, makeClub, type TestClub } from "./helpers";

const ZONE = "America/Santiago";
const day = (offset: number) => {
  const d = new Date(`${today(ZONE)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const local = (iso: string) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: ZONE, dateStyle: "short", timeStyle: "short" }).format(new Date(iso));

type Session = { id: string; startsAt: string; status: string; lanes: number[]; poolName: string; coachId: string };
let club: TestClub;
const agenda = async (classId: string, from = day(-10), to = day(20)) =>
  ((await club.admin.call("GET", `/sessions?from=${from}&to=${to}`)).body as (Session & { classId: string })[]).filter(
    (s) => s.classId === classId,
  );

describe("editar y terminar clases", () => {
  // Clase diaria que empezó hace una semana y acaba dentro de otra.
  const everyDay = { weekdays: [1, 2, 3, 4, 5, 6, 7], startsOn: day(-7), endsOn: day(7) };
  let classId: string;

  beforeEach(async () => {
    club = await makeClub("Gestión");
    const res = await club.admin.call("POST", "/classes", club.classBody(everyDay));
    expect(res.status).toBe(201);
    classId = res.body.id;
  });
  afterAll(cleanup);

  it("cambia lo futuro y deja intacto lo pasado", async () => {
    const before = await agenda(classId);
    const coachId = await club.addMember("coach", "Nueva entrenadora");
    const res = await club.admin.call(
      "PUT",
      `/classes/${classId}`,
      club.classBody({ ...everyDay, name: "Juvenil", coachId, startTime: "08:00", laneIds: [club.pool.lanes[2].id, club.pool.lanes[3].id] }),
    );
    expect(res.status).toBe(200);

    const after = await agenda(classId);
    const past = (s: Session) => local(s.startsAt).slice(0, 10) < day(0);
    expect(after.filter(past)).toEqual(before.filter(past).map((s) => ({ ...s, className: "Juvenil" })));
    expect(after.filter(past)).toHaveLength(7);
    const future = after.filter((s) => local(s.startsAt).slice(0, 10) > day(0));
    expect(future).toHaveLength(7);
    for (const s of future) {
      expect(local(s.startsAt).slice(11)).toBe("08:00");
      expect(s).toMatchObject({ lanes: [3, 4], coachId });
    }
  });

  it("una sesión cancelada sigue cancelada, y no hay dos el mismo día", async () => {
    const target = (await agenda(classId)).find((s) => local(s.startsAt).startsWith(day(3)))!;
    await club.admin.call("POST", `/sessions/${target.id}/cancel`);
    await club.admin.call("PUT", `/classes/${classId}`, club.classBody({ ...everyDay, startTime: "09:30" }));
    const after = await agenda(classId);
    expect(after.find((s) => s.id === target.id)).toMatchObject({ status: "cancelled" });
    const days = after.map((s) => local(s.startsAt).slice(0, 10));
    expect(new Set(days).size).toBe(days.length);
  });

  it("una sesión con lista ya pasada no se mueve ni se duplica", async () => {
    // Se puede pasar lista desde una hora antes de empezar.
    const target = (await agenda(classId)).find((s) => local(s.startsAt).startsWith(day(1)))!;
    const entry = { clubId: club.id, sessionId: target.id, memberId: club.swimmer.id, status: "present" as const };
    await (await getDb()).insert(attendance).values(entry);
    await club.admin.call("PUT", `/classes/${classId}`, club.classBody({ ...everyDay, startTime: "09:30" }));
    const thatDay = await agenda(classId, day(1), day(1));
    expect(thatDay).toEqual([expect.objectContaining({ id: target.id, startsAt: target.startsAt, recorded: 1 })]);
  });

  it("quita los días que ya no tocan y añade los nuevos", async () => {
    const weekday = new Date(`${day(2)}T12:00:00Z`).getUTCDay() || 7;
    const res = await club.admin.call(
      "PUT",
      `/classes/${classId}`,
      club.classBody({ ...everyDay, weekdays: [weekday], endsOn: day(16) }),
    );
    expect(res).toMatchObject({ status: 200, body: { sessions: 3 } });
    const future = (await agenda(classId)).filter((s) => Date.parse(s.startsAt) > Date.now());
    expect(future.map((s) => local(s.startsAt).slice(0, 10))).toEqual([day(2), day(9), day(16)]);
  });

  it("si el cambio choca con otra clase, lo explica y no guarda nada", async () => {
    const coachId = await club.addMember("coach", "Otra entrenadora");
    const future = { weekdays: everyDay.weekdays, startsOn: day(1), endsOn: day(5) };
    await club.admin.call(
      "POST",
      "/classes",
      club.classBody({ ...future, name: "Máster", coachId, startTime: "10:00", laneIds: [club.pool.lanes[1].id] }),
    );
    const before = await agenda(classId);
    const clash = await club.admin.call(
      "PUT",
      `/classes/${classId}`,
      club.classBody({ ...everyDay, name: "No", startTime: "10:30", laneIds: [club.pool.lanes[1].id] }),
    );
    const [y, m, d] = day(1).split("-");
    expect(clash).toMatchObject({
      status: 409,
      body: { error: `La pista 2 ya está ocupada por «Máster» el ${d}-${m}-${y} a las 10:00` },
    });
    expect(await agenda(classId)).toEqual(before);

    // Con el mismo entrenador también choca, aunque sea en otra pista.
    const busy = await club.admin.call("PUT", `/classes/${classId}`, club.classBody({ ...everyDay, coachId, startTime: "10:30" }));
    expect(busy.status).toBe(409);
    expect(busy.body.error).toContain("El entrenador ya tiene «Máster»");
  });

  it("mueve la clase a otra piscina y la agenda pasada conserva la suya", async () => {
    await club.admin.call("POST", "/pools", { name: "Chica", lengthM: 25, opensAt: "07:00", closesAt: "22:00", laneCount: 2 });
    const pools = (await club.admin.call("GET", "/pools")).body as { id: string; name: string; lanes: { id: string }[] }[];
    const small = pools.find((p) => p.name === "Chica")!;
    const body = club.classBody({ ...everyDay, poolId: small.id, laneIds: [small.lanes[0].id] });
    expect((await club.admin.call("PUT", `/classes/${classId}`, body)).status).toBe(200);
    const sessions = await agenda(classId);
    expect(sessions.at(0)!.poolName).toBe("Olímpica");
    expect(sessions.at(-1)!.poolName).toBe("Chica");
  });

  it("no baja el cupo por debajo de los inscritos", async () => {
    for (const name of ["Ana", "Beto"]) {
      const memberId = await club.addMember("swimmer", name);
      await club.admin.call("POST", `/classes/${classId}/enrollments`, { memberId });
    }
    const res = await club.admin.call("PUT", `/classes/${classId}`, club.classBody({ ...everyDay, capacity: 1 }));
    expect(res).toMatchObject({ status: 409, body: { error: "Hay 2 personas inscritas: las plazas no pueden ser menos" } });
  });

  it("sin historial se elimina; con historial solo se termina", async () => {
    const db = await getDb();
    const past = (await agenda(classId))[0];
    await db.insert(attendance).values({
      clubId: club.id,
      sessionId: past.id,
      memberId: club.swimmer.id,
      status: "present",
      distanceM: 1500,
    });
    expect((await club.admin.call("DELETE", `/classes/${classId}`)).status).toBe(409);
    expect((await club.admin.call("POST", `/classes/${classId}/end`)).status).toBe(200);

    expect((await agenda(classId)).every((s) => Date.parse(s.startsAt) <= Date.now())).toBe(true);
    const progress = await club.swimmer.call("GET", `/members/${club.swimmer.id}/progress`);
    expect(JSON.stringify(progress.body)).toContain("1500");

    // Las pistas quedan libres para otra clase a la misma hora.
    const other = await club.admin.call("POST", "/classes", club.classBody({ name: "Otra", ...everyDay, startsOn: day(1) }));
    expect(other.status).toBe(201);
    expect((await club.admin.call("DELETE", `/classes/${other.body.id}`)).status).toBe(200);
    expect(await db.select().from(classSessions).where(eq(classSessions.classId, other.body.id))).toEqual([]);
  });
});

describe("piscinas, personas y clubs", () => {
  beforeAll(async () => {
    club = await makeClub("Gestión 2");
    await club.admin.call("POST", "/classes", club.classBody({ startsOn: day(1), endsOn: day(20), laneIds: [club.pool.lanes[2].id] }));
  });
  afterAll(cleanup);
  const pool = (over = {}) => ({ name: "Grande", lengthM: 50, opensAt: "07:00", closesAt: "22:00", laneCount: 4, ...over });

  it("edita la piscina sin dejar clases fuera", async () => {
    const put = (over = {}) => club.admin.call("PUT", `/pools/${club.pool.id}`, pool(over));
    expect((await put({ laneCount: 6 })).status).toBe(200);
    expect((await club.admin.call("GET", "/pools")).body[0]).toMatchObject({ name: "Grande", lanes: { length: 6 } });
    expect((await put({ laneCount: 3 })).status).toBe(200);
    expect((await club.admin.call("GET", "/pools")).body[0].lanes[0].id).toBe(club.pool.lanes[0].id);

    expect(await put({ laneCount: 2 })).toMatchObject({
      status: 409,
      body: { error: "«Infantil A» usa la pista 3: cámbiala de pista primero" },
    });
    expect(await put({ closesAt: "19:30" })).toMatchObject({
      status: 409,
      body: { error: "«Infantil A» empieza a las 19:00 y quedaría fuera del horario" },
    });
  });

  it("solo elimina una piscina sin clases", async () => {
    expect((await club.admin.call("DELETE", `/pools/${club.pool.id}`)).status).toBe(409);
    const { body } = await club.admin.call("POST", "/pools", pool({ name: "De paso" }));
    expect((await club.admin.call("DELETE", `/pools/${body.id}`)).status).toBe(200);
  });

  it("elimina a una persona con su historial y su cuenta", async () => {
    const db = await getDb();
    const { swimmer } = club;
    expect(await club.admin.call("DELETE", `/members/${swimmer.id}`)).toMatchObject({ status: 200, body: { accountLeft: false } });
    expect(await db.select().from(members).where(eq(members.id, swimmer.id))).toEqual([]);
    expect(await db.select().from(user).where(eq(user.id, swimmer.userId))).toEqual([]);
    expect((await swimmer.raw("GET", "/me")).status).toBe(401);
  });

  it("no elimina a quien tiene clases a su cargo ni a uno mismo", async () => {
    expect((await club.admin.call("DELETE", `/members/${club.coach.id}`)).status).toBe(409);
    expect((await club.admin.call("DELETE", `/members/${club.admin.id}`)).status).toBe(409);
  });

  it("quien administra un club puede crear otro, y nadie más", async () => {
    const input = { name: "Club Nuevo", timezone: "America/Punta_Arenas" };
    expect((await club.coach.raw("POST", "/clubs", input)).status).toBe(403);
    const { status, body } = await club.admin.raw("POST", "/clubs", input);
    expect(status).toBe(201);
    try {
      const me = (await club.admin.raw("GET", "/me")).body.memberships;
      expect(me).toContainEqual(expect.objectContaining({ clubId: body.id, clubName: "Club Nuevo", role: "admin" }));
      expect((await club.admin.raw("PATCH", `/clubs/${body.id}`, { name: "Club Austral" })).status).toBe(200);
    } finally {
      await (await getDb()).delete(clubs).where(eq(clubs.id, body.id));
    }
  });

  it("conserva la cuenta de quien también está en otro club", async () => {
    const db = await getDb();
    const other = await makeClub("Vecino");
    const guest = await club.admin.call("POST", "/members", { role: "swimmer", fullName: "En dos clubs" });
    await db.update(members).set({ userId: other.swimmer.userId }).where(eq(members.id, guest.body.id));
    expect((await club.admin.call("DELETE", `/members/${guest.body.id}`)).status).toBe(200);
    expect((await other.swimmer.call("GET", "/pools")).status).toBe(200);
  });
});
