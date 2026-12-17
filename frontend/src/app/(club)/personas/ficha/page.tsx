"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { toast } from "sonner";
import { Field, Loaded, PageHeader, Panel } from "@/components/common";
import { FormDialog } from "@/components/form-dialog";
import { eventName, PlanPanel, SkillsPanel, Summary, TimesPanel, type Trial, WeeklyMeters } from "@/components/progress-view";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { api, ask } from "@/lib/api";
import { dayIn, parseSwimTime, shortDay, STROKE_LABEL, swimTime } from "@/lib/format";
import { useLevels, usePools, useProgress } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { type Stroke, STROKES, timeTrialInput } from "@/lib/schemas";

// El id va en la consulta: la web son archivos estáticos, sin rutas por persona.
export default function SwimmerPage() {
  return (
    <Suspense>
      <Swimmer />
    </Suspense>
  );
}

function Swimmer() {
  const memberId = useSearchParams().get("id") ?? "";
  const { clubId } = useSession();
  const query = useProgress(memberId);
  const queryClient = useQueryClient();
  const toggleSkill = useMutation({
    mutationFn: ({ skillId, achieved }: { skillId: string; achieved: boolean }) =>
      ask(api.PUT("/api/clubs/{clubId}/members/{memberId}/skills/{skillId}", { params: { path: { clubId, memberId, skillId } }, body: { achieved } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["club", clubId, "progress", memberId] }),
  });

  return (
    <Loaded query={query}>
      {(progress) => (
        <>
          <PageHeader title={progress.member.fullName}>
            <ChangeLevel memberId={memberId} current={progress.member.levelId} />
            <NewTrial memberId={memberId} />
          </PageHeader>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="lg:col-span-2">
              <Summary progress={progress} />
            </div>
            <TimesPanel trials={progress.trials} action={(trial) => <DeleteTrial memberId={memberId} trial={trial} />} />
            <div className="grid content-start gap-4">
              <WeeklyMeters weekly={progress.weekly} />
              <PlanPanel plan={progress.plan} />
            </div>
            <SkillsPanel progress={progress} onToggle={(skillId, achieved) => toggleSkill.mutate({ skillId, achieved })} />
            <Panel title="Notas del equipo técnico" note="Quien nada no ve estas notas">
              {progress.notes.length === 0 ? (
                <p className="text-muted-foreground">Sin notas. Se escriben al pasar lista.</p>
              ) : (
                <ul className="divide-y">
                  {progress.notes.map((n, i) => (
                    <li key={i} className="py-2">
                      <p>{n.notes}</p>
                      <p className="text-sm text-muted-foreground">
                        {shortDay(n.date)}
                        {n.author && `, ${n.author}`}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </>
      )}
    </Loaded>
  );
}

function DeleteTrial({ memberId, trial }: { memberId: string; trial: Trial }) {
  const { clubId } = useSession();
  const time = swimTime(trial.timeMs);
  return (
    <FormDialog
      trigger={
        <Button variant="ghost" size="icon-sm" aria-label={`Eliminar el tiempo ${time} del ${shortDay(trial.swumOn)}`}>
          <Trash2 />
        </Button>
      }
      title={`¿Eliminar el tiempo ${time}?`}
      description={`${eventName(trial)}, del ${shortDay(trial.swumOn)}. Si está mal anotado, elimínalo y anótalo de nuevo. No se puede deshacer.`}
      submit="Eliminar tiempo"
      success="Tiempo eliminado"
      destructive
      onSubmit={() =>
        ask(api.DELETE("/api/clubs/{clubId}/members/{memberId}/time-trials/{id}", { params: { path: { clubId, memberId, id: trial.id } } }))
      }
    />
  );
}

function ChangeLevel({ memberId, current }: { memberId: string; current: string | null }) {
  const { clubId } = useSession();
  const levels = useLevels().data ?? [];
  const next = levels[levels.findIndex((l) => l.id === current) + 1] ?? levels[0];
  return (
    <FormDialog
      trigger={
        <Button variant="outline" size="lg">
          Cambiar de nivel
        </Button>
      }
      title="Cambiar de nivel"
      description="El cambio queda en su historial. Sus clases y su plan no cambian solos."
      submit="Guardar nivel"
      success="Nivel actualizado"
      onSubmit={(form) =>
        ask(api.POST("/api/clubs/{clubId}/members/{id}/level", { params: { path: { clubId, id: memberId } }, body: { levelId: String(form.get("levelId")) } }))
      }
    >
      <Field label="Nivel nuevo">
        {(id) => (
          <NativeSelect id={id} name="levelId" className="w-full" defaultValue={next?.id}>
            {levels
              .filter((l) => l.id !== current)
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
          </NativeSelect>
        )}
      </Field>
    </FormDialog>
  );
}

function NewTrial({ memberId }: { memberId: string }) {
  const { clubId, timezone } = useSession();
  const pools = usePools().data ?? [];
  const lengths = [...new Set([25, 50, ...pools.map((p) => p.lengthM)])].sort((a, b) => a - b);
  return (
    <FormDialog
      trigger={<Button size="lg">Anotar tiempo</Button>}
      title="Anotar tiempo"
      submit="Guardar tiempo"
      success="Tiempo guardado"
      onSubmit={async (form) => {
        const timeMs = parseSwimTime(String(form.get("time")));
        if (timeMs === null) throw new Error("Escribe el tiempo como 1:05,32 o 58,40");
        const parsed = timeTrialInput.safeParse({
          stroke: form.get("stroke"),
          distanceM: Number(form.get("distanceM")),
          poolLengthM: Number(form.get("poolLengthM")),
          swumOn: form.get("swumOn"),
          timeMs,
        });
        if (!parsed.success) throw new Error(parsed.error.issues[0].message);
        await ask(api.POST("/api/clubs/{clubId}/members/{memberId}/time-trials", { params: { path: { clubId, memberId } }, body: parsed.data }));
        toast.dismiss();
      }}
    >
      <div className="grid grid-cols-2 gap-4">
        <Field label="Estilo">
          {(id) => (
            <NativeSelect id={id} name="stroke" className="w-full">
              {STROKES.map((s: Stroke) => (
                <option key={s} value={s}>
                  {STROKE_LABEL[s]}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field label="Distancia">
          {(id) => (
            <NativeSelect id={id} name="distanceM" className="w-full" defaultValue="100">
              {[25, 50, 100, 200, 400, 800, 1500].map((d) => (
                <option key={d} value={d}>
                  {d} m
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field label="Largo de la piscina">
          {(id) => (
            <NativeSelect id={id} name="poolLengthM" className="w-full">
              {lengths.map((l) => (
                <option key={l} value={l}>
                  {l} m
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field label="Fecha">
          {(id) => <Input id={id} name="swumOn" type="date" defaultValue={dayIn(new Date(), timezone)} required />}
        </Field>
      </div>
      <Field label="Tiempo" hint="Minutos, segundos y centésimas: 1:05,32">
        {(id) => <Input id={id} name="time" required placeholder="1:05,32" className="h-12 text-lg" autoComplete="off" />}
      </Field>
    </FormDialog>
  );
}
