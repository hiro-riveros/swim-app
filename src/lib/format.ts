import type { AttendanceStatus, Role, Stroke, Timezone } from "@/shared/schemas";

export const ROLE_LABEL: Record<Role, string> = { admin: "Administración", coach: "Entrenador/a", swimmer: "Nadador/a" };
export const STROKE_LABEL: Record<Stroke, string> = {
  freestyle: "Crol",
  backstroke: "Espalda",
  breaststroke: "Pecho",
  butterfly: "Mariposa",
  medley: "Combinado",
};
export const ATTENDANCE_LABEL: Record<AttendanceStatus, string> = {
  present: "Vino",
  absent: "Faltó",
  excused: "Avisó",
};
export const TIMEZONE_LABEL: Record<Timezone, string> = {
  "America/Santiago": "Chile continental",
  "America/Punta_Arenas": "Aysén y Magallanes",
  "Pacific/Easter": "Isla de Pascua",
};
export const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

const number = new Intl.NumberFormat("es-CL");
export const meters = (m: number) => `${number.format(m)} m`;
export const kilometers = (m: number) => `${number.format(Math.round(m / 100) / 10)} km`;

/** 65320 -> "1:05,32" */
export function swimTime(ms: number) {
  const cents = Math.round(ms / 10);
  const minutes = Math.floor(cents / 6000);
  const seconds = Math.floor((cents % 6000) / 100);
  const rest = String(cents % 100).padStart(2, "0");
  return minutes ? `${minutes}:${String(seconds).padStart(2, "0")},${rest}` : `${seconds},${rest}`;
}

/** Acepta "1:05,32", "1:05.3" o "58,4". Devuelve milisegundos o null. */
export function parseSwimTime(text: string): number | null {
  const match = /^(?:(\d{1,3}):)?(\d{1,2})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const [, min = "0", sec, frac = ""] = match;
  if (match[1] && Number(sec) > 59) return null;
  return (Number(min) * 60 + Number(sec)) * 1000 + Number(frac.padEnd(2, "0")) * 10;
}

// Fechas sin hora (AAAA-MM-DD) --------------------------------------------

const utc = (day: string) => new Date(`${day}T00:00:00Z`);
export const addDays = (day: string, n: number) =>
  new Date(utc(day).getTime() + n * 86_400_000).toISOString().slice(0, 10);
/** 1 = lunes ... 7 = domingo */
export const isoWeekday = (day: string) => utc(day).getUTCDay() || 7;
export const mondayOf = (day: string) => addDays(day, 1 - isoWeekday(day));
export const longDay = (day: string) =>
  new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(utc(day));
export const shortDay = (day: string) =>
  new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", day: "numeric", month: "short" }).format(utc(day)).replace(".", "");
export const monthDay = (day: string) => Number(day.slice(8));

// Instantes en la hora del club -------------------------------------------

export const dayIn = (instant: string | Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(instant),
  );
export const hourIn = (instant: string | Date, timeZone: string) =>
  new Intl.DateTimeFormat("es-CL", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
    new Date(instant),
  );
export const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** "1, 2, 3 y 6" */
export const list = (items: (string | number)[]) =>
  new Intl.ListFormat("es", { type: "conjunction" }).format(items.map(String));
