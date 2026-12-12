import { execFileSync } from "node:child_process";

// Los tests usan el backend local. Cada uno crea sus propios clubs y los borra.
export default function setup() {
  const url = execFileSync(
    "aws",
    ["amplifygen3", "local", "status", "--output", "text", "--query", "data.endpoint"],
    { encoding: "utf8" },
  ).trim();
  if (!/^http:\/\/localhost:\d+$/.test(url)) {
    throw new Error("El backend local no está en marcha. Ejecuta `npm run local` en otra terminal.");
  }
  process.env.AMPLIFY_BACKEND_URL = url;
  process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY = "hpk_v1.local";
}
