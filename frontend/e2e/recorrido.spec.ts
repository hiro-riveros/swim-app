import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { type Browser, expect, test } from "@playwright/test";

const password = process.env.DEMO_PASSWORD ?? readFileSync("../.secrets/demo_password", "utf8").trim();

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
  // La agenda también tiene un botón «Nueva clase»: hay que haber llegado a Clases.
  await expect(admin.getByRole("heading", { name: "Clases", exact: true })).toBeVisible();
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
  // El primero queda mal anotado: lo elimina y anota el bueno.
  const recordTime = async (time: string) => {
    await coach.getByRole("button", { name: "Anotar tiempo" }).click();
    await coach.getByLabel("Largo de la piscina").selectOption("50");
    await coach.getByLabel("Tiempo", { exact: true }).fill(time);
    await coach.getByRole("button", { name: "Guardar tiempo" }).click();
    await expect(coach.getByRole("dialog")).toHaveCount(0);
  };
  await recordTime("10,23");
  await coach.getByText("Ver y eliminar tiempos").click();
  await coach.getByRole("button", { name: /^Eliminar el tiempo (0:)?10,23 del/ }).click();
  await coach.getByRole("button", { name: "Eliminar tiempo", exact: true }).click();
  await expect(coach.getByText("Tiempo eliminado")).toBeVisible();
  await expect(coach.getByText("10,23")).toHaveCount(0);
  await recordTime("1:01,23");
  await expect(coach.getByRole("cell", { name: "1:01,23", exact: true })).toBeVisible();

  // Lucas ve su clase nueva, su marca y sus metros, pero no la nota.
  const swimmer = await enter(browser, "nadador@demo.example");
  await expect(swimmer.getByText("Técnica nocturna").first()).toBeVisible();
  await swimmer.getByRole("link", { name: "Mi progreso" }).click();
  await expect(swimmer.getByText("1:01,23").first()).toBeVisible();
  await swimmer.getByText("Ver como tabla").last().click();
  await expect(swimmer.getByRole("cell", { name: /^1[2-9]\.\d{3} m$/ })).toBeVisible();
  await expect(swimmer.getByText("Nota privada de prueba")).toHaveCount(0);
  await expect(swimmer.getByRole("button", { name: /^Eliminar/ })).toHaveCount(0);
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

