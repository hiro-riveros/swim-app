"use client";

import { Plus, X } from "lucide-react";
import { useState } from "react";
import { Field, LevelTag, Loaded, PageHeader } from "@/components/common";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ask, clubApi } from "@/lib/api";
import { dayIn, list, meters } from "@/lib/format";
import { useLevels, useMembers, usePlans } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { planInput } from "@/shared/schemas";

type Plan = NonNullable<ReturnType<typeof usePlans>["data"]>[number];

export default function PlansPage() {
  const plans = usePlans();
  const levels = useLevels().data;
  return (
    <>
      <PageHeader title="Planes de entrenamiento" note="Cada nadador sigue un plan a la vez">
        <NewPlan />
      </PageHeader>
      <Loaded query={plans} empty="Todavía no hay planes. Crea el primero con «Nuevo plan».">
        {(rows) => (
          <ul className="grid items-start gap-4 lg:grid-cols-2">
            {rows.map((p) => (
              <li key={p.id} className="rounded-xl border bg-card p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-2xl leading-tight">{p.name}</h2>
                    <LevelTag level={p.levelName ?? "Todos"} levels={levels} />
                  </div>
                  <AssignPlan plan={p} />
                </div>
                {p.goal && <p className="mt-3">{p.goal}</p>}
                <p className="mt-1 text-sm text-muted-foreground">
                  {p.weeks} {p.weeks === 1 ? "semana" : "semanas"}, {p.workouts.length} entrenamientos,{" "}
                  {meters(p.workouts.reduce((sum, w) => sum + w.distanceM, 0))} en total
                </p>
                <p className="mt-3 text-sm">
                  {p.assigned.length ? `Lo siguen: ${list(p.assigned.map((a) => a.fullName))}` : "Nadie lo sigue todavía."}
                </p>
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm font-medium text-primary">Ver entrenamientos</summary>
                  <ul className="mt-2 divide-y">
                    {p.workouts.map((w) => (
                      <li key={w.id} className="py-2">
                        <span className="text-sm text-muted-foreground">
                          Semana {w.week}, día {w.day}
                        </span>
                        <span className="block">
                          {w.title}, {meters(w.distanceM)}
                        </span>
                        {w.description && <span className="block text-sm text-muted-foreground">{w.description}</span>}
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </>
  );
}

function AssignPlan({ plan }: { plan: Plan }) {
  const { clubId, timezone } = useSession();
  const swimmers = (useMembers("swimmer").data ?? []).filter((m) => m.active);
  const assigned = new Set(plan.assigned.map((a) => a.memberId));
  const candidates = swimmers
    .filter((m) => !assigned.has(m.id))
    .sort((a, b) => Number(b.levelId === plan.levelId) - Number(a.levelId === plan.levelId));
  return (
    <FormDialog
      trigger={
        <Button variant="outline" size="lg">
          Asignar
        </Button>
      }
      title={`Asignar «${plan.name}»`}
      description="Si alguien ya sigue otro plan, este lo reemplaza desde la fecha de inicio."
      submit="Asignar plan"
      success="Plan asignado"
      onSubmit={(form) => {
        const memberIds = form.getAll("memberIds").map(String);
        if (memberIds.length === 0) return Promise.reject(new Error("Elige al menos un nadador"));
        return ask(
          clubApi.plans[":id"].assignments.$post({
            param: { clubId, id: plan.id },
            json: { memberIds, startsOn: String(form.get("startsOn")) },
          }),
        );
      }}
    >
      <Field label="Empieza el" className="max-w-48">
        {(id) => <Input id={id} name="startsOn" type="date" defaultValue={dayIn(new Date(), timezone)} required />}
      </Field>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Nadadores</legend>
        <ul className="max-h-72 overflow-y-auto rounded-lg border px-3 py-1">
          {candidates.map((m) => (
            <li key={m.id}>
              <label className="flex min-h-10 items-center gap-3">
                <input type="checkbox" name="memberIds" value={m.id} className="size-4 accent-primary" />
                <span className="flex-1">{m.fullName}</span>
                <span className="text-sm text-muted-foreground">{m.levelName ?? "Sin nivel"}</span>
              </label>
            </li>
          ))}
          {candidates.length === 0 && <li className="py-3 text-muted-foreground">Todos los nadadores ya lo siguen.</li>}
        </ul>
      </fieldset>
    </FormDialog>
  );
}

const emptyRow = (key: number, week = 1, day = 1) => ({ key, week, day });

function NewPlan() {
  const { clubId } = useSession();
  const levels = useLevels().data ?? [];
  const [rows, setRows] = useState([emptyRow(0)]);
  const addRow = () =>
    setRows((all) => {
      const last = all.at(-1);
      // Propone el siguiente entrenamiento: dos días después o la semana siguiente.
      const next = !last ? [1, 1] : last.day + 2 <= 5 ? [last.week, last.day + 2] : [last.week + 1, 1];
      return [...all, emptyRow((last?.key ?? 0) + 1, next[0], next[1])];
    });

  return (
    <FormDialog
      trigger={<Button size="lg">Nuevo plan</Button>}
      title="Nuevo plan"
      submit="Crear plan"
      success="Plan creado"
      onSubmit={async (form) => {
        const parsed = planInput.safeParse({
          name: form.get("name"),
          levelId: form.get("levelId") || null,
          goal: form.get("goal") || null,
          workouts: rows.map(({ key }) => ({
            week: Number(form.get(`week-${key}`)),
            day: Number(form.get(`day-${key}`)),
            title: form.get(`title-${key}`),
            distanceM: Number(form.get(`distance-${key}`)),
            description: form.get(`description-${key}`) || null,
          })),
        });
        if (!parsed.success) throw new Error(parsed.error.issues[0].message);
        await ask(clubApi.plans.$post({ param: { clubId }, json: parsed.data }));
        setRows([emptyRow(0)]);
      }}
    >
      <Field label="Nombre">{(id) => <Input id={id} name="name" required maxLength={120} placeholder="Base de resistencia" />}</Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nivel">
          {(id) => (
            <NativeSelect id={id} name="levelId" className="w-full">
              <option value="">Todos los niveles</option>
              {levels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field label="Objetivo">{(id) => <Input id={id} name="goal" maxLength={500} placeholder="400 m continuos" />}</Field>
      </div>
      <fieldset className="grid gap-3">
        <legend className="mb-2 text-sm font-medium">Entrenamientos</legend>
        {rows.map((row, i) => (
          <div key={row.key} className="grid grid-cols-[4.5rem_4.5rem_1fr_auto] items-end gap-2 rounded-lg border p-3">
            <Field label="Semana">
              {(id) => <Input id={id} name={`week-${row.key}`} type="number" min={1} max={52} defaultValue={row.week} required />}
            </Field>
            <Field label="Día">
              {(id) => <Input id={id} name={`day-${row.key}`} type="number" min={1} max={7} defaultValue={row.day} required />}
            </Field>
            <Field label="Metros">
              {(id) => <Input id={id} name={`distance-${row.key}`} type="number" min={0} max={20000} step="any" required />}
            </Field>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Quitar entrenamiento ${i + 1}`}
              disabled={rows.length === 1}
              onClick={() => setRows((all) => all.filter((r) => r.key !== row.key))}
            >
              <X />
            </Button>
            <Field label="Título" className="col-span-4">
              {(id) => <Input id={id} name={`title-${row.key}`} required maxLength={120} placeholder="Técnica de crol" />}
            </Field>
            <Field label="Detalle" className="col-span-4">
              {(id) => <Input id={id} name={`description-${row.key}`} maxLength={1000} placeholder="4 × 100 m con tabla, 20 s de pausa" />}
            </Field>
          </div>
        ))}
        <Button type="button" variant="outline" className="justify-self-start" onClick={addRow}>
          <Plus /> Añadir entrenamiento
        </Button>
      </fieldset>
    </FormDialog>
  );
}
