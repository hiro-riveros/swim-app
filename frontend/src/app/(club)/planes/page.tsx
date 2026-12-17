"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Empty, Field, LevelTag, Loaded, PageHeader } from "@/components/common";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { api, ask } from "@/lib/api";
import { dayIn, meters } from "@/lib/format";
import { useLevels, useMembers, usePlans } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { planInput } from "@/lib/schemas";

type Plan = NonNullable<ReturnType<typeof usePlans>["data"]>[number];

export default function PlansPage() {
  const { clubId } = useSession();
  const plans = usePlans();
  return (
    <>
      <PageHeader title="Planes de entrenamiento" note="Cada nadador sigue un plan a la vez">
        <FormDialog
          trigger={<Button size="lg">Nuevo plan</Button>}
          title="Nuevo plan"
          submit="Crear plan"
          success="Plan creado"
          onSubmit={(form) => ask(api.POST("/api/clubs/{clubId}/plans", { params: { path: { clubId } }, body: readPlan(form) }))}
        >
          <PlanFields />
        </FormDialog>
      </PageHeader>
      <Loaded query={plans} empty="Todavía no hay planes. Crea el primero con «Nuevo plan».">
        {(rows) => {
          const current = rows.filter((p) => !p.archived);
          const archived = rows.filter((p) => p.archived);
          return (
            <>
              {current.length > 0 ? <PlanList plans={current} /> : <Empty>No hay planes en uso. Crea uno con «Nuevo plan».</Empty>}
              {archived.length > 0 && (
                <details className="mt-8">
                  <summary className="mb-3 cursor-pointer text-lg font-medium">Planes archivados ({archived.length})</summary>
                  <PlanList plans={archived} />
                </details>
              )}
            </>
          );
        }}
      </Loaded>
    </>
  );
}

