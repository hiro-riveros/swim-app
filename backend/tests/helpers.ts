import { caller, createAccount, db, onCleanup, signIn } from "./api";

export { caller, cleanup, db } from "./api";

export type Role = "admin" | "coach" | "swimmer";

/** Fecha de hoy (AAAA-MM-DD) en esa zona horaria. */
export const today = (timezone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: timezone, dateStyle: "short" }).format(new Date());

/** Inserta una fila, con los nombres de columna de la base, y la devuelve. */
export async function insert<T extends object = { id: string }>(table: string, values: Record<string, unknown>) {
  const columns = Object.keys(values);
  const { rows } = await db.query<T>(
    `insert into ${table} (${columns.join(", ")}) values (${columns.map((_, i) => `$${i + 1}`).join(", ")}) returning *`,
    Object.values(values),
  );
  return rows[0];
}

async function deleteClub(id: string) {
  const client = await db.connect();
  try {
    await client.query("begin");
    await client.query("set constraints all deferred");
    await client.query("delete from clubs where id = $1", [id]);
    await client.query("commit");
  } finally {
    client.release();
  }
}

/** Un club con una persona por rol, un nivel y una piscina de 4 pistas (07:00-22:00). */
export async function makeClub(name: string) {
  const club = await insert("clubs", { name });
  onCleanup(() => deleteClub(club.id));
  const level = await insert<{ id: string; name: string }>("levels", { club_id: club.id, name: "Inicial", position: 1 });

  const person = async (role: Role) => {
    const { userId, email } = await createAccount(role);
    const cookie = await signIn(email);
    const member = await insert("members", {
      club_id: club.id,
      user_id: userId,
      role,
      full_name: `${role} de ${name}`,
      level_id: role === "swimmer" ? level.id : null,
    });
    const call = caller(cookie);
    return {
      id: member.id,
      userId,
      cookie,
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
