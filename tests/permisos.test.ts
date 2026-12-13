import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { caller, cleanup, makeClub, type TestClub } from "./helpers";

let a: TestClub;
let b: TestClub;
let classB: string;
let sessionB: string;
let planB: string;

const plan = { name: "Base", workouts: [{ week: 1, day: 1, title: "Técnica", distanceM: 1000 }] };

beforeAll(async () => {
  [a, b] = await Promise.all([makeClub("Club A"), makeClub("Club B")]);
  classB = (await b.admin.call("POST", "/classes", b.classBody())).body.id;
  sessionB = (await b.admin.call("GET", "/sessions?from=2027-01-04&to=2027-01-04")).body[0].id;
  planB = (await b.coach.call("POST", "/plans", plan)).body.id;
});
afterAll(cleanup);

// Todas las rutas de la API con los identificadores del club B.
const routes = (): [string, string, unknown?][] => [
  ["PATCH", "", { name: "X" }],
  ["GET", "/levels"],
  ["POST", "/levels", { name: "X" }],
  ["PUT", "/levels/order", { ids: [b.level.id] }],
  ["PATCH", `/levels/${b.level.id}`, { name: "X" }],
  ["DELETE", `/levels/${b.level.id}`],
  ["POST", `/levels/${b.level.id}/skills`, { name: "X" }],
  ["PATCH", `/levels/skills/${randomUUID()}`, { name: "X" }],
  ["DELETE", `/levels/skills/${randomUUID()}`],
  ["GET", "/members"],
  ["POST", "/members", { fullName: "X", role: "swimmer" }],
  ["PATCH", `/members/${b.swimmer.id}`, { fullName: "X" }],
  ["DELETE", `/members/${b.swimmer.id}`],
  ["POST", `/members/${b.swimmer.id}/account`, { email: "x@test.example" }],
  ["POST", `/members/${b.swimmer.id}/level`, { levelId: b.level.id }],
  ["GET", `/members/${b.swimmer.id}/progress`],
  [
    "POST",
    `/members/${b.swimmer.id}/time-trials`,
    { stroke: "freestyle", distanceM: 100, poolLengthM: 50, timeMs: 60_000, swumOn: "2026-12-01" },
  ],
  ["DELETE", `/members/${b.swimmer.id}/time-trials/${randomUUID()}`],
  ["PUT", `/members/${b.swimmer.id}/skills/${randomUUID()}`, { achieved: true }],
  ["GET", "/pools"],
  ["POST", "/pools", { name: "X", lengthM: 25, opensAt: "08:00", closesAt: "20:00", laneCount: 1 }],
  ["PUT", `/pools/${b.pool.id}`, { name: "X", lengthM: 25, opensAt: "07:00", closesAt: "22:00", laneCount: 4 }],
  ["DELETE", `/pools/${b.pool.id}`],
  ["GET", "/classes"],
  ["POST", "/classes", b.classBody({ weekdays: [2] })],
  ["PUT", `/classes/${classB}`, b.classBody({ name: "X" })],
  ["POST", `/classes/${classB}/end`],
  ["DELETE", `/classes/${classB}`],
  ["GET", `/classes/${classB}/enrollments`],
  ["POST", `/classes/${classB}/enrollments`, { memberId: b.swimmer.id }],
  ["DELETE", `/classes/${classB}/enrollments/${b.swimmer.id}`],
  ["GET", "/sessions?from=2027-01-04&to=2027-01-04"],
  ["POST", `/sessions/${sessionB}/cancel`],
  ["POST", `/sessions/${sessionB}/restore`],
  ["GET", `/sessions/${sessionB}/attendance`],
  ["PUT", `/sessions/${sessionB}/attendance`, { entries: [{ memberId: b.swimmer.id, status: "absent" }] }],
  ["GET", "/plans"],
  ["POST", "/plans", plan],
  ["PUT", `/plans/${planB}`, { ...plan, name: "X" }],
  ["PATCH", `/plans/${planB}`, { archived: true }],
  ["DELETE", `/plans/${planB}/assignments/${b.swimmer.id}`],
  ["DELETE", `/plans/${planB}`],
  ["POST", `/plans/${planB}/assignments`, { memberIds: [b.swimmer.id], startsOn: "2026-12-01" }],
  ["GET", "/reports/lane-usage?from=2027-01-04&to=2027-01-04"],
];

describe("aislamiento entre clubs", () => {
  it("sin sesión, todo responde 401", async () => {
    for (const [method, path, body] of routes()) {
      const res = await caller(null)(method, `/clubs/${b.id}${path}`, body);
      expect([method, path, res.status]).toEqual([method, path, 401]);
    }
  });

  it("la administradora de A no entra en ninguna ruta de B", async () => {
    for (const [method, path, body] of routes()) {
      const res = await a.admin.raw(method, `/clubs/${b.id}${path}`, body);
      expect([method, path, res.status]).toEqual([method, path, 404]);
    }
  });

  it("los identificadores de B no sirven a través de la ruta de A", async () => {
    for (const [method, path, body] of routes()) {
      if (!/[0-9a-f]{8}-/.test(path + JSON.stringify(body ?? ""))) continue;
      const res = await a.admin.call(method, path, body);
      if (method === "GET" && path.endsWith("/enrollments")) expect(res.body).toEqual([]);
      else expect([method, path, res.status >= 400 && res.status < 500]).toEqual([method, path, true]);
    }
    // Y el club B sigue como estaba.
    const people = (await b.admin.call("GET", "/members")).body as { fullName: string }[];
    expect(people).toHaveLength(3);
    for (const path of ["/members", "/pools", "/classes", "/levels", "/plans"]) {
      expect(JSON.stringify((await b.admin.call("GET", path)).body)).not.toContain('"X"');
    }
    for (const path of ["/classes", "/levels", "/plans"]) {
      expect((await b.admin.call("GET", path)).body).toHaveLength(1);
    }
    expect((await b.admin.call("GET", "/plans")).body[0].archived).toBe(false);
  });

  it("no mezcla pistas, entrenador o nivel de otro club en una clase", async () => {
    for (const over of [{ laneIds: [b.pool.lanes[0].id] }, { coachId: b.coach.id }, { levelId: b.level.id }]) {
      const res = await a.admin.call("POST", "/classes", a.classBody({ weekdays: [4], ...over }));
      expect([Object.keys(over), res.status >= 400 && res.status < 500]).toEqual([Object.keys(over), true]);
    }
  });
});

