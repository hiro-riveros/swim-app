import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { app } from "@/server/app";
import { authAdmin } from "@/server/auth";
import { getDb } from "@/server/db/client";
import { clubs, levels, members } from "@/server/db/schema";
import type { Role } from "@/shared/schemas";

const PASSWORD = "clave-de-prueba-123";
const cleanups: (() => Promise<unknown>)[] = [];

export async function cleanup() {
  for (const fn of cleanups.splice(0).reverse()) await fn();
}

/** Crea una cuenta real, entra y devuelve su cookie de sesión. */
async function signIn(label: string) {
  const email = `${label}-${randomUUID()}@test.example`;
  const admin = authAdmin();
  const { data, error } = await admin.createUser({ email, password: PASSWORD, name: label });
  if (!data.user) throw new Error(`No se pudo crear el usuario: ${error?.message}`);
  const userId = data.user.id;
  cleanups.push(() => admin.deleteUser({ userId }));
  const res = await fetch(`${process.env.AMPLIFY_BACKEND_URL}/auth/sign-in/email`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      apikey: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY!,
      origin: "http://localhost:3000",
    },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (!res.ok) throw new Error(`No se pudo entrar: ${res.status} ${await res.text()}`);
  const cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  return { userId, cookie };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Reply = { status: number; body: any };

export function caller(cookie: string | null) {
  return async (method: string, path: string, body?: unknown): Promise<Reply> => {
    const res = await app.request(`http://localhost:3000/api${path}`, {
      method,
      headers: { "content-type": "application/json", ...(cookie && { cookie }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
}

/** Un club con una persona por rol, un nivel y una piscina de 4 pistas (07:00-22:00). */
export async function makeClub(name: string) {
  const db = await getDb();
  const [club] = await db.insert(clubs).values({ name }).returning();
  cleanups.push(() =>
    db.transaction(async (tx) => {
      await tx.execute(sql`set constraints all deferred`);
      await tx.delete(clubs).where(eq(clubs.id, club.id));
    }),
  );
  const [level] = await db.insert(levels).values({ clubId: club.id, name: "Inicial", position: 1 }).returning();

  const person = async (role: Role) => {
    const session = await signIn(role);
    const [member] = await db
      .insert(members)
      .values({
        clubId: club.id,
        userId: session.userId,
        role,
        fullName: `${role} de ${name}`,
        levelId: role === "swimmer" ? level.id : null,
      })
      .returning();
    const call = caller(session.cookie);
    return {
      id: member.id,
      ...session,
      raw: call,
      call: (method: string, path: string, body?: unknown) => call(method, `/clubs/${club.id}${path}`, body),
    };
  };
  const admin = await person("admin");
  const coach = await person("coach");
  const swimmer = await person("swimmer");

  const created = await admin.call("POST", "/pools", {
    name: "Olímpica",
    lengthM: 50,
    opensAt: "07:00",
    closesAt: "22:00",
    laneCount: 4,
  });
  if (created.status !== 201) throw new Error(JSON.stringify(created));
  const pool = (await admin.call("GET", "/pools")).body[0] as { id: string; lanes: { id: string; number: number }[] };

  const addMember = async (role: Role, fullName: string) =>
    (await admin.call("POST", "/members", { role, fullName })).body.id as string;

  const classBody = (over: Record<string, unknown> = {}) => ({
    name: "Infantil A",
    poolId: pool.id,
    coachId: coach.id,
    laneIds: [pool.lanes[0].id],
    weekdays: [1],
    startTime: "19:00",
    durationMin: 60,
    startsOn: "2027-01-04",
    endsOn: "2027-01-31",
    capacity: 10,
    ...over,
  });
  return { id: club.id, level, admin, coach, swimmer, pool, addMember, classBody };
}

export type TestClub = Awaited<ReturnType<typeof makeClub>>;
