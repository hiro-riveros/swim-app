// Fotografía las pantallas con los datos de demostración y las guarda en capturas/.
// Solo mira: abre formularios, pero no guarda nada. Necesita `npm run local` en marcha.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { chromium, type Page } from "@playwright/test";

const DIR = "capturas";
const baseURL = "http://localhost:3000";
const password = readFileSync(".secrets/demo_password", "utf8").trim();
const browser = await chromium.launch({ channel: "chrome" });
const taken: { section: string; file: string; caption: string }[] = [];

rmSync(DIR, { recursive: true, force: true });
mkdirSync(DIR);

async function open(section: string, email: string | null, mobile = false) {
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
    await page.getByRole("button", { name: "Salir" }).waitFor({ timeout: 30_000 });
  }
  /** Espera a que termine de cargar y guarda la imagen. */
  const shot = async (name: string, caption: string, fullPage = true) => {
    await page.waitForLoadState("networkidle");
    await page.locator("[aria-busy=true]").waitFor({ state: "detached" });
    await page.addStyleTag({ content: "nextjs-portal { display: none }" });
    await page.waitForTimeout(400);
    const file = `${String(taken.length + 1).padStart(2, "0")}-${name}.png`;
    await page.screenshot({ path: `${DIR}/${file}`, fullPage });
    taken.push({ section, file, caption });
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
  const { shot } = await open("Acceso", null);
  await shot("acceso", "Entrada con correo y clave");
}
{
  const { page, shot, go } = await open("Administración", "admin@demo.example");
  await go("Agenda");
  await page.getByRole("button", { name: /^miércoles/ }).click();
  await shot("agenda", "Agenda del día: cada columna es una pista y cada bloque, una clase");
  await go("Clases");
  await shot("clases", "Clases del club, con horario, pistas y plazas");
  await page.getByRole("button", { name: "Nueva clase" }).click();
  await shot("clase-nueva", "Crear una clase: piscina, pistas, días, horario y cupo", false);
  await closeDialog(page);
  await page.getByRole("button", { name: "Editar Intermedio tarde" }).click();
  await shot("clase-editar", "Editar o terminar una clase, sin tocar lo ya entrenado", false);
  await closeDialog(page);
  await page.getByRole("button", { name: "Inscripciones" }).first().click();
  await shot("inscripciones", "Inscribir y dar de baja nadadores", false);
  await closeDialog(page);
  await go("Personas");
  await shot("personas", "Nadadores, entrenadores y administración");
  await page.getByRole("button", { name: "Editar a Agustín Vera" }).click();
  await page.getByRole("button", { name: "Eliminar ficha" }).click();
  await shot("persona-eliminar", "Eliminar una ficha pide escribir el nombre para confirmar", false);
  await closeDialog(page);
  await go("Planes");
  await shot("planes", "Planes de entrenamiento por nivel");
  await go("Piscinas");
  await shot("piscinas", "Piscinas con su largo, pistas y horario");
  await page.getByRole("button", { name: "Editar Piscina Olímpica" }).click();
  await shot("piscina-editar", "Editar una piscina: horario y cantidad de pistas", false);
  await closeDialog(page);
  await go("Niveles");
  await shot("niveles", "Niveles y lo que se debe lograr en cada uno");
  await go("Uso de pistas");
  await shot("uso-de-pistas", "Horas reservadas frente a horas abiertas");
  await go("Clubs");
  await shot("clubs", "Clubs que administras: crear, renombrar y cambiar de uno a otro");
  await page.getByRole("button", { name: "Nuevo club" }).click();
  await shot("club-nuevo", "Crear un club, con su hora local", false);
}
{
  const { page, shot, go } = await open("Entrenador (móvil)", "coach@demo.example", true);
  await go("Hoy");
  await shot("entrenador-hoy", "Las clases de hoy");
  await go("Agenda");
  await page.getByRole("button", { name: "Semana anterior" }).click();
  await page.getByRole("button", { name: /^jueves/ }).click();
  await page.getByRole("button").filter({ hasText: "Avanzado" }).click();
  await page.getByRole("link", { name: "Ver la lista" }).click();
  await page.getByRole("button", { name: "Vino" }).first().waitFor();
  await shot("entrenador-pasar-lista", "Pasar lista: asistencia, metros y esfuerzo", false);
  await go("Nadadores");
  await page.getByRole("link", { name: "Lucas Herrera" }).click();
  await page.getByRole("button", { name: "Anotar tiempo" }).waitFor();
  await shot("entrenador-ficha", "Ficha del nadador: tiempos, metros, plan y habilidades");
}
{
  const { shot, go } = await open("Nadador", "nadador@demo.example");
  await go("Mi semana");
  await shot("nadador-semana", "Sus próximas clases");
  await go("Mi plan");
  await shot("nadador-plan", "Su plan y lo que lleva hecho");
  await go("Mi progreso");
  await shot("nadador-progreso", "Evolución de tiempos, metros y habilidades");
}
await browser.close();

const sections = [...new Set(taken.map((t) => t.section))];
writeFileSync(
  `${DIR}/README.md`,
  `# Avance del desarrollo\n\nCapturas del ${new Date().toLocaleDateString("es-CL", { dateStyle: "long" })} con datos ficticios. Se regeneran con \`npm run capturas\`.\n${sections
    .map(
      (s) =>
        `\n## ${s}\n\n${taken
          .filter((t) => t.section === s)
          .map((t) => `**${t.caption}**\n\n![${t.caption}](${t.file})\n`)
          .join("\n")}`,
    )
    .join("")}`,
);
