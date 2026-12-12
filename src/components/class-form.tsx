"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ask, clubApi } from "@/lib/api";
import { addDays, dayIn, WEEKDAYS } from "@/lib/format";
import { useLevels, useMembers, usePools } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { classInput } from "@/shared/schemas";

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

const toggle = <T,>(items: T[], item: T) => (items.includes(item) ? items.filter((i) => i !== item) : [...items, item]);

function ClassForm({ onDone }: { onDone: () => void }) {
  const { clubId, timezone } = useSession();
  const queryClient = useQueryClient();
  const pools = usePools().data ?? [];
  const levels = useLevels().data ?? [];
  const coaches = (useMembers("coach").data ?? []).filter((m) => m.active);
  const [poolId, setPoolId] = useState("");
  const [laneIds, setLaneIds] = useState<string[]>([]);
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const pool = pools.find((p) => p.id === poolId) ?? pools[0];
  const today = dayIn(new Date(), timezone);

  const create = useMutation({
    mutationFn: (json: ReturnType<typeof classInput.parse>) =>
      ask(clubApi.classes.$post({ param: { clubId }, json })),
    onSuccess: ({ sessions }) => {
      queryClient.invalidateQueries({ queryKey: ["club", clubId] });
      toast.success(`Clase creada con ${sessions} ${sessions === 1 ? "sesión" : "sesiones"}`);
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
        create.mutate(parsed.data);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre">{(id) => <Input id={id} name="name" placeholder="Intermedio tarde" required />}</Field>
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
        <Field label="Entrenador/a">
          {(id) => (
            <NativeSelect id={id} name="coachId" className="w-full">
              {coaches.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.fullName}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field label="Plazas">{(id) => <Input id={id} name="capacity" type="number" min={1} max={200} defaultValue={10} required />}</Field>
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
        <Field label="Hora">{(id) => <Input id={id} name="startTime" type="time" defaultValue="18:00" required />}</Field>
        <Field label="Minutos">
          {(id) => <Input id={id} name="durationMin" type="number" min={15} max={240} step={5} defaultValue={60} required />}
        </Field>
        <Field label="Desde">{(id) => <Input id={id} name="startsOn" type="date" defaultValue={today} required />}</Field>
        <Field label="Hasta">{(id) => <Input id={id} name="endsOn" type="date" defaultValue={addDays(today, 90)} required />}</Field>
      </div>
      {error && (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" className="justify-self-end" disabled={create.isPending}>
        {create.isPending ? "Creando…" : "Crear clase"}
      </Button>
    </form>
  );
}

const Toggles = ({ legend, children }: { legend: string; children: React.ReactNode }) => (
  <fieldset>
    <legend className="mb-1.5 text-sm font-medium">{legend}</legend>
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
        "h-9 min-w-9 rounded-md border border-input bg-card px-2.5 text-sm font-medium hover:border-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
        pressed && "border-primary bg-primary text-primary-foreground",
      )}
    >
      {children}
    </button>
  );
}
