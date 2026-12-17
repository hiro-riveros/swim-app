"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/common";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { api, ask } from "@/lib/api";
import { addDays, dayIn, WEEKDAYS } from "@/lib/format";
import { type SwimClass, useLevels, useMembers, usePools } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { classInput } from "@/lib/schemas";

export function NewClassDialog() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="lg">Nueva clase</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-2xl">Nueva clase</DialogTitle>
          <DialogDescription>
            Se reservan las pistas todas las semanas entre las dos fechas. Si algún día choca con otra clase, te diremos
            con cuál y no se guardará nada.
          </DialogDescription>
        </DialogHeader>
        <ClassForm onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** Editar una clase. Terminarla o eliminarla queda aparte, al pie. */
export function EditClassDialog({ swimClass }: { swimClass: SwimClass }) {
  const [open, setOpen] = useState(false);
  const { clubId } = useSession();
  const close = () => setOpen(false);
  const args = { params: { path: { clubId, id: swimClass.id } } };
  const { name, hasHistory, finished } = swimClass;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="lg" aria-label={`Editar ${name}`}>
          Editar
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-2xl">Editar {name}</DialogTitle>
          <DialogDescription>
            Los cambios valen para las sesiones que aún no empiezan. Las anteriores y sus listas no se tocan.
          </DialogDescription>
        </DialogHeader>
        <ClassForm swimClass={swimClass} onDone={close} />
        {!hasHistory ? (
          <div className="border-t pt-4">
            <FormDialog
              trigger={<Button variant="destructive">Eliminar clase</Button>}
              title={`¿Eliminar ${name}?`}
              description="Se borran la clase, sus inscripciones y sus sesiones. No se puede deshacer."
              submit="Eliminar clase"
              success="Clase eliminada"
              destructive
              onSubmit={async () => {
                await ask(api.DELETE("/api/clubs/{clubId}/classes/{id}", args));
                close();
              }}
            />
          </div>
        ) : (
          !finished && (
            <div className="border-t pt-4">
              <FormDialog
                trigger={<Button variant="destructive">Terminar clase</Button>}
                title={`¿Terminar ${name}?`}
                description="Se quitan las sesiones que faltan y sus pistas quedan libres. Las listas y los metros ya guardados se conservan."
                submit="Terminar clase"
                success="Clase terminada"
                destructive
                onSubmit={async () => {
                  await ask(api.POST("/api/clubs/{clubId}/classes/{id}/end", args));
                  close();
                }}
              />
            </div>
          )
        )}
      </DialogContent>
    </Dialog>
  );
}

const toggle = <T,>(items: T[], item: T) => (items.includes(item) ? items.filter((i) => i !== item) : [...items, item]);

