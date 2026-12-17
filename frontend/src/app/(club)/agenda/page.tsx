"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { NewClassDialog } from "@/components/class-form";
import { Empty, Loaded, PageHeader } from "@/components/common";
import { PoolBoard, SessionList, useNow } from "@/components/pool-board";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, ask } from "@/lib/api";
import { addDays, dayIn, hourIn, list, longDay, mondayOf, monthDay, shortDay, WEEKDAYS } from "@/lib/format";
import { type AgendaSession, useAgenda, useLevels, usePools } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

export default function AgendaPage() {
  const { role, timezone } = useSession();
  const today = dayIn(useNow(), timezone);
  const [day, setDay] = useState(today);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const monday = mondayOf(day);
  const agenda = useAgenda(monday, addDays(monday, 6));
  const pools = usePools();
  const levels = useLevels().data;
  const selected = agenda.data?.find((s) => s.id === selectedId) ?? null;

  return (
    <>
      <PageHeader title="Agenda de pistas" note={longDay(day)}>
        {day !== today && (
          <Button variant="outline" size="lg" onClick={() => setDay(today)}>
            Hoy
          </Button>
        )}
        {role === "admin" && <NewClassDialog />}
      </PageHeader>

      <div className="mb-4 flex items-stretch gap-1 sm:gap-1.5">
        <Button variant="outline" className="h-auto px-1 sm:px-2.5" aria-label="Semana anterior" onClick={() => setDay(addDays(day, -7))}>
          <ChevronLeft />
        </Button>
        <ol className="grid flex-1 grid-cols-7 gap-1 sm:gap-1.5">
          {WEEKDAYS.map((name, i) => {
            const date = addDays(monday, i);
            const count = agenda.data?.filter((s) => dayIn(s.startsAt, timezone) === date && s.status === "scheduled").length;
            return (
              <li key={name}>
                <button
                  type="button"
                  onClick={() => setDay(date)}
                  aria-current={date === day ? "date" : undefined}
                  aria-label={`${longDay(date)}, ${count ?? 0} clases`}
                  className={cn(
                    "w-full rounded-lg border bg-card py-1.5 text-center hover:border-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
                    date === day && "border-primary bg-primary text-primary-foreground",
                  )}
                >
                  <span className="block text-xs">{name}</span>
                  <span className="block font-heading text-xl leading-tight font-semibold">{monthDay(date)}</span>
                  <span className={cn("block h-4 text-xs", date !== day && "text-muted-foreground")}>
                    {count ? `${count}` : ""}
                    <span className="hidden sm:inline">{count ? (count === 1 ? " clase" : " clases") : ""}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <Button variant="outline" className="h-auto px-1 sm:px-2.5" aria-label="Semana siguiente" onClick={() => setDay(addDays(day, 7))}>
          <ChevronRight />
        </Button>
      </div>

      <Loaded query={pools} empty="Todavía no hay piscinas. Crea la primera en la sección Piscinas.">
        {(poolList) => (
          <Loaded query={agenda}>
            {(sessions) => {
              const ofDay = sessions.filter((s) => dayIn(s.startsAt, timezone) === day);
              return (
                <div className={cn("transition-opacity", agenda.isPlaceholderData && "opacity-60")}>
                  <div className="hidden md:block">
                    <PoolBoard day={day} pools={poolList} sessions={ofDay} levels={levels} onSelect={(s) => setSelectedId(s.id)} />
                  </div>
                  <div className="md:hidden">
                    {ofDay.length ? (
                      <SessionList sessions={ofDay} levels={levels} onSelect={(s) => setSelectedId(s.id)} />
                    ) : (
                      <Empty>No hay clases este día.</Empty>
                    )}
                  </div>
                </div>
              );
            }}
          </Loaded>
        )}
      </Loaded>

      <SessionDialog session={selected} onClose={() => setSelectedId(null)} />
    </>
  );
}

function SessionDialog({ session, onClose }: { session: AgendaSession | null; onClose: () => void }) {
  return (
    <Dialog open={session !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>{session && <SessionDetail session={session} />}</DialogContent>
    </Dialog>
  );
}

function SessionDetail({ session }: { session: AgendaSession }) {
  const { clubId, role, timezone } = useSession();
  const queryClient = useQueryClient();
  const cancelled = session.status === "cancelled";
  const started = useNow().getTime() >= Date.parse(session.startsAt) - 3_600_000;
  const change = useMutation({
    mutationFn: () => {
      const args = { params: { path: { clubId, id: session.id } } };
      return cancelled
        ? ask(api.POST("/api/clubs/{clubId}/sessions/{id}/restore", args))
        : ask(api.POST("/api/clubs/{clubId}/sessions/{id}/cancel", args));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["club", clubId, "sessions"] });
      toast.success(cancelled ? "Sesión recuperada" : "Sesión cancelada. Las pistas quedaron libres.");
    },
  });

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-2xl">{session.className}</DialogTitle>
        <DialogDescription>
          {longDay(dayIn(session.startsAt, timezone))}, de {hourIn(session.startsAt, timezone)} a{" "}
          {hourIn(session.endsAt, timezone)}
        </DialogDescription>
      </DialogHeader>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
        <dt className="text-muted-foreground">Piscina</dt>
        <dd>{session.poolName}</dd>
        <dt className="text-muted-foreground">Pistas</dt>
        <dd>{list(session.lanes)}</dd>
        <dt className="text-muted-foreground">Entrenador/a</dt>
        <dd>{session.coachName}</dd>
        <dt className="text-muted-foreground">Nivel</dt>
        <dd>{session.levelName ?? "Todos"}</dd>
        <dt className="text-muted-foreground">Inscritos</dt>
        <dd>
          {session.enrolled} de {session.capacity}
        </dd>
      </dl>
      {cancelled && <p className="font-medium text-destructive">Esta sesión está cancelada.</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {role === "admin" && session.recorded === 0 && (
          <Button variant={cancelled ? "outline" : "destructive"} size="lg" disabled={change.isPending} onClick={() => change.mutate()}>
            {cancelled ? "Recuperar sesión" : `Cancelar solo el ${shortDay(dayIn(session.startsAt, timezone))}`}
          </Button>
        )}
        {!cancelled && started && (
          <Button asChild size="lg">
            <Link href={`/lista?id=${session.id}`}>{session.recorded ? "Ver la lista" : "Pasar lista"}</Link>
          </Button>
        )}
      </div>
    </>
  );
}