function PlanList({ plans }: { plans: Plan[] }) {
  const levels = useLevels().data;
  return (
    <ul className="grid items-start gap-4 lg:grid-cols-2">
      {plans.map((p) => (
        <li key={p.id} className="rounded-xl border bg-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-2xl leading-tight">{p.name}</h2>
              <LevelTag level={p.levelName ?? "Todos"} levels={levels} />
            </div>
            {p.archived ? (
              <RestorePlan plan={p} />
            ) : (
              <div className="flex gap-2">
                <AssignPlan plan={p} />
                <EditPlan plan={p} />
              </div>
            )}
          </div>
          {p.goal && <p className="mt-3">{p.goal}</p>}
          <p className="mt-1 text-sm text-muted-foreground">
            {p.weeks} {p.weeks === 1 ? "semana" : "semanas"}, {p.workouts.length}{" "}
            {p.workouts.length === 1 ? "entrenamiento" : "entrenamientos"},{" "}
            {meters(p.workouts.reduce((sum, w) => sum + w.distanceM, 0))} en total
          </p>
          {!p.archived && <Followers plan={p} />}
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
  );
}

function Followers({ plan }: { plan: Plan }) {
  const { clubId } = useSession();
  if (plan.assigned.length === 0) return <p className="mt-3 text-sm">Nadie lo sigue todavía.</p>;
  return (
    <div className="mt-3">
      <p className="text-sm">Lo siguen:</p>
      <ul className="mt-1.5 flex flex-wrap gap-1.5">
        {plan.assigned.map((a) => (
          <li key={a.memberId} className="flex items-center rounded-lg border pl-2.5 text-sm">
            {a.fullName}
            <FormDialog
              trigger={
                <Button variant="ghost" size="icon-sm" aria-label={`Quitar el plan a ${a.fullName}`}>
                  <X />
                </Button>
              }
              title={`¿Quitar el plan a ${a.fullName}?`}
              description="Deja de seguirlo desde hoy. Lo que ya entrenó se conserva."
              submit="Quitar plan"
              success="Plan quitado"
              destructive
              onSubmit={() =>
                ask(
                  api.DELETE("/api/clubs/{clubId}/plans/{id}/assignments/{memberId}", { params: { path: { clubId, id: plan.id, memberId: a.memberId } } }),
                )
              }
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function EditPlan({ plan }: { plan: Plan }) {
  const { clubId } = useSession();
  const param = { clubId, id: plan.id };
  const hasHistory = plan.workouts.some((w) => w.doneBy > 0);
  const followers = plan.assigned.length;
  const leaves = followers === 1 ? "Su nadador se queda sin plan. " : followers ? `Sus ${followers} nadadores se quedan sin plan. ` : "";
  return (
    <FormDialog
      trigger={
        <Button variant="outline" size="lg" aria-label={`Editar ${plan.name}`}>
          Editar
        </Button>
      }
      title={`Editar «${plan.name}»`}
      description="Quienes lo siguen ven los cambios al momento. Un entrenamiento ya hecho se puede corregir, pero no quitar."
      submit="Guardar cambios"
      success="Plan guardado"
      onSubmit={(form) => ask(api.PUT("/api/clubs/{clubId}/plans/{id}", { params: { path: param }, body: readPlan(form) }))}
      footer={(close) =>
        hasHistory ? (
          <FormDialog
            trigger={<Button variant="destructive">Archivar plan</Button>}
            title={`¿Archivar «${plan.name}»?`}
            description={`${leaves}Se conserva lo que cada uno entrenó, y puedes recuperar el plan más adelante.`}
            submit="Archivar plan"
            success="Plan archivado"
            destructive
            onSubmit={async () => {
              await ask(api.PATCH("/api/clubs/{clubId}/plans/{id}", { params: { path: param }, body: { archived: true } }));
              close();
            }}
          />
        ) : (
          <FormDialog
            trigger={<Button variant="destructive">Eliminar plan</Button>}
            title={`¿Eliminar «${plan.name}»?`}
            description={`${leaves}No se puede deshacer.`}
            submit="Eliminar plan"
            success="Plan eliminado"
            destructive
            onSubmit={async () => {
              await ask(api.DELETE("/api/clubs/{clubId}/plans/{id}", { params: { path: param } }));
              close();
            }}
          />
        )
      }
    >
      <PlanFields plan={plan} />
    </FormDialog>
  );
}

function RestorePlan({ plan }: { plan: Plan }) {
  const { clubId } = useSession();
  const queryClient = useQueryClient();
  const restore = useMutation({
    mutationFn: () => ask(api.PATCH("/api/clubs/{clubId}/plans/{id}", { params: { path: { clubId, id: plan.id } }, body: { archived: false } })),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["club", clubId, "plans"] });
      toast.success("Plan recuperado. Ya puedes asignarlo.");
    },
  });
  return (
    <Button
      variant="outline"
      size="lg"
      aria-label={`Recuperar ${plan.name}`}
      disabled={restore.isPending}
      onClick={() => restore.mutate()}
    >
      Recuperar
    </Button>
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
          api.POST("/api/clubs/{clubId}/plans/{id}/assignments", { params: { path: { clubId, id: plan.id } }, body: { memberIds, startsOn: String(form.get("startsOn")) } }),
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

type Row = { key: number; week: number; day: number; workout?: Plan["workouts"][number] };

/** Lee el plan del formulario. Cada fila lleva su clave en un campo oculto. */
function readPlan(form: FormData) {
  const parsed = planInput.safeParse({
    name: form.get("name"),
    levelId: form.get("levelId") || null,
    goal: form.get("goal") || null,
    workouts: form.getAll("row").map((key) => ({
      id: form.get(`id-${key}`) ?? undefined,
      week: Number(form.get(`week-${key}`)),
      day: Number(form.get(`day-${key}`)),
      title: form.get(`title-${key}`),
      distanceM: Number(form.get(`distance-${key}`)),
      description: form.get(`description-${key}`) || null,
    })),
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  return parsed.data;
}

function PlanFields({ plan }: { plan?: Plan }) {
  const levels = useLevels().data ?? [];
  const [rows, setRows] = useState<Row[]>(
    () => plan?.workouts.map((workout, key) => ({ key, week: workout.week, day: workout.day, workout })) ?? [{ key: 0, week: 1, day: 1 }],
  );
  const addRow = () =>
    setRows((all) => {
      const last = all.at(-1);
      // Propone el siguiente entrenamiento: dos días después o la semana siguiente.
      const [week, day] = !last ? [1, 1] : last.day + 2 <= 5 ? [last.week, last.day + 2] : [last.week + 1, 1];
      return [...all, { key: (last?.key ?? 0) + 1, week, day }];
    });

  return (
    <>
      <Field label="Nombre">
        {(id) => <Input id={id} name="name" defaultValue={plan?.name} required maxLength={120} placeholder="Base de resistencia" />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nivel">
          {(id) => (
            <NativeSelect id={id} name="levelId" className="w-full" defaultValue={plan?.levelId ?? ""}>
              <option value="">Todos los niveles</option>
              {levels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field label="Objetivo">
          {(id) => <Input id={id} name="goal" defaultValue={plan?.goal ?? ""} maxLength={500} placeholder="400 m continuos" />}
        </Field>
      </div>
      <fieldset className="grid gap-3">
        <legend className="mb-2 text-sm font-medium">Entrenamientos</legend>
        {rows.map(({ key, week, day, workout }, i) => (
          <div key={key} className="grid grid-cols-[4.5rem_4.5rem_1fr_auto] items-end gap-2 rounded-lg border p-3">
            <input type="hidden" name="row" value={key} />
            {workout && <input type="hidden" name={`id-${key}`} value={workout.id} />}
            <Field label="Semana">
              {(id) => <Input id={id} name={`week-${key}`} type="number" min={1} max={52} defaultValue={week} required />}
            </Field>
            <Field label="Día">
              {(id) => <Input id={id} name={`day-${key}`} type="number" min={1} max={7} defaultValue={day} required />}
            </Field>
            <Field label="Metros">
              {(id) => (
                <Input
                  id={id}
                  name={`distance-${key}`}
                  type="number"
                  min={0}
                  max={20000}
                  step="any"
                  defaultValue={workout?.distanceM}
                  required
                />
              )}
            </Field>
            {workout && workout.doneBy > 0 ? (
              <p className="self-end pb-2 text-sm whitespace-nowrap text-ok">Hecho por {workout.doneBy}</p>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Quitar entrenamiento ${i + 1}`}
                disabled={rows.length === 1}
                onClick={() => setRows((all) => all.filter((r) => r.key !== key))}
              >
                <X />
              </Button>
            )}
            <Field label="Título" className="col-span-4">
              {(id) => (
                <Input id={id} name={`title-${key}`} defaultValue={workout?.title} required maxLength={120} placeholder="Técnica de crol" />
              )}
            </Field>
            <Field label="Detalle" className="col-span-4">
              {(id) => (
                <Input
                  id={id}
                  name={`description-${key}`}
                  defaultValue={workout?.description ?? ""}
                  maxLength={1000}
                  placeholder="4 × 100 m con tabla, 20 s de pausa"
                />
              )}
            </Field>
          </div>
        ))}
        <Button type="button" variant="outline" className="justify-self-start" onClick={addRow}>
          <Plus /> Añadir entrenamiento
        </Button>
      </fieldset>
    </>
  );
}
