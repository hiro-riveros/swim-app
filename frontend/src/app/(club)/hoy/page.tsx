"use client";

import Link from "next/link";
import { Empty, Loaded, PageHeader } from "@/components/common";
import { SessionList, useNow } from "@/components/pool-board";
import { Button } from "@/components/ui/button";
import { addDays, dayIn, hourIn, list, longDay } from "@/lib/format";
import { type AgendaSession, useAgenda, useLevels } from "@/lib/queries";
import { useSession } from "@/lib/session";

export default function TodayPage() {
  const { timezone } = useSession();
  const now = useNow();
  const today = dayIn(now, timezone);
  const agenda = useAgenda(addDays(today, -6), addDays(today, 7), true);
  const levels = useLevels().data;

  return (
    <>
      <PageHeader title="Mis clases de hoy" note={longDay(today)} />
      <Loaded query={agenda}>
        {(sessions) => {
          const active = sessions.filter((s) => s.status === "scheduled");
          const todays = active.filter((s) => dayIn(s.startsAt, timezone) === today);
          const pending = active.filter((s) => Date.parse(s.endsAt) < now.getTime() && s.recorded === 0 && s.enrolled > 0 && !todays.includes(s));
          const next = active.filter((s) => dayIn(s.startsAt, timezone) > today).slice(0, 4);
          return (
            <div className="grid gap-8">
              {todays.length === 0 ? (
                <Empty>Hoy no tienes clases.</Empty>
              ) : (
                <ul className="grid gap-3 md:grid-cols-2">
                  {todays.map((s) => (
                    <TodayCard key={s.id} session={s} canRecord={now.getTime() >= Date.parse(s.startsAt) - 3_600_000} />
                  ))}
                </ul>
              )}
              {pending.length > 0 && (
                <section>
                  <h2 className="mb-3 text-xl">Te falta pasar lista</h2>
                  <ul className="grid gap-2">
                    {pending.map((s) => (
                      <li key={s.id} className="flex items-center justify-between gap-3 rounded-xl border bg-card p-3">
                        <span>
                          <span className="font-semibold">{s.className}</span>
                          <span className="block text-sm text-muted-foreground">
                            {longDay(dayIn(s.startsAt, timezone))}, {hourIn(s.startsAt, timezone)}
                          </span>
                        </span>
                        <Button asChild variant="outline" size="lg">
                          <Link href={`/lista?id=${s.id}`}>Pasar lista</Link>
                        </Button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {next.length > 0 && (
                <section>
                  <h2 className="mb-3 text-xl">Próximas clases</h2>
                  <div className="grid gap-4">
                    {[...new Set(next.map((s) => dayIn(s.startsAt, timezone)))].map((day) => (
                      <div key={day}>
                        <h3 className="mb-2 font-sans text-sm text-muted-foreground">{longDay(day)}</h3>
                        <SessionList sessions={next.filter((s) => dayIn(s.startsAt, timezone) === day)} levels={levels} />
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          );
        }}
      </Loaded>
    </>
  );
}

function TodayCard({ session: s, canRecord }: { session: AgendaSession; canRecord: boolean }) {
  const { timezone } = useSession();
  return (
    <li className="flex flex-col gap-4 rounded-xl border bg-card p-4">
      <div className="flex items-start gap-4">
        <p className="font-heading text-4xl leading-none font-semibold tabular-nums">{hourIn(s.startsAt, timezone)}</p>
        <div>
          <p className="text-lg leading-tight font-semibold">{s.className}</p>
          <p className="text-muted-foreground">
            {s.poolName}, {s.lanes.length > 1 ? "pistas" : "pista"} {list(s.lanes)}
          </p>
          <p className="text-muted-foreground">
            {s.enrolled} {s.enrolled === 1 ? "nadador" : "nadadores"}
          </p>
        </div>
      </div>
      {canRecord ? (
        <Button asChild className="h-12 text-base" variant={s.recorded ? "outline" : "default"}>
          <Link href={`/lista?id=${s.id}`}>{s.recorded ? "Corregir la lista" : "Pasar lista"}</Link>
        </Button>
      ) : (
        <p className="text-sm text-muted-foreground">Podrás pasar lista una hora antes de empezar.</p>
      )}
    </li>
  );
}
