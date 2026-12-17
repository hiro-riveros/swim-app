// Graba el recorrido de la app en capturas/video/, con un club inventado y lleno de clases,
// y saca de él el adelanto animado del README.
// Necesita la app de `docker compose up` y ffmpeg. Cambia el club de demostración
// mientras graba y al terminar lo deja como lo crea `npm run seed`.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, chromium, type FrameLocator, type Locator, type Page } from "@playwright/test";

const baseURL = "http://localhost:8090";
const OUT = "../capturas/video";
const FPS = 30;
/** Trozos del adelanto: escena, segundo en que empieza y cuánto dura. Si cambia el guion, hay que ajustarlos. */
const PREVIEW: [string, number, number][] = [
  ["administracion", 1.1, 5.2],
  ["administracion", 27.4, 5.1],
  ["administracion", 40.7, 3],
  ["entrenadora", 4.8, 5.7],
  ["nadador", 2, 3.6],
];
const password = readFileSync("../.secrets/demo_password", "utf8").trim();
const stageHtml = readFileSync(new URL("escenario.html", import.meta.url), "utf8");
/** `npm run video -- cierre portada` graba solo esas escenas, para probar. */
const only = process.argv.slice(2);

const work = join(tmpdir(), `swim-video-${process.pid}`);
mkdirSync(work, { recursive: true });
process.on("exit", () => rmSync(work, { recursive: true, force: true }));
const clips: string[] = [];

const seed = () => execFileSync("../backend/scripts/seed-demo.sh", { stdio: "inherit" });
const sql = (statement: string) =>
  execFileSync("docker", ["compose", "exec", "-T", "db", "psql", "-U", "swim", "-d", "swim", "-v", "ON_ERROR_STOP=1", "-qc", statement]);

type Look = { plano: "escritorio" | "movil" | "rotulo"; fondo: "sol" | "ciruela" | "granate"; rol?: string; email?: string; path?: string };

/** Tamaño de la app dentro del marco: en px de la app y cuánto se amplía. */
const SIZES = {
  escritorio: { width: 1344, height: 744, scale: 1.25 },
  movil: { width: 390, height: 686, scale: 548 / 390 },
  rotulo: { width: 0, height: 0, scale: 1 },
};

class Scene {
  page: Page;
  app: FrameLocator;
  size: { width: number; height: number; scale: number };
  constructor(page: Page, size: Scene["size"]) {
    this.page = page;
    this.app = page.frameLocator("iframe");
    this.size = size;
  }

  wait = (ms: number) => this.page.waitForTimeout(ms);

  async say(text: string) {
    await this.page.evaluate(async (t) => {
      const el = document.querySelector("#texto")!;
      if (el.textContent) {
        el.classList.add("fuera");
        await new Promise((done) => setTimeout(done, 200));
      }
      el.textContent = t;
      requestAnimationFrame(() => el.classList.remove("fuera"));
    }, text);
  }

  open = () => this.page.evaluate("stage.open()");
  close = async () => {
    await this.hideCursor();
    await this.page.evaluate("stage.close()");
  };

  /** Acerca la cámara a un elemento, sin enseñar nada fuera de la app. */
  async zoom(target: Locator | null, factor = 1, at = 0.5) {
    const { width, height, scale } = this.size;
    const box = target ? await target.evaluate((el) => el.getBoundingClientRect().toJSON()) : { x: 0, y: 0, width, height };
    const z = scale * factor;
    const place = (center: number, size: number, where: number) =>
      Math.min(0, Math.max(size * scale - size * z, size * scale * where - center * z));
    const x = place(box.x + box.width / 2, width, 0.5);
    const y = place(box.y + box.height / 2, height, at);
    await this.page.evaluate(
      (transform) => {
        document.querySelector("iframe")!.style.transform = transform;
      },
      `translate(${x}px, ${y}px) scale(${z})`,
    );
    await this.wait(1050);
  }

