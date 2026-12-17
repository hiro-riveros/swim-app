import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api, caller, cleanup, createAccount, db, PASSWORD, signIn } from "./api";

let account: { userId: string; email: string };
const mail = process.env.MAIL_URL ?? "http://localhost:8035";
const anonymous = caller(null);

beforeAll(async () => {
  account = await createAccount("acceso");
});
afterAll(cleanup);

const post = (path: string, headers: Record<string, string>, body?: string) =>
  fetch(`${api}${path}`, { method: "POST", headers, body });

/** Espera el correo de clave y saca el token de su enlace. */
async function resetToken(email: string) {
  for (let i = 0; i < 50; i++) {
    const { messages } = await (await fetch(`${mail}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json();
    if (messages[0]) {
      const { Text } = await (await fetch(`${mail}/api/v1/message/${messages[0].ID}`)).json();
      return /\/clave\?token=([\w-]+)/.exec(Text)![1];
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("No llegó el correo de clave");
}

describe("entrar y salir", () => {
  it("sin sesión, /me responde 401", async () => {
    expect(await anonymous("GET", "/me")).toEqual({ status: 401, body: { error: "Inicia sesión para continuar" } });
    expect((await caller("swim_session=inventada")("GET", "/me")).status).toBe(401);
  });

  it("entra, reconoce a la persona y al salir la sesión deja de valer", async () => {
    const cookie = await signIn(account.email);
    const me = await caller(cookie)("GET", "/me");
    expect(me).toEqual({
      status: 200,
      body: { user: { id: account.userId, email: account.email, name: "acceso" }, memberships: [] },
    });
    expect((await caller(cookie)("POST", "/auth/sign-out")).status).toBe(200);
    expect((await caller(cookie)("GET", "/me")).status).toBe(401);
  });

  it("la cookie no la lee el navegador ni viaja desde otros sitios", async () => {
    const res = await post("/auth/sign-in", { "content-type": "application/json" }, JSON.stringify({ email: account.email, password: PASSWORD }));
    const cookie = res.headers.getSetCookie()[0];
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
  });

  it("responde lo mismo si falla la clave o si el correo no tiene cuenta", async () => {
    const wrong = await anonymous("POST", "/auth/sign-in", { email: account.email, password: "clave-equivocada" });
    const nobody = await anonymous("POST", "/auth/sign-in", { email: `x${account.email}`, password: "clave-equivocada" });
    expect(wrong).toEqual({ status: 401, body: { error: "El correo o la clave no coinciden" } });
    expect(nobody).toEqual(wrong);
  });

  it("frena a quien prueba muchas claves", async () => {
    const { email } = await createAccount("bloqueo");
    for (let i = 0; i < 5; i++) await anonymous("POST", "/auth/sign-in", { email, password: "clave-equivocada" });
    expect((await anonymous("POST", "/auth/sign-in", { email, password: PASSWORD })).status).toBe(429);
  });
});

describe("clave por correo", () => {
  it("el enlace del correo fija la clave una sola vez", async () => {
    const { email } = await createAccount("clave");
    const before = await signIn(email);
    expect(await anonymous("POST", "/auth/request-password-reset", { email: ` ${email.toUpperCase()} ` })).toEqual({
      status: 200,
      body: { ok: true },
    });
    const token = await resetToken(email);

    const reset = (newPassword: string) => anonymous("POST", "/auth/reset-password", { token, newPassword });
    expect((await reset("corta")).status).toBe(400);
    expect((await reset("mi-clave-nueva")).status).toBe(200);
    expect((await reset("otra-clave-nueva")).status).toBe(400);
    expect((await caller(before)("GET", "/me")).status).toBe(401);
    await expect(signIn(email)).rejects.toThrow("401");
    expect(await signIn(email, "mi-clave-nueva")).toContain("swim_session=");
  });

  it("no revela qué correos tienen cuenta", async () => {
    const body = { email: `nadie-${account.email}` };
    expect(await anonymous("POST", "/auth/request-password-reset", body)).toEqual({ status: 200, body: { ok: true } });
    expect((await anonymous("POST", "/auth/request-password-reset", { email: "no-es-correo" })).status).toBe(400);
  });
});

describe("peticiones de otros sitios", () => {
  it("rechaza lo que no venga de esta web o no sea JSON", async () => {
    const cookie = await signIn(account.email);
    const form = "application/x-www-form-urlencoded";
    const other = { cookie, origin: "https://otro-sitio.example" };
    expect((await post("/auth/sign-out", { ...other, "content-type": form }, "a=1")).status).toBe(403);
    expect((await post("/auth/sign-out", { ...other, "content-type": "application/json" })).status).toBe(403);
    expect((await post("/auth/sign-out", { cookie, "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await post("/auth/sign-out", { cookie, "content-type": form }, "a=1")).status).toBe(415);
    expect((await caller(cookie)("GET", "/me")).status).toBe(200);
  });
});

it("una ruta que no existe responde 404 en JSON", async () => {
  expect(await anonymous("GET", "/no-existe")).toEqual({ status: 404, body: { error: "No encontrado" } });
});

it("la base no guarda tokens ni claves legibles", async () => {
  const cookie = await signIn(account.email);
  const token = cookie.split("=")[1];
  const { rows } = await db.query(
    "select encode(s.token_hash, 'escape') as hash, u.password_hash from auth.sessions s join auth.users u on u.id = s.user_id where u.id = $1",
    [account.userId],
  );
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) {
    expect(row.hash).not.toContain(token);
    expect(row.password_hash).toMatch(/^\$argon2id\$/);
  }
});
