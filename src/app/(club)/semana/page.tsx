"use client";

import { Empty, Loaded, PageHeader } from "@/components/common";
import { SessionList, useNow } from "@/components/pool-board";
import { addDays, dayIn, longDay } from "@/lib/format";
import { useAgenda, useLevels } from "@/lib/queries";
import { useSession } from "@/lib/session";

export default function MyWeekPage() {
  const { timezone } = useSession();
  const today = dayIn(useNow(), timezone);
  const agenda = useAgenda(today, addDays(today, 6));
  const levels = useLevels().data;
  return (
    <>
      <PageHeader title="Mi semana" note="Tus clases de los próximos siete días" />
      <Loaded query={agenda}>
        {(sessions) => {
          const days = [...new Set(sessions.map((s) => dayIn(s.startsAt, timezone)))];
          if (days.length === 0) return <Empty>No tienes clases esta semana.</Empty>;
          return (
            <div className="grid max-w-2xl gap-6">
              {days.map((day) => (
                <section key={day}>
                  <h2 className="mb-2 text-xl">{day === today ? `Hoy, ${longDay(day)}` : longDay(day)}</h2>
                  <SessionList sessions={sessions.filter((s) => dayIn(s.startsAt, timezone) === day)} levels={levels} />
                </section>
              ))}
            </div>
          );
        }}
      </Loaded>
    </>
  );
}