test("la administración corrige clases, piscinas, fichas y clubs", async ({ browser }) => {
  test.setTimeout(120_000);
  const admin = await enter(browser, "admin@demo.example");
  const dialog = (name: string | RegExp) => admin.getByRole("dialog", { name });

  // Cambiar la hora de una clase: se ve en la lista y en la agenda de la semana próxima.
  await admin.getByRole("link", { name: "Clases" }).click();
  await admin.getByRole("button", { name: "Editar Intermedio tarde" }).click();
  const edit = dialog("Editar Intermedio tarde");
  await expect(edit.getByLabel("Entrenador/a")).toHaveValue(/.+/);
  await expect(edit.getByRole("button", { name: "Pista 3" })).toHaveAttribute("aria-pressed", "true");
  await edit.getByLabel("Nombre").fill("Intermedio noche");
  await edit.getByLabel("Hora").fill("19:30");
  await edit.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(admin.getByText(/Clase guardada\. Quedan \d+ sesiones por delante/)).toBeVisible();
  await expect(admin.getByRole("listitem").filter({ hasText: "Intermedio noche" })).toContainText("19:30");
  await admin.getByRole("link", { name: "Agenda" }).click();
  await admin.getByRole("button", { name: "Semana siguiente" }).click();
  await admin.getByRole("button", { name: /^lunes/ }).click();
  await expect(admin.getByRole("button", { name: /^Intermedio noche, 19:30, pistas 3 y 4/ })).toBeVisible();

  // Terminar una clase con historial: pasa a «terminadas».
  await admin.getByRole("link", { name: "Clases" }).click();
  await admin.getByRole("button", { name: "Editar Avanzado" }).click();
  await admin.getByRole("button", { name: "Terminar clase" }).click();
  await dialog("¿Terminar Avanzado?").getByRole("button", { name: "Terminar clase" }).click();
  await expect(admin.getByText("Clases terminadas (1)")).toBeVisible();
  await expect(admin.getByRole("dialog")).toHaveCount(0);

  // Una piscina con clases no pierde las pistas que usan.
  await admin.getByRole("link", { name: "Piscinas" }).click();
  await admin.getByRole("button", { name: "Editar Piscina Temperada" }).click();
  await dialog("Editar Piscina Temperada").getByLabel("Cantidad de pistas").fill("3");
  await dialog("Editar Piscina Temperada").getByRole("button", { name: "Guardar cambios" }).click();
  await expect(admin.getByText("«Intermedio noche» usa la pista 4: cámbiala de pista primero")).toBeVisible();
  await dialog("Editar Piscina Temperada").getByLabel("Cantidad de pistas").fill("6");
  await dialog("Editar Piscina Temperada").getByRole("button", { name: "Guardar cambios" }).click();
  await expect(admin.getByText("25 m, 6 pistas")).toBeVisible();

  // Corregir un nombre y eliminar la ficha, escribiendo el nombre para confirmar.
  await admin.getByRole("link", { name: "Personas" }).click();
  await admin.getByRole("button", { name: "Editar a Tomás Araya" }).click();
  await dialog("Editar a Tomás Araya").getByLabel("Nombre y apellido").fill("Tomás Araya Pérez");
  await dialog("Editar a Tomás Araya").getByRole("button", { name: "Guardar cambios" }).click();
  await admin.getByRole("button", { name: "Editar a Tomás Araya Pérez" }).click();
  await admin.getByRole("button", { name: "Eliminar ficha" }).click();
  const confirm = dialog("¿Eliminar a Tomás Araya Pérez?");
  await confirm.getByRole("textbox").fill("Tomás");
  await confirm.getByRole("button", { name: "Eliminar para siempre" }).click();
  await expect(admin.getByText("Escribe «Tomás Araya Pérez» para confirmar")).toBeVisible();
  await confirm.getByRole("textbox").fill("Tomás Araya Pérez");
  await confirm.getByRole("button", { name: "Eliminar para siempre" }).click();
  await expect(admin.getByText("Ficha eliminada")).toBeVisible();
  await expect(admin.getByRole("link", { name: "Tomás Araya Pérez" })).toHaveCount(0);

  // Un club nuevo empieza vacío, y se puede volver al anterior.
  test.skip(Boolean(process.env.E2E_URL), "Solo en local: el club de prueba se borra por la terminal");
  const name = `Club de prueba ${Date.now()}`;
  try {
    await admin.getByRole("link", { name: "Clubs" }).click();
    await admin.getByRole("button", { name: "Nuevo club" }).click();
    await dialog("Nuevo club").getByLabel("Nombre").fill(name);
    await dialog("Nuevo club").getByRole("button", { name: "Crear club" }).click();
    await expect(admin.getByText("Todavía no hay piscinas.")).toBeVisible();
    await expect(admin.getByLabel("Club", { exact: true }).locator("option:checked")).toHaveText(name);
    await admin.getByRole("link", { name: "Clubs" }).click();
    await admin.getByRole("button", { name: "Entrar en Club Natación Demo" }).click();
    await expect(admin.getByRole("heading", { name: "Piscina Olímpica" })).toBeVisible();
  } finally {
    execFileSync("aws", ["amplifygen3", "local", "db", "query", `delete from clubs where name = '${name}'`]);
  }
});

