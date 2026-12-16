import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = 8091;
const BACKEND = fileURLToPath(new URL("..", import.meta.url));

/**
 * Compila y arranca el servidor Go en un puerto propio, contra la base de
 * docker compose. Con API_URL se prueba otro ya en marcha, como el contenedor.
 */
export default async function setup() {
  if (process.env.API_URL) return;
  const dir = mkdtempSync(join(tmpdir(), "swim-"));
  const bin = join(dir, "swim");
  execFileSync("go", ["build", "-o", bin, "./cmd/swim"], { cwd: BACKEND, stdio: "inherit" });

  const url = `http://localhost:${PORT}`;
  let log = "";
  const server = spawn(bin, { env: { ...process.env, ADDR: `:${PORT}`, APP_URL: url } });
  server.stderr.on("data", (d) => (log += d));
  const stop = async () => {
    if (server.exitCode === null) {
      const closed = new Promise((resolve) => server.once("exit", resolve));
      server.kill();
      await closed;
    }
    rmSync(dir, { recursive: true, force: true });
  };

  for (let i = 0; ; i++) {
    const ok = await fetch(`${url}/api/health`).then((r) => r.ok).catch(() => false);
    if (ok && server.exitCode === null) break;
    if (i === 50 || server.exitCode !== null) {
      await stop();
      throw new Error(`El servidor no arranca. ¿Está la base en marcha? (docker compose up -d db mail)\n${log}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  process.env.API_URL = url;
  return stop;
}