  async point(target: Locator) {
    const box = (await target.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await this.page.evaluate(
      ([left, top]) => {
        const cursor = document.querySelector<HTMLElement>("#cursor")!;
        cursor.style.transform = `translate(${left}px, ${top}px)`;
        cursor.classList.remove("oculto");
      },
      [x, y],
    );
    await this.wait(800);
  }

  async click(target: Locator) {
    await this.point(target);
    await this.page.evaluate(async () => {
      const cursor = document.querySelector("#cursor")!;
      cursor.classList.add("clic");
      if (document.body.dataset.plano === "escritorio") {
        cursor.querySelector("i")!.animate(
          [{ opacity: 0.9, scale: 0.3 }, { opacity: 0, scale: 1.25 }],
          { duration: 520, easing: "ease-out" },
        );
      }
      await new Promise((done) => setTimeout(done, 130));
      cursor.classList.remove("clic");
    });
    await target.click();
    await this.wait(250);
  }

  async type(target: Locator, text: string) {
    await this.click(target);
    await target.press("ControlOrMeta+a");
    await target.pressSequentially(text, { delay: 55 });
    await this.wait(200);
  }

  /** Las listas nativas no se despliegan en la grabación: se ve el clic y el valor nuevo. */
  async choose(target: Locator, label: string) {
    await this.click(target);
    await target.selectOption({ label });
    await this.wait(350);
  }

  /** Baja o sube la página con suavidad hasta dejar `target` a `margin` px del borde de arriba. */
  async scroll(target: Locator | null, margin = 90, ms = 1300) {
    const locator = target ?? this.app.locator("body");
    await locator.evaluate(
      (el, [top, duration]) =>
        new Promise<void>((done) => {
          const from = window.scrollY;
          const limit = document.documentElement.scrollHeight - window.innerHeight;
          const to = el === document.body ? 0 : Math.min(limit, Math.max(0, from + el.getBoundingClientRect().top - top));
          const start = performance.now();
          const step = (now: number) => {
            const t = Math.min(1, (now - start) / duration);
            window.scrollTo(0, from + (to - from) * (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2));
            if (t < 1) requestAnimationFrame(step);
            else done();
          };
          requestAnimationFrame(step);
        }),
      [margin, ms],
    );
  }

  async ready() {
    await this.page.waitForLoadState("networkidle");
    await this.app.locator("[aria-busy=true]").waitFor({ state: "detached" });
  }

  /** También aparta el ratón de verdad, para que nada quede resaltado. */
  async hideCursor() {
    await this.page.evaluate(() => document.querySelector("#cursor")!.classList.add("oculto"));
    await this.page.mouse.move(960, 4);
  }
}

/** Prepara el escenario, graba lo que haga `run` y lo guarda como un clip. */
async function scene(browser: Browser, name: string, look: Look, run: (s: Scene) => Promise<void>) {
  if (only.length && !only.includes(name)) return;
  const context = await browser.newContext({
    baseURL,
    locale: "es-CL",
    timezoneId: "America/Santiago",
    viewport: { width: 1920, height: 1080 },
  });
  const page = await context.newPage();
  if (look.email) await signIn(page, look.email);
  // La app entrega sus propias letras: el escenario las toma de su página de entrada.
  const login = await (await page.request.get("/login")).text();
  const html = stageHtml
    .replace("{{FUENTES}}", login.match(/<html[^>]*class="([^"]*)"/)![1])
    .replace("{{ESTILOS}}", login.match(/<link rel="stylesheet"[^>]*>/g)!.join(""))
    .replace("{{PLANO}}", look.plano)
    .replace("{{FONDO}}", look.fondo)
    .replace("{{ROL}}", look.rol ?? "");
  await page.route("**/escenario", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: html }));
  await page.goto("/escenario");
  const size = SIZES[look.plano];
  const s = new Scene(page, size);
  if (look.path) {
    await page.evaluate(
      ({ path, width, height, scale }) => {
        const frame = document.createElement("iframe");
        Object.assign(frame, { src: path, width, height });
        frame.style.transform = `translate(0px, 0px) scale(${scale})`;
        document.querySelector("#marco")!.append(frame);
      },
      { path: look.path, ...size },
    );
    await s.app.getByRole("navigation").first().waitFor({ state: "attached" });
    // Sin barra de desplazamiento, como en un Mac o un teléfono.
    await s.app.locator("head").evaluate((head) => {
      head.append(Object.assign(document.createElement("style"), { textContent: "html { scrollbar-width: none }" }));
    });
    await s.ready();
  }
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await s.wait(500);

  const frames: { file: string; at: number }[] = [];
  let last = 0;
  const dir = join(work, name);
  mkdirSync(dir);
  await page.screencast.start({
    size: { width: 1920, height: 1080 },
    quality: 95,
    fps: 60,
    onFrame: ({ data, timestamp }) => {
      const file = join(dir, `${String(frames.length).padStart(5, "0")}.jpg`);
      writeFileSync(file, data);
      frames.push({ file, at: timestamp });
      last = Date.now();
    },
  });
  await run(s);
  await s.wait(120);
  const still = Date.now() - last;
  await page.screencast.stop();
  await context.close();

  // Los fotogramas llegan cuando algo cambia: cada uno dura hasta el siguiente.
  const end = frames.at(-1)!.at + still;
  const list = frames.map((f, i) => `file '${f.file}'\nduration ${(((frames[i + 1]?.at ?? end) - f.at) / 1000).toFixed(4)}`);
  writeFileSync(join(dir, "lista.txt"), `${list.join("\n")}\nfile '${frames.at(-1)!.file}'\n`);
  const clip = join(work, `${name}.mkv`);
  const seconds = (end - frames[0].at) / 1000;
  ffmpeg(
    ...["-f", "concat", "-safe", "0", "-i", join(dir, "lista.txt"), "-t", seconds.toFixed(3)],
    // Los JPEG usan otra escala de color que el video: sin convertirla, los tonos cambian según el reproductor.
    ...["-vf", `fps=${FPS},scale=in_range=full:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709,format=yuv444p`],
    ...["-c:v", "libx264", "-preset", "veryfast", "-crf", "8", ...BT709, clip],
  );
  clips.push(clip);
  // Al escribir hay saltos y es normal; con muchos más, el equipo iba cargado y conviene grabar otra vez.
  const gaps = frames.slice(1).map((f, i) => f.at - frames[i].at);
  const jumps = gaps.filter((g) => g > 50 && g < 150).length;
  console.log(`${name}: ${seconds.toFixed(1)} s, ${frames.length} fotogramas, ${jumps} saltos`);
}

