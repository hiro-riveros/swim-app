"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import { Empty, Loaded, PageHeader } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { api, ask } from "@/lib/api";
import { ATTENDANCE_LABEL, dayIn, hourIn, longDay, meters } from "@/lib/format";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { ATTENDANCE, type AttendanceStatus } from "@/lib/schemas";

// El id va en la consulta: la web son archivos estáticos, sin rutas por sesión.
export default function RollCallPage() {
  return (
    <Suspense>
      <SessionRoll />
    </Suspense>
  );
}

function SessionRoll() {
  const id = useSearchParams().get("id") ?? "";
  const { clubId, timezone } = useSession();
  const query = useQuery({
    queryKey: ["club", clubId, "attendance", id],
    queryFn: () => ask(api.GET("/api/clubs/{clubId}/sessions/{id}/attendance", { params: { path: { clubId, id } } })),
    // Se edita en pantalla: refrescar por detrás pisaría lo que se está marcando.
    staleTime: Infinity,
    gcTime: 0,
  });
  return (
    <Loaded query={query}>
      {({ session, roster }) => (
        <>
          <PageHeader
            title={session.className}
            note={`${longDay(dayIn(session.startsAt, timezone))}, ${hourIn(session.startsAt, timezone)}`}
          />
          {roster.length === 0 ? (
            <Empty>No hay nadadores inscritos en esta clase.</Empty>
          ) : (
            <RollCall sessionId={id} roster={roster} />
          )}
        </>
      )}
    </Loaded>
  );
}

type Entry = {
  status: AttendanceStatus | null;
  distanceM: string;
  effort: string;
  notes: string;
  planWorkoutId: string | null;
};
type Workout = { id: string; week: number; day: number; title: string; distanceM: number };
type Person = {
  memberId: string;
  fullName: string;
  levelName: string | null;
  status: AttendanceStatus | null;
  distanceM: number | null;
  effort: number | null;
  notes: string | null;
  planWorkoutId: string | null;
  workout: Workout | null;
};