function ClassForm({ swimClass: initial, onDone }: { swimClass?: SwimClass; onDone: () => void }) {
  const { clubId, timezone } = useSession();
  const queryClient = useQueryClient();
  const pools = usePools().data ?? [];
  const levels = useLevels().data ?? [];
  const coaches = (useMembers("coach").data ?? []).filter((m) => m.active);
  const [poolId, setPoolId] = useState(initial?.poolId ?? "");
  const [laneIds, setLaneIds] = useState<string[]>(initial?.laneIds ?? []);
  const [weekdays, setWeekdays] = useState<number[]>(initial?.weekdays ?? []);
  const [error, setError] = useState<string | null>(null);
  const pool = pools.find((p) => p.id === poolId) ?? pools[0];
  const today = dayIn(new Date(), timezone);

  const started = initial !== undefined && initial.startsOn <= today;
  // Si su entrenador ya no está activo, hay que elegir otro a propósito.
  const coachId = initial && (coaches.find((c) => c.id === initial.coachId)?.id ?? "");

  const save = useMutation({
    mutationFn: (body: ReturnType<typeof classInput.parse>) =>
      initial
        ? ask(api.PUT("/api/clubs/{clubId}/classes/{id}", { params: { path: { clubId, id: initial.id } }, body }))
        : ask(api.POST("/api/clubs/{clubId}/classes", { params: { path: { clubId } }, body })),
    onSuccess: ({ sessions }) => {
      queryClient.invalidateQueries({ queryKey: ["club", clubId] });
      const total = `${sessions} ${sessions === 1 ? "sesión" : "sesiones"}`;
      toast.success(initial ? `Clase guardada. Quedan ${total} por delante.` : `Clase creada con ${total}`);
      onDone();
    },
    // El choque se explica dentro del formulario, junto a los datos que hay que cambiar.
    onError: (e) => setError(e.message),
  });

  if (pools.length === 0) return <p>Primero crea una piscina en la sección Piscinas.</p>;
  if (coaches.length === 0) return <p>Primero añade a un entrenador en la sección Personas.</p>;

  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const parsed = classInput.safeParse({
          name: form.get("name"),
          levelId: form.get("levelId") || null,
          poolId: pool.id,
          coachId: form.get("coachId"),
          laneIds,
          weekdays,
          startTime: form.get("startTime"),
          durationMin: Number(form.get("durationMin")),
          startsOn: form.get("startsOn"),
          endsOn: form.get("endsOn"),
          capacity: Number(form.get("capacity")),
        });
        if (!parsed.success) return setError(parsed.error.issues[0].message);
        setError(null);
        save.mutate(parsed.data);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre">{(id) => <Input id={id} name="name" placeholder="Intermedio tarde" defaultValue={initial?.name} required />}</Field>
        <Field label="Nivel">
          {(id) => (
            <NativeSelect id={id} name="levelId" className="w-full" defaultValue={initial?.levelId ?? ""}>
              <option value="">Todos los niveles</option>
              {levels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field label="Entrenador/a">
          {(id) => (
            <NativeSelect id={id} name="coachId" className="w-full" defaultValue={coachId} required>
              {coachId === "" && <option value="">Elige a quien la lleva</option>}
              {coaches.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.fullName}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field label="Plazas">{(id) => <Input id={id} name="capacity" type="number" min={1} max={200} defaultValue={initial?.capacity ?? 10} required />}</Field>
        <Field label="Piscina">
          {(id) => (
            <NativeSelect
              id={id}
              className="w-full"
              value={pool.id}
              onChange={(e) => {
                setPoolId(e.target.value);
                setLaneIds([]);
              }}
            >
              {pools.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.lengthM} m)
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Toggles legend="Pistas">
          {pool.lanes.map((lane) => (
            <ToggleButton
              key={lane.id}
              label={`Pista ${lane.number}`}
              pressed={laneIds.includes(lane.id)}
              onClick={() => setLaneIds((ids) => toggle(ids, lane.id))}
            >
              {lane.number}
            </ToggleButton>
          ))}
        </Toggles>
      </div>
      <Toggles legend="Días">
        {WEEKDAYS.map((name, i) => (
          <ToggleButton key={name} label={name} pressed={weekdays.includes(i + 1)} onClick={() => setWeekdays((d) => toggle(d, i + 1))}>
            {name}
          </ToggleButton>
        ))}
      </Toggles>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Field label="Hora">{(id) => <Input id={id} name="startTime" type="time" defaultValue={initial?.startTime ?? "18:00"} required />}</Field>
        <Field label="Minutos">
          {(id) => <Input id={id} name="durationMin" type="number" min={15} max={240} step={5} defaultValue={initial?.durationMin ?? 60} required />}
        </Field>
        <Field label="Desde">{(id) => <Input id={id} name="startsOn" type="date" defaultValue={initial?.startsOn ?? today} readOnly={started} required />}</Field>
        <Field label="Hasta">{(id) => <Input id={id} name="endsOn" type="date" defaultValue={initial?.endsOn ?? addDays(today, 90)} required />}</Field>
      </div>
      {error && (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" className="justify-self-end" disabled={save.isPending}>
        {save.isPending ? "Guardando…" : initial ? "Guardar cambios" : "Crear clase"}
      </Button>
    </form>
  );
}

const Toggles = ({ legend, children }: { legend: string; children: React.ReactNode }) => (
  <fieldset>
    <legend className="mb-1.5 text-sm leading-none font-medium">{legend}</legend>
    <div className="flex flex-wrap gap-1.5">{children}</div>
  </fieldset>
);

function ToggleButton({ label, pressed, onClick, children }: {
  label: string;
  pressed: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "h-10 min-w-10 rounded-lg border border-input bg-card px-2.5 text-sm font-medium hover:border-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
        pressed && "border-primary bg-primary text-primary-foreground",
      )}
    >
      {children}
    </button>
  );
}