const BT709 = ["-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"];
const ffmpeg = (...args: string[]) => execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args], { stdio: "inherit" });

async function signIn(page: Page, email: string) {
  const response = await page.request.post("/api/auth/sign-in", { data: { email, password } });
  if (!response.ok()) throw new Error(`No se pudo entrar con ${email}: ${await response.text()}`);
}

async function title(s: Scene, html: string, hold: number) {
  await s.page.evaluate((content) => {
    document.querySelector("#portada")!.innerHTML = content;
  }, html);
  await s.wait(350);
  await Promise.all([
    s.page.evaluate("stage.toMark()"),
    s.wait(550).then(() => s.page.evaluate(() => document.querySelector("#portada")!.classList.add("dentro"))),
  ]);
  await s.wait(hold);
}

/** Un club con la semana llena. Se crea con la propia API, así que cumple sus reglas. */
async function fillClub(page: Page): Promise<string> {
  const { memberships } = await (await page.request.get("/api/me")).json();
  const club = `/api/clubs/${memberships[0].clubId}`;
  const get = async (path: string) => (await page.request.get(`${club}/${path}`)).json();
  const post = async (path: string, data: object) => {
    const response = await page.request.post(`${club}/${path}`, { data });
    if (!response.ok()) throw new Error(`${path}: ${await response.text()}`);
    return response.json();
  };
  for (const fullName of ["Paula Henríquez", "Ignacio Farías", "Nicolás Bustos", "Fernanda Olea"]) {
    await post("members", { fullName, role: "coach", levelId: null });
  }
  const [members, levels, pools] = [await get("members"), await get("levels"), await get("pools")];
  const idOf = (rows: { id: string; name?: string; fullName?: string }[], name: string) =>
    rows.find((r) => r.name === name || r.fullName === name)!.id;
  const day = (offset: number) => {
    const date = new Date();
    date.setDate(date.getDate() - ((date.getDay() + 6) % 7) + offset);
    return date.toLocaleDateString("sv-SE");
  };
  const O = "Piscina Olímpica";
  const T = "Piscina Temperada";
  const all = [1, 2, 3, 4, 5];
  const rows: [string, string | null, string, string, number, number, number[], string, number][] = [
    // nombre, nivel, entrenador, piscina, primera pista, última, días, hora, minutos
    ["Máster mañana", "Avanzado", "Paula Henríquez", O, 5, 7, all, "07:00", 90],
    ["Adultos mañana", "Intermedio", "Ignacio Farías", O, 1, 3, all, "08:30", 60],
    ["Escuela de natación", "Iniciación", "Nicolás Bustos", O, 4, 8, all, "09:30", 90],
    ["Aquagym", null, "Fernanda Olea", T, 1, 5, all, "09:00", 60],
    ["Adulto mayor", "Iniciación", "Paula Henríquez", T, 1, 3, all, "10:30", 60],
    ["Nado guiado", null, "Ignacio Farías", O, 1, 4, all, "12:00", 90],
    ["Mediodía", "Intermedio", "Nicolás Bustos", T, 2, 4, all, "12:30", 60],
    ["Escolares", "Iniciación", "Nicolás Bustos", O, 3, 7, all, "15:00", 90],
    ["Infantil", "Iniciación", "Fernanda Olea", T, 3, 5, all, "16:00", 45],
    ["Competición tarde", "Competición", "Paula Henríquez", O, 1, 4, all, "17:00", 120],
    ["Adultos tarde", "Intermedio", "Ignacio Farías", O, 5, 8, all, "18:00", 90],
    ["Primeras brazadas", "Iniciación", "Fernanda Olea", T, 1, 3, all, "19:15", 60],
    ["Máster noche", "Avanzado", "Nicolás Bustos", O, 1, 3, [1, 3, 5], "19:15", 90],
  ];
  for (const [name, level, coach, poolName, first, last, weekdays, startTime, durationMin] of rows) {
    const pool = pools.find((p: { name: string }) => p.name === poolName);
    await post("classes", {
      name,
      levelId: level && idOf(levels, level),
      coachId: idOf(members, coach),
      poolId: pool.id,
      laneIds: pool.lanes.filter((l: { number: number }) => l.number >= first && l.number <= last).map((l: { id: string }) => l.id),
      weekdays,
      startTime,
      durationMin,
      startsOn: day(0),
      endsOn: day(62),
      capacity: 20,
    });
  }

  // Lo que se anota en el video: algo mejor que la mejor marca de Lucas.
  const { trials } = await get(`members/${idOf(members, "Lucas Herrera")}/progress`);
  const times = trials.filter((t: { distanceM: number }) => t.distanceM === 100).map((t: { timeMs: number }) => t.timeMs);
  const best = Math.round(Math.min(...times) / 10) - 127;
  return `${Math.floor(best / 6000)}:${((best % 6000) / 100).toFixed(2).padStart(5, "0").replace(".", ",")}`;
}

