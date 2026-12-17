import createClient from "openapi-fetch";
import type { paths } from "./api-types";

/** Cliente de la API, con los tipos de su especificación (`npm run api:types`). */
export const api = createClient<paths>();

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Devuelve el cuerpo o lanza un ApiError con el mensaje de la API. */
export async function ask<T>(request: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  const { data, error, response } = await request.catch(() => {
    throw new ApiError("Sin conexión. Revisa tu red e inténtalo de nuevo.", 0);
  });
  if (response.ok) return data as T;
  const message = (error as { error?: string } | undefined)?.error;
  throw new ApiError(message ?? "Algo ha fallado. Inténtalo de nuevo.", response.status);
}
