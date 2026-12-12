import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { type Browser, expect, test } from "@playwright/test";

const password = process.env.DEMO_PASSWORD ?? readFileSync(".secrets/demo_password", "utf8").trim();

async function enter(browser: Browser, email: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/login");
  await page.getByLabel("Correo").fill(email);
  await page.getByLabel("Clave").fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("button", { name: "Salir" })).toBeVisible({ timeout: 30_000 });
  return page;
}

test("de crear la clase a ver el progreso", async ({ browser }) => {
  test.setTimeout(120_000);

  // La administradora crea una clase diaria e inscribe a Lucas.
  const admin = await enter(browser, "admin@demo.example");
  await admin.getByRole("link", { name: "Clases" }).click();
  const fillClass = async (name: string, coach: string) => {
    await admin.getByRole("button", { name: "Nueva clase" }).click();
    const form = admin.getByRole("dialog");
    await form.getByLabel("Nombre").fill(name);
    await form.getByLabel("Entrenador/a").selectOption({ label: coach });
    await form.getByRole("button", { name: "Pista 7" }).click();
    for (const day of ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"]) {
      await form.getByRole("button", { name: day, exact: true }).click();
    }
    await form.getByLabel("Hora").fill("21:00");
    await form.getByRole("button", { name: "Crear clase" }).click();
    return form;
  };
  await fillClass("Técnica nocturna", "Camila Rojas");
  await expect(admin.getByText(/Clase creada con \d+ sesiones/)).toBeVisible();

  // Otra clase en la misma pista y hora se rechaza, y explica con cuál choca.
  const form = await fillClass("Choque", "Diego Fuentes");
  await expect(form.getByRole("alert")).toContainText("La pista 7 ya está ocupada por «Técnica nocturna»");
  await admin.keyboard.press("Escape");

  await admin
    .getByRole("listitem")
    .filter({ hasText: "Técnica nocturna" })
    .getByRole("button", { name: "Inscripciones" })
    .click();
  await admin.getByLabel("Nadador", { exact: true }).selectOption({ label: "Lucas Herrera (Avanzado)" });
  await admin.getByRole("button", { name: "Inscribir", exact: true }).click();
  await expect(admin.getByRole("button", { name: "Dar de baja a Lucas Herrera" })).toBeVisible();

  // La entrenadora corrige la lista de la última clase de Avanzado y anota un tiempo.
  const coach = await enter(browser, "coach@demo.example");
  await coach.getByRole("link", { name: "Agenda" }).click();
  await coach.getByRole("button", { name: "Semana anterior" }).click();
  await coach.getByRole("button", { name: /^jueves/ }).click();
  await coach.getByRole("button", { name: /^Avanzado, 19:00/ }).click();
  await coach.getByRole("link", { name: "Ver la lista" }).click();
  const lucas = coach.getByRole("listitem").filter({ hasText: "Lucas Herrera" });
  await lucas.getByRole("button", { name: "Vino" }).click();
  await lucas.getByLabel("Metros").fill("12345");
  await lucas.getByLabel("Nota para el equipo técnico").fill("Nota privada de prueba");
  await coach.getByRole("button", { name: "Guardar lista" }).click();
  await expect(coach.getByText("Lista guardada")).toBeVisible();

  await coach.getByRole("link", { name: "Nadadores" }).click();
  await coach.getByRole("link", { name: "Lucas Herrera" }).click();
  await expect(coach.getByText("Nota privada de prueba")).toBeVisible();
  await coach.getByRole("button", { name: "Anotar tiempo" }).click();
  await coach.getByLabel("Largo de la piscina").selectOption("50");
  await coach.getByLabel("Tiempo", { exact: true }).fill("1:01,23");
  await coach.getByRole("button", { name: "Guardar tiempo" }).click();
  await expect(coach.getByText("Tiempo guardado")).toBeVisible();

  // Lucas ve su clase nueva, su marca y sus metros, pero no la nota.
  const swimmer = await enter(browser, "nadador@demo.example");
  await expect(swimmer.getByText("Técnica nocturna").first()).toBeVisible();
  await swimmer.getByRole("link", { name: "Mi progreso" }).click();
  await expect(swimmer.getByText("1:01,23").first()).toBeVisible();
  await swimmer.getByText("Ver como tabla").last().click();
  await expect(swimmer.getByRole("cell", { name: /^1[2-9]\.\d{3} m$/ })).toBeVisible();
  await expect(swimmer.getByText("Nota privada de prueba")).toHaveCount(0);
});

test("una persona nueva recibe su correo, crea su clave y entra", async ({ browser }) => {
  test.skip(Boolean(process.env.E2E_URL), "Solo en local: en la nube el correo es real");
  const status = (path: string) =>
    execFileSync("aws", ["amplifygen3", "local", "status", "--output", "text", "--query", path], { encoding: "utf8" }).trim();
  const mailpit = status("data.mail.ui");
  // Dirección única: solo se envía un enlace por minuto a cada una.
  const email = `nueva-${Date.now()}@prueba.test`;
  const name = "Persona de Prueba";

  const admin = await enter(browser, "admin@demo.example");
  await admin.getByRole("link", { name: "Personas" }).click();
  await admin.getByRole("button", { name: "Añadir persona" }).click();
  await admin.getByLabel("Nombre y apellido").fill(name);
  await admin.getByRole("button", { name: "Crear ficha" }).click();
  await admin.getByRole("button", { name: `Crear cuenta para ${name}` }).click();
  await admin.getByRole("dialog").getByLabel("Correo").fill(email);
  await admin.getByRole("dialog").getByRole("button", { name: "Crear cuenta" }).click();
  await expect(admin.getByRole("cell", { name: email })).toBeVisible();

  try {
    const page = await (await browser.newContext()).newPage();
    await page.goto("/login");
    await page.getByRole("link", { name: "Crea una nueva" }).click();
    await expect(page.getByRole("heading", { name: "Crear una clave nueva" })).toBeVisible();
    await page.getByLabel("Correo").fill(email);
    await page.getByRole("button", { name: "Enviarme el enlace" }).click();
    await expect(page.getByText("recibirás un enlace")).toBeVisible();

    let link = "";
    await expect(async () => {
      const found = await page.request.get(`${mailpit}/api/v1/search`, { params: { query: `to:${email}` } });
      const { messages } = await found.json();
      const mail = await (await page.request.get(`${mailpit}/api/v1/message/${messages[0].ID}`)).json();
      link = /https?:\/\/[^\s"<>)]+/.exec(mail.Text)![0];
    }).toPass({ timeout: 15_000 });

    await page.goto(link);
    await expect(page).toHaveURL(/\/clave\?token=/);
    await page.getByLabel("Clave nueva").fill(password);
    await page.getByRole("button", { name: "Guardar clave" }).click();
    await expect(page.getByText("Clave guardada")).toBeVisible();

    await page.getByLabel("Correo").fill(email);
    await page.getByLabel("Clave").fill(password);
    await page.getByRole("button", { name: "Entrar" }).click();
    await expect(page.getByRole("heading", { name: "Mi semana" })).toBeVisible({ timeout: 30_000 });
  } finally {
    const auth = createServerAdmin({ baseUrl: `${status("data.endpoint")}/auth` });
    const { data } = await auth.listUsers({ search: { field: "email", value: email } });
    for (const user of data.users) await auth.deleteUser({ userId: user.id });
  }
});
