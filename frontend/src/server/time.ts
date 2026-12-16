/** Fecha de hoy (AAAA-MM-DD) en la zona horaria del club. */
export const today = (timezone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: timezone, dateStyle: "short" }).format(new Date());
