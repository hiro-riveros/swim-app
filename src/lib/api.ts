import { type ClientResponse, hc } from "hono/client";
import type { AppType } from "@/server/app";

// `import type`: del servidor solo llegan los tipos, nada de su código.
export const client = hc<AppType>("/", {
  // Siempre JSON: la API rechaza formularios de otros sitios (CSRF).
  headers: { "content-type": "application/json" },
});

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Devuelve el cuerpo o lanza un ApiError con el mensaje de la API. */
export async function ask<T>(request: Promise<ClientResponse<T>>): Promise<T> {
  let res: ClientResponse<T>;
  try {
    res = await request;
  } catch {
    throw new ApiError("Sin conexión. Revisa tu red e inténtalo de nuevo.", 0);
  }
  if (res.ok) return (await res.json()) as T;
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  throw new ApiError(body?.error ?? "Algo ha fallado. Inténtalo de nuevo.", res.status);
}

export const clubApi = client.api.clubs[":clubId"];
