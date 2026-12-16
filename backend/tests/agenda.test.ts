import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanup, makeClub, type TestClub } from "./helpers";

let club: TestClub;
beforeAll(async () => {
  club = await makeClub("Agenda");
});
afterAll(cleanup);

describe("ocupación de pistas", () => {
  it("programa una sesión por semana", async () => {
    const res = await club.admin.call("POST", "/classes", club.classBody());
    expect(res).toMatchObject({ status: 201, body: { sessions: 4 } });
  });

  it("rechaza otra clase en la misma pista y explica el choque", async () => {
    const coachId = await club.addMember("coach", "Otra entrenadora");
    const res = await club.admin.call(
      "POST",
      "/classes",
      club.classBody({ name: "Máster", coachId, startTime: "19:30" }),
    );
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("La pista 1 ya está ocupada por «Infantil A» el 04-01-2027 a las 19:00");
  });

  it("rechaza al mismo entrenador en otra pista a la misma hora", async () => {
    const res = await club.admin.call(
      "POST",
      "/classes",
      club.classBody({ name: "Máster", laneIds: [club.pool.lanes[1].id] }),
    );
    expect(res.status).toBe(409);
    expect(res.body.error).toContain("El entrenador ya tiene «Infantil A»");
  });

  it("una clase rechazada no deja rastro", async () => {
    const { body } = await club.admin.call("GET", "/classes");
    expect(body.map((k: { name: string }) => k.name)).toEqual(["Infantil A"]);
  });

  it("acepta clases contiguas en la misma pista", async () => {
    const res = await club.admin.call("POST", "/classes", club.classBody({ name: "Juvenil", startTime: "20:00" }));
    expect(res.status).toBe(201);
  });

  it("solo una de dos reservas simultáneas gana la pista", async () => {
    const coaches = await Promise.all(["A", "B"].map((n) => club.addMember("coach", `Simultánea ${n}`)));
    const results = await Promise.all(
      coaches.map((coachId, i) =>
        club.admin.call(
          "POST",
          "/classes",
          club.classBody({ name: `Carrera ${i}`, coachId, weekdays: [3], laneIds: [club.pool.lanes[2].id] }),
        ),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it("respeta el horario de la piscina", async () => {
    const res = await club.admin.call(
      "POST",
      "/classes",
      club.classBody({ weekdays: [5], startTime: "21:30", durationMin: 60 }),
    );
    expect(res).toMatchObject({ status: 400, body: { error: "Olímpica abre de 07:00 a 22:00" } });
  });

  it("cancelar libera la pista y restaurar avisa si otra clase la tomó", async () => {
    const range = "/sessions?from=2027-01-11&to=2027-01-11";
    const agenda = (await club.admin.call("GET", range)).body as { id: string; className: string }[];
    const session = agenda.find((s) => s.className === "Infantil A")!;
    expect((await club.admin.call("POST", `/sessions/${session.id}/cancel`)).status).toBe(200);

    const oneDay = { startsOn: "2027-01-11", endsOn: "2027-01-11" };
    const other = await club.admin.call("POST", "/classes", club.classBody({ name: "Recuperación", ...oneDay }));
    expect(other.status).toBe(201);
    expect((await club.admin.call("POST", `/sessions/${session.id}/restore`)).status).toBe(409);
  });

  it("conserva la hora local al cruzar el cambio de hora de Chile", async () => {
    // El horario de verano termina el sábado 3 de abril de 2027.
    const res = await club.admin.call(
      "POST",
      "/classes",
      club.classBody({ name: "Otoño", weekdays: [3], startsOn: "2027-03-31", endsOn: "2027-04-07" }),
    );
    expect(res.status).toBe(201);
    const { body } = await club.admin.call("GET", "/sessions?from=2027-03-31&to=2027-04-07");
    const starts = body
      .filter((s: { className: string }) => s.className === "Otoño")
      .map((s: { startsAt: string }) => s.startsAt);
    expect(starts).toEqual(["2027-03-31T22:00:00Z", "2027-04-07T23:00:00Z"]);
  });
});

describe("cupo", () => {
  it("dos inscripciones simultáneas a la última plaza: entra una", async () => {
    const { body: cls } = await club.admin.call(
      "POST",
      "/classes",
      club.classBody({ name: "Cupo 1", weekdays: [6], capacity: 1 }),
    );
    const ids = await Promise.all(["Ana", "Beto"].map((n) => club.addMember("swimmer", n)));
    const results = await Promise.all(
      ids.map((memberId) => club.admin.call("POST", `/classes/${cls.id}/enrollments`, { memberId })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.body.error).toBe("La clase está completa");
  });
});

describe("uso de pistas", () => {
  it("suma las horas reservadas y las horas abiertas", async () => {
    const { body } = await club.admin.call("GET", "/reports/lane-usage?from=2027-01-04&to=2027-01-04");
    expect(body[0]).toMatchObject({ lane: 1, bookedHours: 2, openHours: 15 });
    expect(body[3]).toMatchObject({ lane: 4, bookedHours: 0, openHours: 15 });
  });
});
