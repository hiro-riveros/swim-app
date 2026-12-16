import { randomUUID } from "node:crypto";
import { Pool } from "pg";

// Las pruebas hablan con la API por HTTP, como el navegador. La base solo se usa
// para preparar y limpiar datos.
export const api = `${process.env.API_URL}/api`;
export const db = new Pool({
  connectionString: process.env.DATABASE_URL ?? "postgres://swim:swim@localhost:5435/swim",
  allowExitOnIdle: true,
});

export const PASSWORD = "clave-de-prueba-123";
// Esa clave con argon2id, hecha con `swim user create`.
const PASSWORD_HASH = "$argon2id$v=19$m=19456,t=2,p=1$9aVAdQFoc8hiMexvb9G5Ow$H6caNUyHvNmBnoDtZ+kmnh1cmecWroami2eI76kxzDU";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Reply = { status: number; body: any };

const cleanups: (() => Promise<unknown>)[] = [];
export const onCleanup = (fn: () => Promise<unknown>) => cleanups.push(fn);

export async function cleanup() {
  for (const fn of cleanups.splice(0).reverse()) await fn();
}

export function caller(cookie: string | null) {
  return async (method: string, path: string, body?: unknown): Promise<Reply> => {
    const res = await fetch(`${api}${path}`, {
      method,
      headers: { "content-type": "application/json", ...(cookie && { cookie }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
}

/** Crea una cuenta con la clave de prueba. */
export async function createAccount(label: string) {
  const email = `${label}-${randomUUID()}@test.example`;
  const { rows } = await db.query<{ id: string }>(
    "insert into auth.users (email, name, password_hash) values ($1, $2, $3) returning id",
    [email, label, PASSWORD_HASH],
  );
  onCleanup(() => db.query("delete from auth.users where id = $1", [rows[0].id]));
  return { userId: rows[0].id, email };
}

/** Entra y devuelve la cookie de sesión. */
export async function signIn(email: string, password = PASSWORD) {
  const res = await fetch(`${api}/auth/sign-in`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`No se pudo entrar: ${res.status} ${await res.text()}`);
  return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}