/** La última clase de «Intermedio tarde» queda sin lista, para pasarla en el video. */
const clearRoll = () =>
  sql(`delete from attendance where session_id = (
    select s.id from class_sessions s join classes k on k.id = s.class_id
    where k.name = 'Intermedio tarde' and k.club_id = md5('demo-club')::uuid and s.starts_at < now() order by s.starts_at desc limit 1)`);

const browser = await chromium.launch({ channel: "chrome" });
let newMark = "";
try {
  seed();
  {
    const page = await (await browser.newContext({ baseURL })).newPage();
    await signIn(page, "admin@demo.example");
    newMark = await fillClub(page);
    await page.close();
  }
  clearRoll();

  await scene(browser, "portada", { plano: "rotulo", fondo: "ciruela" }, async (s) => {
    await title(s, "<h1>Swim-App</h1><p>Las pistas, las clases y el progreso de tu club de natación, en un solo lugar.</p>", 3600);
    await s.page.evaluate("stage.fromMark()");
  });

  await scene(
    browser,
    "administracion",
    { plano: "escritorio", fondo: "sol", rol: "Administración", email: "admin@demo.example", path: "/agenda" },
    async (s) => {
      const { app } = s;
      const dialog = app.getByRole("dialog");
      const board = app.getByRole("heading", { name: "Piscina Olímpica" });
      // La clase del ejemplo es de los miércoles: se enseña el próximo, o el de hoy.
      if (new Date().getDay() % 7 > 3 || new Date().getDay() === 0) await app.getByRole("button", { name: "Semana siguiente" }).click();
      await app.getByRole("button", { name: /^miércoles/ }).click();
      await s.ready();
      await s.hideCursor();

      await s.say("Cada columna es una pista y cada bloque, una clase");
      await s.open();
      await s.wait(1300);
      await s.scroll(board, 24, 1200);
      const block = app.getByRole("button", { name: /^Competición mañana/ });
      await s.zoom(block, 1.45, 0.35);
      await s.wait(1900);
      await s.say("Ábrela y ve quién la lleva y cuántos van");
      await s.click(block);
      await s.hideCursor();
      await s.zoom(dialog, 1.75);
      await s.wait(2300);
      await s.page.keyboard.press("Escape");
      await Promise.all([s.zoom(null), s.scroll(null, 0, 1000)]);

      await s.say("Crea una clase y reserva sus pistas");
      await s.click(app.getByRole("button", { name: "Nueva clase" }));
      await s.wait(400);
      await s.zoom(dialog, 1.28, 0.62);
      await s.type(dialog.getByLabel("Nombre"), "Técnica de crol");
      await s.choose(dialog.getByLabel("Nivel"), "Intermedio");
      await s.choose(dialog.getByLabel("Entrenador/a"), "Fernanda Olea");
      await s.choose(dialog.getByLabel("Piscina"), "Piscina Temperada (25 m)");
      await s.click(dialog.getByRole("button", { name: "Pista 2" }));
      await s.click(dialog.getByRole("button", { name: "Pista 3" }));
      await s.zoom(dialog, 1.28, 0.36);
      await s.click(dialog.getByRole("button", { name: "Mié", exact: true }));
      await s.click(dialog.getByRole("button", { name: "Crear clase" }));
      await dialog.getByRole("alert").waitFor();
      await s.hideCursor();
      await s.say("Si una pista ya está ocupada, te avisa");
      await s.zoom(dialog.getByRole("alert"), 1.7, 0.6);
      await s.wait(2700);
      await s.zoom(dialog, 1.28, 0.36);
      await s.say("Cambias la pista y queda reservada");
      await s.click(dialog.getByRole("button", { name: "Pista 3" }));
      await s.click(dialog.getByRole("button", { name: "Pista 1" }));
      await s.click(dialog.getByRole("button", { name: "Crear clase" }));
      await dialog.waitFor({ state: "detached" });
      await s.hideCursor();
      await s.zoom(null);
      await s.wait(700);
      const created = app.getByRole("button").filter({ hasText: "Técnica de crol" });
      await s.scroll(created, 420, 1400);
      await s.zoom(created, 1.6);
      await s.wait(1900);
      await s.zoom(null);

      await s.say("Mira qué pistas se llenan y cuáles quedan libres");
      await s.click(app.getByRole("link", { name: "Uso de pistas" }));
      await s.ready();
      await s.hideCursor();
      await s.zoom(app.locator("main"), 1.2, 0.4);
      await s.wait(2600);
      await s.zoom(null);

      await s.say("Cada nivel sigue su plan de entrenamiento");
      await s.click(app.getByRole("link", { name: "Planes" }));
      await s.ready();
      await s.wait(1600);
      await s.click(app.getByText("Ver entrenamientos").first());
      await s.hideCursor();
      await s.scroll(app.getByRole("heading", { name: "Primeros 25 metros" }), 60, 1400);
      await s.wait(2000);
      await s.close();
    },
  );

  await scene(
    browser,
    "entrenadora",
    { plano: "movil", fondo: "ciruela", rol: "Entrenadores", email: "coach@demo.example", path: "/hoy" },
    async (s) => {
      const { app } = s;
      await s.say("Pasa lista desde el borde de la piscina");
      await s.open();
      await s.wait(1300);
      const roll = app.getByRole("link", { name: "Pasar lista", exact: true }).first();
      await s.scroll(roll, 400, 900);
      await s.click(roll);
      await app.getByRole("button", { name: "Vinieron todos" }).waitFor();
      await s.wait(900);
      await s.click(app.getByRole("button", { name: "Vinieron todos" }));
      await s.say("Los metros salen del plan de cada nadador");
      await s.wait(2600);
      const josefa = app.getByRole("group", { name: "Asistencia de Josefa Reyes" });
      await s.scroll(josefa, 120, 1500);
      await s.click(josefa.getByRole("button", { name: "Faltó" }));
      await s.wait(700);
      await s.click(app.getByRole("button", { name: "Guardar lista" }));
      await app.getByText("Lista guardada").waitFor();
      await s.hideCursor();
      await s.wait(1500);

      await s.say("Anota un tiempo en cuanto toca la pared");
      await s.click(app.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: "Nadadores" }));
      const lucas = app.getByRole("link", { name: "Lucas Herrera" });
      await lucas.waitFor();
      await s.scroll(lucas, 300, 1100);
      await s.click(lucas);
      await app.getByRole("button", { name: "Anotar tiempo" }).waitFor();
      await s.wait(500);
      await s.click(app.getByRole("button", { name: "Anotar tiempo" }));
      const form = app.getByRole("dialog");
      await s.choose(form.getByLabel("Largo de la piscina"), "50 m");
      await s.type(form.getByLabel("Tiempo"), newMark);
      await s.click(form.getByRole("button", { name: "Guardar tiempo" }));
      await app.getByText("Tiempo guardado").waitFor();
      await s.hideCursor();
      await s.scroll(app.getByRole("heading", { name: "Tiempos" }), 90, 1300);
      await s.wait(1800);
      await s.close();
    },
  );

  await scene(
    browser,
    "nadador",
    { plano: "movil", fondo: "granate", rol: "Nadadores", email: "nadador@demo.example", path: "/progreso" },
    async (s) => {
      const { app } = s;
      await s.say("Lucas ya tiene su nueva mejor marca");
      await s.open();
      await s.wait(900);
      await s.scroll(app.getByRole("heading", { name: "Tiempos" }), 76, 1400);
      await s.wait(2800);
      await s.say("Ve cuánto nada cada semana");
      await s.scroll(app.getByRole("heading", { name: "Metros por semana" }), 76, 1400);
      await s.wait(2400);
      await s.say("Y qué le falta para subir de nivel");
      await s.scroll(app.getByRole("heading", { name: "Objetivos por nivel" }), 76, 1400);
      await s.wait(2800);
      await s.say("Sabe cuándo le toca volver al agua");
      await s.click(app.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: "Mi semana" }));
      await s.ready();
      await s.hideCursor();
      await s.wait(2800);
      await s.close();
    },
  );

  await scene(browser, "cierre", { plano: "rotulo", fondo: "ciruela" }, async (s) => {
    await title(
      s,
      "<h1>¿Lo vemos con los datos de tu club?</h1><small>El club, las personas y las marcas de este video son inventados.</small>",
      4200,
    );
  });
} finally {
  await browser.close();
  seed();
}