describe("roles", () => {
  it("un nadador solo ve su propio progreso y no gestiona nada", async () => {
    const otherId = await b.addMember("swimmer", "Otro nadador");
    expect((await b.swimmer.call("GET", `/members/${b.swimmer.id}/progress`)).status).toBe(200);
    expect((await b.swimmer.call("GET", `/members/${otherId}/progress`)).status).toBe(404);
    for (const path of ["/members", "/classes", "/plans", `/sessions/${sessionB}/attendance`]) {
      expect([path, (await b.swimmer.call("GET", path)).status]).toEqual([path, 403]);
    }
  });

  it("un nadador solo recibe en la agenda las clases donde está inscrito", async () => {
    const range = "/sessions?from=2027-01-01&to=2027-01-31";
    expect((await b.swimmer.call("GET", range)).body).toEqual([]);
    await b.admin.call("POST", `/classes/${classB}/enrollments`, { memberId: b.swimmer.id });
    expect((await b.swimmer.call("GET", range)).body).toHaveLength(4);
  });

  it("un entrenador no administra el club", async () => {
    const attempts: [string, string, unknown?][] = [
      ["POST", "/members", { fullName: "X", role: "admin" }],
      ["PATCH", `/members/${b.coach.id}`, { active: false }],
      ["POST", "/pools", { name: "X", lengthM: 25, opensAt: "08:00", closesAt: "20:00", laneCount: 1 }],
      ["POST", "/classes", b.classBody({ weekdays: [2] })],
      ["PATCH", "", { name: "X" }],
      ["PUT", "/levels/order", { ids: [b.level.id] }],
      ["PATCH", `/levels/${b.level.id}`, { name: "X" }],
      ["DELETE", `/levels/${b.level.id}`],
      ["PATCH", `/levels/skills/${randomUUID()}`, { name: "X" }],
      ["DELETE", `/members/${b.swimmer.id}`],
      ["PUT", `/pools/${b.pool.id}`, { name: "X", lengthM: 25, opensAt: "07:00", closesAt: "22:00", laneCount: 4 }],
      ["DELETE", `/pools/${b.pool.id}`],
      ["PUT", `/classes/${classB}`, b.classBody()],
      ["POST", `/classes/${classB}/end`],
      ["DELETE", `/classes/${classB}`],
      ["POST", `/classes/${classB}/enrollments`, { memberId: b.swimmer.id }],
      ["POST", `/sessions/${sessionB}/cancel`],
      ["GET", "/reports/lane-usage?from=2027-01-04&to=2027-01-04"],
    ];
    for (const [method, path, body] of attempts) {
      expect([path, (await b.coach.call(method, path, body)).status]).toEqual([path, 403]);
    }
  });

  it("desactivar a una persona le corta el acceso al momento", async () => {
    const { swimmer } = a;
    expect((await swimmer.call("GET", "/pools")).status).toBe(200);
    await a.admin.call("PATCH", `/members/${swimmer.id}`, { active: false });
    expect((await swimmer.call("GET", "/pools")).status).toBe(404);
  });
});

describe("protección CSRF", () => {
  it("rechaza un formulario enviado desde otro sitio", async () => {
    const res = await app.request(`http://localhost:3000/api/clubs/${b.id}/sessions/${sessionB}/cancel`, {
      method: "POST",
      headers: {
        cookie: b.admin.cookie,
        origin: "https://otro-sitio.example",
        "content-type": "application/x-www-form-urlencoded",
      },
      body: "",
    });
    expect(res.status).toBe(403);
  });
});

describe("Data API de Amplify", () => {
  it("no entrega ninguna tabla al navegador, ni con sesión iniciada", async () => {
    const { createClient } = await import("@aws-amplifygen3/backend-client-js");
    const base = process.env.AMPLIFY_BACKEND_URL!;
    const apikey = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY!;
    const jwt = (await (
      await fetch(`${base}/auth/token`, { headers: { apikey, cookie: b.admin.cookie, origin: "http://localhost:3000" } })
    ).json()) as { token: string };
    expect(jwt.token).toMatch(/^ey/);
    for (const table of ["clubs", "members", "attendance", "time_trials", "class_sessions"]) {
      const client = createClient(base, apikey, {
        global: { headers: { Authorization: `Bearer ${jwt.token}` } },
      });
      const { data, error } = await client.from(table).select("*");
      expect([table, data ?? [], Boolean(error)]).toEqual([table, [], true]);
    }
  });
});
