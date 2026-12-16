import { z } from "zod";

// Reglas de entrada compartidas por la API y los formularios.

export const ROLES = ["admin", "coach", "swimmer"] as const;
export const STROKES = ["freestyle", "backstroke", "breaststroke", "butterfly", "medley"] as const;
export const ATTENDANCE = ["present", "absent", "excused"] as const;

const name = z.string().trim().min(1, "Escribe un nombre").max(120);
// guid y no uuid: admite los mismos identificadores que PostgreSQL.
const id = z.guid("Identificador no válido");
const date = z.iso.date("Fecha no válida");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora no válida (HH:MM)");

export const TIMEZONES = ["America/Santiago", "America/Punta_Arenas", "Pacific/Easter"] as const;
export const clubInput = z.object({ name, timezone: z.enum(TIMEZONES) });
export const clubPatch = z.object({ name });

export const memberInput = z.object({
  fullName: name,
  role: z.enum(ROLES),
  levelId: id.nullish(),
});
export const memberPatch = z.object({ fullName: name, active: z.boolean() }).partial();
export const accountInput = z.object({ email: z.email("Correo no válido").toLowerCase() });
export const levelChangeInput = z.object({ levelId: id });

export const levelInput = z.object({ name });
export const levelOrderInput = z.object({ ids: z.array(id).min(1).max(100) });
export const skillInput = z.object({ name });

export const poolInput = z
  .object({
    name,
    lengthM: z.number().int().min(10).max(50),
    opensAt: time,
    closesAt: time,
    laneCount: z.number().int().min(1).max(12),
  })
  .refine((p) => p.closesAt > p.opensAt, {
    path: ["closesAt"],
    message: "La hora de cierre debe ser posterior a la de apertura",
  });

export const classInput = z
  .object({
    name,
    levelId: id.nullish(),
    poolId: id,
    coachId: id,
    laneIds: z.array(id).min(1, "Elige al menos una pista"),
    weekdays: z.array(z.number().int().min(1).max(7)).min(1, "Elige al menos un día"),
    startTime: time,
    durationMin: z.number().int().min(15).max(240),
    startsOn: date,
    endsOn: date,
    capacity: z.number().int().min(1).max(200),
  })
  .refine((c) => c.endsOn >= c.startsOn, {
    path: ["endsOn"],
    message: "La fecha de término debe ser posterior a la de inicio",
  })
  .refine((c) => Date.parse(c.endsOn) - Date.parse(c.startsOn) <= 366 * 86_400_000, {
    path: ["endsOn"],
    message: "Una clase puede programarse como máximo por un año",
  });

export const enrollmentInput = z.object({ memberId: id });

export const rangeQuery = z
  .object({ from: date, to: date })
  .refine((r) => r.to >= r.from, { path: ["to"], message: "Rango de fechas no válido" })
  .refine((r) => Date.parse(r.to) - Date.parse(r.from) <= 92 * 86_400_000, {
    path: ["to"],
    message: "El rango máximo es de tres meses",
  });

export const attendanceInput = z.object({
  entries: z
    .array(
      z
        .object({
          memberId: id,
          status: z.enum(ATTENDANCE),
          distanceM: z.number().int().min(0).max(20_000).nullish(),
          effort: z.number().int().min(1).max(10).nullish(),
          notes: z.string().trim().max(500).nullish(),
          planWorkoutId: id.nullish(),
        })
        // Quien no asistió no tiene metros, esfuerzo ni entrenamiento.
        .transform((e) =>
          e.status === "present"
            ? e
            : { ...e, distanceM: null, effort: null, planWorkoutId: null },
        ),
    )
    .min(1)
    .max(200),
});

export const timeTrialInput = z.object({
  stroke: z.enum(STROKES),
  distanceM: z.number().int().min(25).max(1500),
  poolLengthM: z.number().int().min(10).max(50),
  timeMs: z.number().int().min(5_000, "Tiempo no válido").max(7_200_000, "Tiempo no válido"),
  swumOn: date,
});

export const skillCheckInput = z.object({ achieved: z.boolean() });

export const planInput = z.object({
  name,
  levelId: id.nullish(),
  goal: z.string().trim().max(500).nullish(),
  workouts: z
    .array(
      z.object({
        // Solo al editar: los que ya existen conservan su identificador y su historial.
        id: id.optional(),
        week: z.number().int().min(1).max(52),
        day: z.number().int().min(1).max(7),
        title: name,
        description: z.string().trim().max(1000).nullish(),
        distanceM: z.number().int().min(0).max(20_000),
      }),
    )
    .min(1, "Añade al menos un entrenamiento")
    .max(364)
    .refine((ws) => new Set(ws.map((w) => `${w.week}-${w.day}`)).size === ws.length, {
      message: "Hay dos entrenamientos en la misma semana y día",
    })
    .refine((ws) => new Set(ws.flatMap((w) => w.id ?? [])).size === ws.filter((w) => w.id).length, {
      message: "Hay un entrenamiento repetido",
    }),
});
export const planPatch = z.object({ archived: z.boolean() });
export const planAssignInput = z.object({
  memberIds: z.array(id).min(1, "Elige al menos un nadador").max(200),
  startsOn: date,
});

export type Timezone = (typeof TIMEZONES)[number];
export type Role = (typeof ROLES)[number];
export type Stroke = (typeof STROKES)[number];
export type AttendanceStatus = (typeof ATTENDANCE)[number];
export type ClassInput = z.infer<typeof classInput>;
