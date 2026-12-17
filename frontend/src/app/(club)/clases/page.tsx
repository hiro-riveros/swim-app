"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { EditClassDialog, NewClassDialog } from "@/components/class-form";
import { Empty, LevelTag, Loaded, PageHeader } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { api, ask } from "@/lib/api";
import { list, shortDay, WEEKDAYS } from "@/lib/format";
import { type SwimClass, useClasses, useLevels, useMembers } from "@/lib/queries";
import { useSession } from "@/lib/session";

export default function ClassesPage() {
  const classes = useClasses();
  const levels = useLevels().data;
  const [openId, setOpenId] = useState<string | null>(null);
  const open = classes.data?.find((k) => k.id === openId) ?? null;
  return (
    <>
      <PageHeader title="Clases" note="Horario semanal e inscripciones">
        <NewClassDialog />
      </PageHeader>
      <Loaded query={classes} empty="Todavía no hay clases. Crea la primera con «Nueva clase».">
        {(rows) => {
          const current = rows.filter((k) => !k.finished);
          const finished = rows.filter((k) => k.finished);
          return (
            <>
              {current.length > 0 ? (
                <ClassList classes={current} levels={levels} onEnroll={setOpenId} />
              ) : (
                <Empty>No hay clases en curso. Crea una con «Nueva clase».</Empty>
              )}
              {finished.length > 0 && (
                <details className="mt-8">
                  <summary className="mb-3 cursor-pointer text-lg font-medium">Clases terminadas ({finished.length})</summary>
                  <ClassList classes={finished} levels={levels} />
                </details>
              )}
            </>
          );
        }}
      </Loaded>
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpenId(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto">{open && <Enrollments swimClass={open} />}</DialogContent>
      </Dialog>
    </>
  );
}

function ClassList({ classes, levels, onEnroll }: {
  classes: SwimClass[];
  levels: { name: string }[] | undefined;
  onEnroll?: (id: string) => void;
}) {
  return (
    <ul className="grid gap-2">
      {classes.map((k) => (
        <li key={k.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border bg-card p-4">
          <p className="w-20 font-heading text-3xl leading-none font-semibold tabular-nums">{k.startTime}</p>
          <div className="min-w-56 flex-1">
            <p className="text-lg leading-tight font-semibold">
              {k.name} <LevelTag level={k.levelName ?? "Todos"} levels={levels} />
            </p>
            <p className="text-muted-foreground">
              {list(k.weekdays.map((d) => WEEKDAYS[d - 1]))}, {k.durationMin} min. {k.poolName},{" "}
              {k.lanes.length > 1 ? "pistas" : "pista"} {list(k.lanes)}. {k.coachName}.
            </p>
            <p className="text-sm text-muted-foreground">
              Del {shortDay(k.startsOn)} al {shortDay(k.endsOn)}
            </p>
          </div>
          {onEnroll && (
            <p>
              <span className="font-semibold">{k.enrolled}</span> de {k.capacity} plazas
            </p>
          )}
          <div className="flex gap-2">
            {onEnroll && (
              <Button variant="outline" size="lg" onClick={() => onEnroll(k.id)}>
                Inscripciones
              </Button>
            )}
            <EditClassDialog swimClass={k} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Enrollments({ swimClass }: { swimClass: SwimClass }) {
  const { clubId } = useSession();
  const queryClient = useQueryClient();
  const [memberId, setMemberId] = useState("");
  const swimmers = useMembers("swimmer").data ?? [];
  const key = ["club", clubId, "enrollments", swimClass.id];
  const param = { clubId, id: swimClass.id };
  const enrolled = useQuery({ queryKey: key, queryFn: () => ask(api.GET("/api/clubs/{clubId}/classes/{id}/enrollments", { params: { path: param } })) });
  const refresh = () => {
    setMemberId("");
    for (const k of ["enrollments", "classes", "sessions"]) queryClient.invalidateQueries({ queryKey: ["club", clubId, k] });
  };
  const add = useMutation({
    mutationFn: () => ask(api.POST("/api/clubs/{clubId}/classes/{id}/enrollments", { params: { path: param }, body: { memberId } })),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      ask(api.DELETE("/api/clubs/{clubId}/classes/{id}/enrollments/{memberId}", { params: { path: { ...param, memberId: id } } })),
    onSuccess: refresh,
  });
  const inClass = new Set(enrolled.data?.map((e) => e.memberId));
  const available = swimmers.filter((m) => m.active && !inClass.has(m.id));
  // Primero los del nivel de la clase.
  const sameLevel = available.filter((m) => m.levelName === swimClass.levelName);
  const others = available.filter((m) => m.levelName !== swimClass.levelName);
  const full = swimClass.enrolled >= swimClass.capacity;

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-2xl">{swimClass.name}</DialogTitle>
        <DialogDescription>
          {swimClass.enrolled} de {swimClass.capacity} plazas ocupadas
        </DialogDescription>
      </DialogHeader>
      {full ? (
        <p className="font-medium">La clase está completa.</p>
      ) : (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <NativeSelect aria-label="Nadador" className="flex-1" value={memberId} onChange={(e) => setMemberId(e.target.value)} required>
            <option value="">Elige un nadador</option>
            {sameLevel.length > 0 && (
              <optgroup label={swimClass.levelName ?? "Sin nivel"}>
                {sameLevel.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName}
                  </option>
                ))}
              </optgroup>
            )}
            {others.length > 0 && (
              <optgroup label="Otros niveles">
                {others.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName} ({m.levelName ?? "sin nivel"})
                  </option>
                ))}
              </optgroup>
            )}
          </NativeSelect>
          <Button type="submit" disabled={!memberId || add.isPending}>
            Inscribir
          </Button>
        </form>
      )}
      <Loaded query={enrolled} empty="Nadie inscrito todavía.">
        {(rows) => (
          <ul className="divide-y">
            {rows.map((e) => (
              <li key={e.memberId} className="flex items-center justify-between gap-3 py-2">
                <span>
                  {e.fullName}
                  <span className="ml-2 text-sm text-muted-foreground">{e.levelName}</span>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Dar de baja a ${e.fullName}`}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(e.memberId)}
                >
                  Dar de baja
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </>
  );
}
