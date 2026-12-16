import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { clubInput } from "@/shared/schemas";
import { requireUser, type UserEnv } from "../auth";
import { getDb } from "../db/client";
import { clubs, members } from "../db/schema";
import { valid } from "../http";

/**
 * Alta de clubs. Puede hacerla quien ya administra alguno, y queda como
 * administrador del nuevo. El primero de todos se crea desde la terminal (README).
 */
export const clubsRoutes = new Hono<UserEnv>()
  // requireUser va en la ruta y no en .use(): así no se repite en /clubs/:clubId.
  .post("/", requireUser, valid("json", clubInput), async (c) => {
    const db = await getDb();
    const userId = c.get("user").id;
    const [self] = await db
      .select({ fullName: members.fullName })
      .from(members)
      .where(and(eq(members.userId, userId), eq(members.role, "admin"), eq(members.active, true)))
      .limit(1);
    if (!self) throw new HTTPException(403, { message: "Solo quien administra un club puede crear otro" });
    const club = await db.transaction(async (tx) => {
      const [row] = await tx.insert(clubs).values(c.req.valid("json")).returning({ id: clubs.id });
      await tx.insert(members).values({ clubId: row.id, userId, role: "admin", fullName: self.fullName });
      return row;
    });
    return c.json(club, 201);
  });
