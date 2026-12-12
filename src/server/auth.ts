import { createServerAdmin, createServerAuth, serializeCookie } from "@aws-amplifygen3/auth-js/server";
import { and, eq } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import type { Role } from "@/shared/schemas";
import { getDb } from "./db/client";
import { clubs, members } from "./db/schema";

export type UserEnv = { Variables: { user: { id: string; email: string; name: string } } };
export type ClubEnv = {
  Variables: UserEnv["Variables"] & {
    club: { id: string; name: string; timezone: string };
    /** La ficha de quien hace la petición dentro de este club. */
    me: { id: string; role: Role };
  };
};

const authUrl = () => `${process.env.AMPLIFY_BACKEND_URL}/auth`;

export const authAdmin = () => createServerAdmin({ baseUrl: authUrl() });

/** Exige sesión. Pregunta al servidor de login, así que revocarla surte efecto al momento. */
export const requireUser = createMiddleware<UserEnv>(async (c, next) => {
  const { data, error } = await createServerAuth({
    baseUrl: authUrl(),
    publishableKey: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY!,
    cookies: c.req.raw,
    setCookies: (cookies) => {
      for (const cookie of cookies) c.header("Set-Cookie", serializeCookie(cookie), { append: true });
    },
  }).getUser();

  if (!data.user) {
    // Distingue "no has entrado" de "el servicio de login no responde".
    if (error && (!error.status || error.status >= 500)) {
      console.error("Servicio de login no disponible:", error.message);
      throw new HTTPException(503, { message: "El servicio de acceso no responde. Inténtalo de nuevo." });
    }
    throw new HTTPException(401, { message: "Inicia sesión para continuar" });
  }
  c.set("user", { id: data.user.id, email: data.user.email ?? "", name: data.user.name ?? "" });
  await next();
});

/**
 * Carga el club de la ruta y la ficha de quien pregunta. Responde 404 tanto si el
 * club no existe como si no pertenece a él, para no revelar qué clubs hay.
 */
export const requireClub = createMiddleware<ClubEnv>(async (c, next) => {
  const db = await getDb();
  const [row] = await db
    .select({
      club: { id: clubs.id, name: clubs.name, timezone: clubs.timezone },
      me: { id: members.id, role: members.role },
    })
    .from(members)
    .innerJoin(clubs, eq(clubs.id, members.clubId))
    .where(
      and(
        eq(members.clubId, c.req.param("clubId") ?? ""),
        eq(members.userId, c.get("user").id),
        eq(members.active, true),
      ),
    );
  if (!row) throw new HTTPException(404, { message: "Club no encontrado" });
  c.set("club", row.club);
  c.set("me", row.me);
  await next();
});

export const allow = (...roles: Role[]) =>
  createMiddleware<ClubEnv>(async (c, next) => {
    if (!roles.includes(c.get("me").role)) {
      throw new HTTPException(403, { message: "No tienes permiso para esta acción" });
    }
    await next();
  });

/** Un nadador solo ve lo suyo; entrenadores y administradores, a todo el club. */
export function assertCanView(me: ClubEnv["Variables"]["me"], memberId: string) {
  if (me.role === "swimmer" && me.id !== memberId) {
    throw new HTTPException(404, { message: "Nadador no encontrado" });
  }
}