test("se corrigen planes y niveles sin perder el historial", async ({ browser }) => {
  test.setTimeout(120_000);
  const admin = await enter(browser, "admin@demo.example");
  const dialog = (name: string) => admin.getByRole("dialog", { name });
  const card = (name: string) => admin.getByRole("listitem").filter({ has: admin.getByRole("heading", { name, exact: true }) });

  // Cambiar un plan con historial: lo hecho no se quita, lo demás sí.
  await admin.getByRole("link", { name: "Planes" }).click();
  await admin.getByRole("button", { name: "Editar Técnica y ritmo" }).click();
  const edit = dialog("Editar «Técnica y ritmo»");
  await expect(edit.getByText(/^Hecho por \d/).first()).toBeVisible();
  await expect(edit.getByRole("button", { name: "Quitar entrenamiento 1", exact: true })).toHaveCount(0);
  await edit.getByRole("button", { name: "Quitar entrenamiento 16" }).click();
  await edit.getByRole("button", { name: "Añadir entrenamiento" }).click();
  await edit.getByLabel("Semana").last().fill("9");
  await edit.getByLabel("Día").last().fill("1");
  await edit.getByLabel("Metros").last().fill("2500");
  await edit.getByLabel("Título").last().fill("Control de 100 m");
  await edit.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(admin.getByText("Plan guardado")).toBeVisible();
  await expect(card("Técnica y ritmo")).toContainText("9 semanas, 16 entrenamientos");

  // Lucas ve el plan nuevo con su avance intacto.
  const swimmer = await enter(browser, "nadador@demo.example");
  await swimmer.getByRole("link", { name: "Mi plan" }).click();
  await expect(swimmer.getByText("Control de 100 m")).toBeVisible();
  await expect(swimmer.getByText(/^Hecho el/).first()).toBeVisible();

  await admin.getByRole("button", { name: "Quitar el plan a Lucas Herrera" }).click();
  await admin.getByRole("button", { name: "Quitar plan", exact: true }).click();
  await expect(admin.getByRole("button", { name: "Quitar el plan a Lucas Herrera" })).toHaveCount(0);

  // Archivar y recuperar.
  await admin.getByRole("button", { name: "Editar Base de resistencia" }).click();
  await admin.getByRole("button", { name: "Archivar plan" }).click();
  await dialog("¿Archivar «Base de resistencia»?").getByRole("button", { name: "Archivar plan" }).click();
  await expect(admin.getByRole("dialog")).toHaveCount(0);
  await admin.getByText("Planes archivados (1)").click();
  await admin.getByRole("button", { name: "Recuperar Base de resistencia" }).click();
  await expect(card("Base de resistencia")).toContainText("Nadie lo sigue todavía.");

  // Niveles: nuevo, renombrar, mover y eliminar. Uno en uso no se elimina.
  await admin.getByRole("link", { name: "Niveles" }).click();
  await admin.getByRole("button", { name: "Añadir nivel" }).click();
  await dialog("Añadir nivel").getByLabel("Nombre").fill("Máster");
  await dialog("Añadir nivel").getByRole("button", { name: "Crear nivel" }).click();
  await admin.getByRole("button", { name: "Editar Máster" }).click();
  await dialog("Editar Máster").getByLabel("Nombre").fill("Adultos");
  await dialog("Editar Máster").getByRole("button", { name: "Guardar cambios" }).click();
  await admin.getByRole("button", { name: "Mover Adultos antes" }).click();
  await expect(admin.getByRole("heading", { level: 2 })).toHaveText(["Iniciación", "Intermedio", "Avanzado", "Adultos", "Competición"]);
  const remove = async (name: string) => {
    await admin.getByRole("button", { name: `Editar ${name}`, exact: true }).click();
    await admin.getByRole("button", { name: "Eliminar nivel" }).click();
    await dialog(`¿Eliminar ${name}?`).getByRole("button", { name: "Eliminar nivel" }).click();
  };
  await remove("Adultos");
  await expect(admin.getByRole("heading", { level: 2 })).toHaveText(["Iniciación", "Intermedio", "Avanzado", "Competición"]);
  await remove("Avanzado");
  await expect(admin.getByText(/«Avanzado» está en uso: 5 nadadores, 1 clase, 1 plan/)).toBeVisible();
});
