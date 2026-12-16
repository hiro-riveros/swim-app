"use client";

import { useEffect, useState } from "react";
import { levelColor } from "@/components/common";
import { dayIn, hourIn, list, minutesOf } from "@/lib/format";
import type { AgendaSession } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

const HOUR_PX = 60;

type Pool = {
  id: string;
  name: string;
  lengthM: number;
  opensAt: string;
  closesAt: string;
  lanes: { id: string; number: number }[];
};

/** Agrupa pistas contiguas: [1,2,5] -> [[0,2],[4,1]] (índice y cantidad). */
function laneRuns(pool: Pool, laneIds: string[]) {
  const runs: [start: number, size: number][] = [];
  pool.lanes.forEach((lane, i) => {
    if (!laneIds.includes(lane.id)) return;
    const last = runs.at(-1);
    if (last && last[0] + last[1] === i) last[1]++;
    else runs.push([i, 1]);
  });
  return runs;
}

/** Las piscinas vistas desde arriba: una columna por pista, las horas hacia abajo. */
export function PoolBoard({ day, pools, sessions, levels, onSelect }: {
  day: string;
  pools: Pool[];
  sessions: AgendaSession[];
  levels: { name: string }[] | undefined;
  onSelect: (session: AgendaSession) => void;
}) {
  const { timezone } = useSession();
  const now = useNow();
  const from = Math.floor(Math.min(...pools.map((p) => minutesOf(p.opensAt))) / 60);
  const to = Math.ceil(Math.max(...pools.map((p) => minutesOf(p.closesAt))) / 60);
  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const y = (minutes: number) => ((minutes - from * 60) / 60) * HOUR_PX;
  const height = (to - from) * HOUR_PX;
  const nowY = dayIn(now, timezone) === day ? y(minutesOf(hourIn(now, timezone))) : -1;

  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <div className="flex min-w-max gap-5 p-4 pr-5">
        <div className="w-10 shrink-0 pt-[4.75rem]" aria-hidden>
          <div className="relative" style={{ height }}>
            {hours.map((h) => (
              <span
                key={h}
                className="absolute right-0 -translate-y-1/2 text-xs text-muted-foreground tabular-nums"
                style={{ top: y(h * 60) }}
              >
                {h}:00
              </span>
            ))}
          </div>
        </div>
        {pools.map((pool) => (
          <section key={pool.id} style={{ flex: `${pool.lanes.length} 1 0`, minWidth: pool.lanes.length * 64 }}>
            <h2 className="h-7 text-xl leading-none">
              {pool.name}
              <span className="ml-2 font-sans text-sm font-normal text-muted-foreground">
                {pool.lengthM} m, {pool.opensAt} a {pool.closesAt}
              </span>
            </h2>
            <div className="grid h-12 items-center" style={{ gridTemplateColumns: `repeat(${pool.lanes.length}, 1fr)` }} aria-hidden>
              {pool.lanes.map((lane) => (
                <span key={lane.id} className="text-center font-heading text-2xl font-semibold text-primary">
                  {lane.number}
                </span>
              ))}
            </div>
            <div className="relative overflow-hidden rounded-lg border" style={{ height }}>
              {/* Claro en horario abierto; corcheras entre pistas */}
              <div className="absolute inset-0 bg-muted" />
              <div
                className="absolute inset-x-0 bg-card"
                style={{ top: y(minutesOf(pool.opensAt)), height: y(minutesOf(pool.closesAt)) - y(minutesOf(pool.opensAt)) }}
              />
              {hours.slice(1, -1).map((h) => (
                <div key={h} className="absolute inset-x-0 h-px bg-border" style={{ top: y(h * 60) }} />
              ))}
              {pool.lanes.slice(1).map((lane, i) => (
                <div
                  key={lane.id}
                  className="absolute inset-y-0 border-l border-dashed border-input/60"
                  style={{ left: `${((i + 1) / pool.lanes.length) * 100}%` }}
                />
              ))}
              {sessions
                .filter((s) => s.poolId === pool.id)
                .flatMap((s) =>
                  laneRuns(pool, s.laneIds).map(([start, size], run) => {
                    const top = y(minutesOf(hourIn(s.startsAt, timezone)));
                    const blockHeight = ((Date.parse(s.endsAt) - Date.parse(s.startsAt)) / 3_600_000) * HOUR_PX;
                    const cancelled = s.status === "cancelled";
                    return (
                      <button
                        key={`${s.id}-${start}`}
                        type="button"
                        tabIndex={run ? -1 : undefined}
                        onClick={() => onSelect(s)}
                        aria-label={`${s.className}, ${hourIn(s.startsAt, timezone)}, pistas ${list(s.lanes)}${cancelled ? ", cancelada" : ""}`}
                        className={cn(
                          "absolute flex flex-col overflow-hidden rounded-md px-2 py-1.5 text-left text-xs leading-snug inset-shadow-[0_0_0_1px] inset-shadow-foreground/10 ring-foreground/60 hover:ring-2 focus-visible:z-10 focus-visible:ring-3 focus-visible:outline-none",
                          cancelled && "border border-dashed border-input",
                        )}
                        style={{
                          top: top + 1,
                          height: blockHeight - 2,
                          left: `calc(${(start / pool.lanes.length) * 100}% + 2px)`,
                          width: `calc(${(size / pool.lanes.length) * 100}% - 4px)`,
                          ...(cancelled
                            ? { background: "var(--card)", color: "var(--muted-foreground)" }
                            : levelColor(s.levelName, levels)),
                        }}
                      >
                        <span className={cn("block text-sm leading-tight font-semibold", cancelled && "line-through")}>
                          {s.className}
                        </span>
                        <span className="block tabular-nums">
                          {hourIn(s.startsAt, timezone)} a {hourIn(s.endsAt, timezone)}
                        </span>
                        {blockHeight >= 60 && <span className="block">{s.coachName}</span>}
                      </button>
                    );
                  }),
                )}
              {nowY >= 0 && nowY <= height && (
                <div className="pointer-events-none absolute inset-x-0 h-0.5 bg-now ring-1 ring-card" style={{ top: nowY }} />
              )}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

export function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** La misma agenda como lista, para pantallas estrechas. */
export function SessionList({ sessions, levels, onSelect }: {
  sessions: AgendaSession[];
  levels: { name: string }[] | undefined;
  onSelect?: (session: AgendaSession) => void;
}) {
  const { timezone } = useSession();
  return (
    <ul className="grid gap-2">
      {sessions.map((s) => {
        const cancelled = s.status === "cancelled";
        const body = (
          <>
            <span className="w-2 shrink-0 self-stretch rounded-full" style={{ background: levelColor(s.levelName, levels).background }} />
            <span className="w-13 shrink-0 font-heading text-xl leading-none font-semibold tabular-nums">
              {hourIn(s.startsAt, timezone)}
              <span className="mt-1 block font-sans text-xs font-normal text-muted-foreground">{hourIn(s.endsAt, timezone)}</span>
            </span>
            <span className="min-w-0 flex-1">
              <span className={cn("block font-semibold", cancelled && "line-through")}>{s.className}</span>
              <span className="block text-sm text-muted-foreground">
                {s.poolName}, {s.lanes.length > 1 ? "pistas" : "pista"} {list(s.lanes)}
              </span>
              <span className="block text-sm text-muted-foreground">{s.coachName}</span>
            </span>
            {cancelled && <span className="text-sm font-medium text-destructive">Cancelada</span>}
          </>
        );
        const className = "flex w-full items-center gap-3 rounded-xl border bg-card p-3 text-left";
        return (
          <li key={s.id}>
            {onSelect ? (
              <button type="button" className={cn(className, "hover:border-primary")} onClick={() => onSelect(s)}>
                {body}
              </button>
            ) : (
              <div className={className}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
