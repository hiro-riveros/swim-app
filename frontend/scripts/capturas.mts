// Fotografía las pantallas con los datos de demostración y las guarda en
// capturas/, una carpeta por fase del desarrollo. Solo mira: abre formularios, pero
// no cambia datos. Necesita la app de `docker compose up` y los de `npm run seed`.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { chromium, type Page } from "@playwright/test";

const DIR = "../capturas";
const PHASES = {
  2: { dir: "fase-2-acceso", title: "Fase 2: acceso y personas" },
  3: { dir: "fase-3-agenda", title: "Fase 3: agenda de pistas y clases" },
  4: { dir: "fase-4-evolucion", title: "Fase 4: asistencia, tiempos y habilidades" },
  5: { dir: "fase-5-planes", title: "Fase 5: planes de entrenamiento" },
  6: { dir: "fase-6-informes", title: "Fase 6: uso de pistas" },
  7: { dir: "fase-7-gestion", title: "Fase 7: editar clases, piscinas, fichas y clubs" },
  8: { dir: "fase-8-planes-y-niveles", title: "Fase 8: editar planes y niveles" },
  9: { dir: "fase-9-diseno", title: "Fase 9: barra lateral y colores cálidos" },
  10: { dir: "fase-10-go-docker", title: "Fases 10 a 12: servidor en Go y Docker" },
};
type Phase = keyof typeof PHASES;

const baseURL = "http://localhost:8090";
const mailpit = "http://localhost:8035";
const password = readFileSync("../.secrets/demo_password", "utf8").trim();
const browser = await chromium.launch({ channel: "chrome" });
const taken: { phase: string; file: string; caption: string }[] = [];

mkdirSync(DIR, { recursive: true });
for (const old of readdirSync(DIR)) {
  if (/^fase-\d+-/.test(old)) rmSync(`${DIR}/${old}`, { recursive: true });
}

