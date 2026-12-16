import { createClient } from "@aws-amplifygen3/backend-client-js";

let client: ReturnType<typeof createClient> | undefined;

/** Solo para entrar, salir y cambiar la clave. Los datos van siempre por /api. */
export function backend() {
  client ??= createClient(process.env.AMPLIFY_BACKEND_URL!, process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY!, {
    // Guarda la sesión en una cookie de la app para que /api pueda leerla.
    auth: { sessionStore: "cookie", locale: "es" },
  });
  return client;
}
