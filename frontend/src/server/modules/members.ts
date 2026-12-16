import { randomBytes } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { accountInput, levelChangeInput, memberInput, memberPatch, ROLES } from "@/shared/schemas";
import { allow, authAdmin, type ClubEnv } from "../auth";
import { user } from "../db/auth-schema";
import { getDb } from "../db/client";
import { levelChanges, levels, members } from "../db/schema";
import { badRequest, conflict, notFound, pgError, valid } from "../http";
import { today } from "../time";

export const membersRoutes = new Hono<ClubEnv>()
  .get("/", allow("admin", "coach"), valid("query", z.object({ role: z.enum(ROLES).optional() })), async (c) => {
    const db = await getDb();
    const { role } = c.req.valid("query");
    const rows = await db
      .select({
        id: members.id,
        fullName: members.fullName,
        role: members.role,
        active: members.active,
        levelId: members.levelId,
        levelName: levels.name,
        email: user.email,
      })
      .from(members)
      .leftJoin(levels, eq(levels.id, members.levelId))
      .leftJoin(user, eq(user.id, members.userId))
      .where(and(eq(members.clubId, c.get("club").id), role && eq(members.role, role)))
      .orderBy(asc(members.fullName));
    return c.json(rows);
  })
  .post("/", allow("admin"), valid("json", memberInput), async (c) => {
    const db = await getDb();
    const input = c.req.valid("json");
    const club = c.get("club");
    const member = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(members)
        .values({ ...input, levelId: input.role === "swimmer" ? input.levelId : null, clubId: club.id })
        .returning({ id: members.id, levelId: members.levelId });
      if (row.levelId) {
        await tx.insert(levelChanges).values({
          clubId: club.id,
          memberId: row.id,
          levelId: row.levelId,
          changedOn: today(club.timezone),
          changedBy: c.get("me").id,
        });
      }
      return row;
    });
    return c.json({ id: member.id }, 201);
  })
  .patch("/:id", allow("admin"), valid("json", memberPatch), async (c) => {
    const db = await getDb();
    const input = c.req.valid("json");
    if (Object.keys(input).length === 0) throw badRequest("No hay cambios que guardar");
    if (input.active === false && c.req.param("id") === c.get("me").id) {
      throw conflict("No puedes desactivar tu propia ficha");
    }
    const [row] = await db
      .update(members)
      .set(input)
      .where(and(eq(members.clubId, c.get("club").id), eq(members.id, c.req.param("id"))))
      .returning({ id: members.id });
    if (!row) throw notFound("Miembro");
    return c.json(row);
  })
  /**
   * Borra a una persona con todo su historial, y su cuenta de acceso si no la usa
   * en otro club. No se puede deshacer.
   */
  .delete("/:id", allow("admin"), async (c) => {
    const db = await getDb();
    const id = c.req.param("id");
    if (id === c.get("me").id) throw conflict("No puedes eliminar tu propia ficha");
    let userId: string | null;
    try {
      const [row] = await db
        .delete(members)
        .where(and(eq(members.clubId, c.get("club").id), eq(members.id, id)))
        .returning({ userId: members.userId });
      if (!row) throw notFound("Miembro");
      userId = row.userId;
    } catch (err) {
      if (pgError(err)?.code !== "23503") throw err;
      throw conflict("Tiene clases a su cargo, también las pasadas. Desactiva su ficha en vez de eliminarla.");
    }

    let accountLeft = false;
    if (userId) {
      const [other] = await db.select({ id: members.id }).from(members).where(eq(members.userId, userId)).limit(1);
      if (!other) {
        const { error } = await authAdmin().deleteUser({ userId });
        if (error) console.error("No se pudo borrar la cuenta:", error.message);
        accountLeft = Boolean(error);
      }
    }
    return c.json({ id, accountLeft });
  })
  // Crea la cuenta de acceso de una ficha. La persona fija su clave desde
  // «¿Olvidaste tu clave?», que le envía el enlace por correo.
  .post("/:id/account", allow("admin"), valid("json", accountInput), async (c) => {
    const db = await getDb();
    const { email } = c.req.valid("json");
    const where = and(eq(members.clubId, c.get("club").id), eq(members.id, c.req.param("id")));
    const [member] = await db.select().from(members).where(where);
    if (!member) throw notFound("Miembro");
    if (member.userId) throw conflict("Esta persona ya tiene cuenta");

    // Quien ya entra en otro club conserva su cuenta.
    const [existing] = await db.select({ id: user.id }).from(user).where(sql`lower(${user.email}) = ${email}`);
    let userId = existing?.id;
    if (!userId) {
      const { data, error } = await authAdmin().createUser({
        email,
        name: member.fullName,
        password: randomBytes(32).toString("base64url"),
        data: { emailVerified: true },
      });
      if (error || !data.user) {
        console.error("No se pudo crear la cuenta:", error?.message);
        throw conflict("No se pudo crear la cuenta con ese correo");
      }
      userId = data.user.id;
    }
    await db.update(members).set({ userId }).where(where);
    return c.json({ id: member.id, created: !existing }, 201);
  })
  .post("/:id/level", allow("admin", "coach"), valid("json", levelChangeInput), async (c) => {
    const db = await getDb();
    const { levelId } = c.req.valid("json");
    const club = c.get("club");
    const memberId = c.req.param("id");
    await db.transaction(async (tx) => {
      const [row] = await tx
        .update(members)
        .set({ levelId })
        .where(and(eq(members.clubId, club.id), eq(members.id, memberId), eq(members.role, "swimmer")))
        .returning({ id: members.id });
      if (!row) throw notFound("Nadador");
      await tx.insert(levelChanges).values({
        clubId: club.id,
        memberId,
        levelId,
        changedOn: today(club.timezone),
        changedBy: c.get("me").id,
      });
    });
    return c.json({ id: memberId });
  });