const list = join(work, "clips.txt");
writeFileSync(list, clips.map((c) => `file '${c}'`).join("\n"));
mkdirSync(OUT, { recursive: true });
const file = `${OUT}/${only.length ? `prueba-${only.join("-")}` : "swim-app-recorrido"}.mp4`;
// yuv420p y faststart: se ve en cualquier teléfono y empieza antes de bajar entero. Con crf 23
// pesa menos de 10 MB, el máximo que GitHub acepta en un video adjunto con una cuenta gratuita.
ffmpeg("-f", "concat", "-safe", "0", "-i", list, "-vf", "format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "23", "-tune", "animation", ...BT709, "-movflags", "+faststart", file);
console.log(file);

if (!only.length) {
  const inputs = PREVIEW.flatMap(([name, from, seconds]) => ["-ss", String(from), "-t", String(seconds), "-i", join(work, `${name}.mkv`)]);
  const joined = `${PREVIEW.map((_, i) => `[${i}]`).join("")}concat=n=${PREVIEW.length}`;
  const colors = "split[a][b];[a]palettegen=max_colors=200[p];[b][p]paletteuse=dither=none:diff_mode=rectangle";
  ffmpeg(...inputs, "-filter_complex", `${joined},fps=12,scale=960:-1:flags=lanczos,${colors}`, `${OUT}/adelanto.gif`);
  console.log(`${OUT}/adelanto.gif`);
}
