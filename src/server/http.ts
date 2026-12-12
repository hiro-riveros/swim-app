import { zValidator } from "@hono/zod-validator";
import type { Context, ValidationTargets } from "hono";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";

/** Valida la entrada y responde 400 con el primer error en lenguaje claro. */
export const valid = <T extends z.ZodType, Target extends keyof ValidationTargets>(target: Target, schema: T) =>
  zValidator(target, schema, (result) => {
    if (!result.success) {
      throw new HTTPException(400, { message: result.error.issues[0]?.message ?? "Datos no válidos" });
    }
  });

export const notFound = (what: string) => new HTTPException(404, { message: `${what} no encontrado` });
export const conflict = (message: string) => new HTTPException(409, { message });
export const badRequest = (message: string) => new HTTPException(400, { message });

type PgError = { code: string; constraint?: string };

/** Drizzle envuelve el error de PostgreSQL en `cause`. */
export function pgError(err: unknown): PgError | null {
  for (let e = err; e instanceof Error; e = e.cause) {
    if ("code" in e && typeof e.code === "string" && /^[0-9A-Z]{5}$/.test(e.code)) return e as unknown as PgError;
  }
  return null;
}

export function onError(err: Error, c: Context) {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);

  switch (pgError(err)?.code) {
    case "23P01": // exclusión: pista o entrenador ocupados
      return c.json({ error: "Ese horario ya está ocupado" }, 409);
    case "23505": // único
      return c.json({ error: "Ya existe un registro con esos datos" }, 409);
    case "23503": // clave foránea: otro club, o registro en uso
      return c.json({ error: "El registro no existe en este club o está en uso" }, 409);
    case "22P02": // uuid mal formado en la ruta
      return c.json({ error: "No encontrado" }, 404);
  }
  console.error(err);
  return c.json({ error: "Algo ha fallado. Inténtalo de nuevo." }, 500);
}