function RollCall({ sessionId, roster }: { sessionId: string; roster: Person[] }) {
  const { clubId } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [dirty, setDirty] = useState(false);
  const [entries, setEntries] = useState<Record<string, Entry>>(() =>
    Object.fromEntries(
      roster.map((p) => [
        p.memberId,
        {
          status: p.status,
          distanceM: p.distanceM?.toString() ?? "",
          effort: p.effort?.toString() ?? "",
          notes: p.notes ?? "",
          planWorkoutId: p.planWorkoutId,
        },
      ]),
    ),
  );
  const missing = roster.filter((p) => !entries[p.memberId].status).length;

  // Avisa si se cierra la pestaña sin guardar.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const update = (memberId: string, change: Partial<Entry>) => {
    setDirty(true);
    setEntries((all) => ({ ...all, [memberId]: { ...all[memberId], ...change } }));
  };
  // Al marcar «Vino» se propone el entrenamiento que toca en su plan.
  const mark = (p: Person, status: AttendanceStatus) => {
    const entry = entries[p.memberId];
    const suggest = status === "present" && entry.status !== "present" && p.workout && !entry.distanceM;
    update(p.memberId, {
      status,
      ...(suggest && p.workout && { planWorkoutId: p.workout.id, distanceM: String(p.workout.distanceM) }),
    });
  };

  const save = useMutation({
    mutationFn: () =>
      ask(
        api.PUT("/api/clubs/{clubId}/sessions/{id}/attendance", { params: { path: { clubId, id: sessionId } }, body: {
            entries: roster.flatMap((p) => {
              const e = entries[p.memberId];
              if (!e.status) return [];
              return {
                memberId: p.memberId,
                status: e.status,
                distanceM: e.distanceM === "" ? null : Number(e.distanceM),
                effort: e.effort === "" ? null : Number(e.effort),
                notes: e.notes.trim() || null,
                planWorkoutId: e.planWorkoutId,
              };
            }),
          } }),
      ),
    onSuccess: () => {
      setDirty(false);
      for (const key of ["sessions", "progress", "plans"]) {
        queryClient.invalidateQueries({ queryKey: ["club", clubId, key] });
      }
      toast.success("Lista guardada");
      router.back();
    },
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      {missing > 1 && (
        <Button
          type="button"
          variant="outline"
          className="mb-4 h-12 w-full text-base sm:w-auto sm:px-6"
          onClick={() => roster.forEach((p) => !entries[p.memberId].status && mark(p, "present"))}
        >
          Vinieron todos
        </Button>
      )}
      <ul className="grid gap-3">
        {roster.map((p) => {
          const e = entries[p.memberId];
          return (
            <li key={p.memberId} className="rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-lg leading-tight font-semibold">{p.fullName}</p>
                <div role="group" aria-label={`Asistencia de ${p.fullName}`} className="grid w-full grid-cols-3 gap-1.5 sm:w-80">
                  {ATTENDANCE.map((status) => (
                    <button
                      key={status}
                      type="button"
                      aria-pressed={e.status === status}
                      onClick={() => mark(p, status)}
                      className={cn(
                        "h-12 rounded-lg border border-input bg-card font-medium focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
                        e.status === status && {
                          present: "border-ok bg-ok text-white",
                          absent: "border-destructive bg-destructive text-white",
                          excused: "border-warn bg-warn text-white",
                        }[status],
                      )}
                    >
                      {ATTENDANCE_LABEL[status]}
                    </button>
                  ))}
                </div>
              </div>
              {e.status === "present" && (
                <div className="mt-4 grid gap-4">
                  {p.workout && (
                    <Label className="flex items-start gap-3 font-normal">
                      <Checkbox
                        className="mt-0.5 size-5"
                        checked={e.planWorkoutId === p.workout.id}
                        onCheckedChange={(checked) =>
                          update(p.memberId, { planWorkoutId: checked === true && p.workout ? p.workout.id : null })
                        }
                      />
                      <span className="text-base leading-snug">
                        Hizo su plan: {p.workout.title}, {meters(p.workout.distanceM)}
                        <span className="block text-sm text-muted-foreground">
                          Semana {p.workout.week}, día {p.workout.day}
                        </span>
                      </span>
                    </Label>
                  )}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-[10rem_12rem_1fr]">
                    <label className="grid gap-1.5 text-sm font-medium">
                      Metros
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={20000}
                        step="any"
                        className="h-12 text-lg"
                        value={e.distanceM}
                        onChange={(ev) => update(p.memberId, { distanceM: ev.target.value })}
                      />
                    </label>
                    <label className="grid gap-1.5 text-sm font-medium">
                      Esfuerzo
                      <NativeSelect
                        className="w-full [&_select]:h-12 [&_select]:text-base"
                        value={e.effort}
                        onChange={(ev) => update(p.memberId, { effort: ev.target.value })}
                      >
                        <option value="">Sin anotar</option>
                        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                          <option key={n} value={n}>
                            {n}
                            {n === 1 ? " (muy suave)" : n === 10 ? " (máximo)" : ""}
                          </option>
                        ))}
                      </NativeSelect>
                    </label>
                    <label className="col-span-2 grid gap-1.5 text-sm font-medium sm:col-span-1">
                      Nota para el equipo técnico
                      <Input
                        maxLength={500}
                        className="h-12"
                        placeholder="El nadador no la ve"
                        value={e.notes}
                        onChange={(ev) => update(p.memberId, { notes: ev.target.value })}
                      />
                    </label>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="sticky bottom-[calc(var(--tabs)+0.75rem)] z-20 mt-4 flex items-center justify-between gap-4 rounded-xl border bg-card p-3 pl-4 shadow-lg">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {missing === 0 ? "Todos marcados" : missing === 1 ? "Falta 1 por marcar" : `Faltan ${missing} por marcar`}
        </p>
        <Button type="submit" className="h-12 px-6 text-base" disabled={save.isPending || missing === roster.length}>
          {save.isPending ? "Guardando…" : "Guardar lista"}
        </Button>
      </div>
    </form>
  );
}