async function open(email: string | null, mobile = false) {
  const context = await browser.newContext({
    baseURL,
    locale: "es-CL",
    timezoneId: "America/Santiago",
    viewport: mobile ? { width: 390, height: 844 } : { width: 1360, height: 850 },
    deviceScaleFactor: 2,
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  await page.goto("/login");
  if (email) {
    await page.getByLabel("Correo").fill(email);
    await page.getByLabel("Clave").fill(password);
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.getByRole("navigation").first().waitFor({ timeout: 30_000 });
  }
  /** Espera a que termine de cargar y guarda la imagen en la carpeta de su fase. */
  const shot = async (phase: Phase, name: string, caption: string, fullPage = true) => {
    await page.waitForLoadState("networkidle");
    await page.locator("[aria-busy=true]").waitFor({ state: "detached" });
    await page.addStyleTag({ content: "nextjs-portal { display: none }" });
    await page.waitForTimeout(400);
    // Para la página entera se agranda la ventana: con `fullPage`, Chrome deforma los gráficos.
    const { width, height } = page.viewportSize()!;
    if (fullPage) {
      const content = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewportSize({ width, height: Math.max(height, content) });
      await page.waitForTimeout(400);
    }
    const { dir } = PHASES[phase];
    mkdirSync(`${DIR}/${dir}`, { recursive: true });
    const number = taken.filter((t) => t.phase === String(phase)).length + 1;
    const file = `${dir}/${String(number).padStart(2, "0")}-${name}.png`;
    await page.screenshot({ path: `${DIR}/${file}` });
    await page.setViewportSize({ width, height });
    taken.push({ phase: String(phase), file, caption });
    console.log(file);
  };
  const go = (link: string) => page.getByRole("link", { name: link, exact: true }).click();
  return { page, shot, go };
}

const closeDialog = async (page: Page) => {
  // Puede haber uno dentro de otro.
  while (await page.getByRole("dialog").count()) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  }
};

{
  const { page, shot } = await open(null);
  await shot(2, "entrar", "Entrada con correo y clave");
  await page.getByRole("link", { name: "Crea una nueva" }).click();
  await page.getByRole("heading", { name: "Crear una clave nueva" }).waitFor();
  await shot(2, "clave-nueva", "Cada persona crea su clave con un enlace por correo");
}
{
  const { page, shot, go } = await open("admin@demo.example");
  await go("Agenda");
  await page.getByRole("button", { name: /^miércoles/ }).click();
  await shot(9, "barra-lateral", "La barra lateral: arriba lo de cada día, debajo la configuración del club", false);
  await shot(3, "agenda", "Agenda del día: cada columna es una pista y cada bloque, una clase");

  await go("Clases");
  await shot(3, "clases", "Clases del club, con horario, pistas y plazas");
  await page.getByRole("button", { name: "Nueva clase" }).click();
  await shot(3, "clase-nueva", "Crear una clase: piscina, pistas, días, horario y cupo", false);
  await closeDialog(page);
  await page.getByRole("button", { name: "Inscripciones" }).first().click();
  await shot(3, "inscripciones", "Inscribir y dar de baja nadadores", false);
  await closeDialog(page);
  await page.getByRole("button", { name: "Editar Intermedio tarde" }).click();
  await shot(7, "clase-editar", "Editar o terminar una clase, sin tocar lo ya entrenado", false);
  await closeDialog(page);

  await go("Personas");
  await shot(2, "personas", "Nadadores, entrenadores y administración");
  await page.getByRole("button", { name: "Añadir persona" }).click();
  await shot(2, "persona-nueva", "Crear una ficha, con su rol y su nivel", false);
  await closeDialog(page);
  await page.getByRole("button", { name: "Editar a Agustín Vera" }).click();
  await page.getByRole("button", { name: "Eliminar ficha" }).click();
  await shot(7, "persona-eliminar", "Eliminar una ficha pide escribir el nombre para confirmar", false);
  await closeDialog(page);

  await go("Planes");
  await shot(5, "planes", "Planes de entrenamiento por nivel y quién sigue cada uno");
  await page.getByRole("button", { name: "Asignar" }).first().click();
  await shot(5, "plan-asignar", "Asignar un plan a varios nadadores", false);
  await closeDialog(page);
  await page.getByRole("button", { name: "Editar Técnica y ritmo" }).click();
  await shot(8, "plan-editar", "Editar un plan: lo que alguien ya hizo no se puede quitar", false);
  await page.getByRole("button", { name: "Archivar plan" }).click();
  await shot(8, "plan-archivar", "Archivar un plan conserva lo que cada uno entrenó", false);
  await closeDialog(page);
  await page.getByRole("button", { name: "Quitar el plan a Amanda Núñez" }).click();
  await shot(8, "plan-quitar", "Quitar el plan a un nadador", false);
  await closeDialog(page);

  await go("Piscinas");
  await shot(3, "piscinas", "Piscinas con su largo, pistas y horario");
  await page.getByRole("button", { name: "Editar Piscina Olímpica" }).click();
  await shot(7, "piscina-editar", "Editar una piscina: horario y cantidad de pistas", false);
  await closeDialog(page);

  await go("Niveles");
  await shot(8, "niveles", "Niveles: las flechas cambian el orden y el lápiz corrige un objetivo");
  await page.getByRole("button", { name: "Editar Avanzado" }).click();
  await shot(8, "nivel-editar", "Renombrar o eliminar un nivel", false);
  await closeDialog(page);

  await go("Uso de pistas");
  await shot(6, "uso-de-pistas", "Horas reservadas frente a horas abiertas");

  await go("Clubs");
  await shot(7, "clubs", "Clubs que administras: crear, renombrar y cambiar de uno a otro");
  await page.getByRole("button", { name: "Nuevo club" }).click();
  await shot(7, "club-nuevo", "Crear un club, con su hora local", false);
}
{
  const { page, shot, go } = await open("coach@demo.example", true);
  await go("Hoy");
  await shot(4, "entrenador-hoy", "Entrenador, en el móvil: las clases de hoy");
  await shot(9, "movil-secciones", "En el móvil, las secciones de entrenadores y nadadores quedan abajo, a mano", false);
  await page.getByRole("button", { name: "Abrir el menú" }).click();
  await shot(9, "movil-menu", "En el móvil, la barra lateral se abre como panel", false);
  await closeDialog(page);
  await go("Agenda");
  await page.getByRole("button", { name: "Semana anterior" }).click();
  await page.getByRole("button", { name: /^jueves/ }).click();
  await shot(3, "agenda-movil", "La agenda en el móvil");
  await page.getByRole("button").filter({ hasText: "Avanzado" }).click();
  await page.getByRole("link", { name: "Ver la lista" }).click();
  await page.getByRole("button", { name: "Vino" }).first().waitFor();
  await shot(4, "pasar-lista", "Pasar lista: asistencia, metros y esfuerzo", false);
  await go("Nadadores");
  await page.getByRole("link", { name: "Lucas Herrera" }).click();
  await page.getByRole("button", { name: "Anotar tiempo" }).waitFor();
  await shot(4, "ficha-del-nadador", "Ficha del nadador: tiempos, metros, plan y habilidades");
  await page.getByText("Ver y eliminar tiempos").click();
  await page.getByRole("button", { name: /^Eliminar el tiempo/ }).first().click();
  await shot(4, "tiempo-eliminar", "Eliminar un tiempo mal anotado, desde la tabla de tiempos", false);
  await closeDialog(page);
}
{
  const { shot, go } = await open("nadador@demo.example");
  await go("Mi semana");
  await shot(3, "nadador-semana", "Nadador: sus próximas clases");
  await go("Mi plan");
  await shot(5, "nadador-plan", "Nadador: su plan y lo que lleva hecho");
  await go("Mi progreso");
  await shot(4, "nadador-progreso", "Nadador: evolución de tiempos, metros y habilidades");
}
{
  // El recorrido de la clave, con el servidor en Go y los correos en Mailpit.
  const { page, shot } = await open(null);
  const email = "nadador@demo.example";
  await shot(10, "entrar", "La web, servida por Go desde Docker en localhost:8090", false);
  await page.getByRole("link", { name: "Crea una nueva" }).click();
  await page.getByRole("heading", { name: "Crear una clave nueva" }).waitFor();
  await page.getByLabel("Correo").fill(email);
  await page.getByRole("button", { name: "Enviarme el enlace" }).click();
  await page.getByText("recibirás un enlace").waitFor();
  await shot(10, "enlace-pedido", "Pedir un enlace responde lo mismo exista o no la cuenta", false);
  await page.waitForTimeout(1000);
  const { messages } = await (await page.request.get(`${mailpit}/api/v1/search?query=to:${email}`)).json();
  await page.goto(`${mailpit}/view/${messages[0].ID}`);
  await page.getByText("/clave?token=").first().waitFor();
  await shot(10, "correo", "El correo con el enlace, en Mailpit (localhost:8035): nada sale de tu equipo", false);
}
await browser.close();

const date = new Date().toLocaleDateString("es-CL", { dateStyle: "long" });
writeFileSync(
  `${DIR}/README.md`,
  `# Avance del desarrollo por fase

Capturas del ${date} con datos ficticios. Cada pantalla está en la fase que la creó y se ve como es hoy, con las
mejoras de las fases siguientes. Se regeneran con \`npm run capturas\`.

Las fases 0 (prueba técnica) y 1 (base de datos) no tienen pantallas.
${Object.entries(PHASES)
  .map(([phase, { title }]) => {
    const shots = taken.filter((t) => t.phase === phase);
    return `\n## ${title}\n\n${shots.map((t) => `**${t.caption}**\n\n![${t.caption}](${t.file})\n`).join("\n")}`;
  })
  .join("")}`,
);
