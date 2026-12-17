"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Loaded, PageHeader, Panel } from "@/components/common";
import { useNow } from "@/components/pool-board";
import { NativeSelect } from "@/components/ui/native-select";
import { api, ask } from "@/lib/api";
import { addDays, dayIn, mondayOf, shortDay } from "@/lib/format";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

const hours = (h: number) => `${h.toLocaleString("es-CL", { maximumFractionDigits: 1 })} h`;
const percent = (booked: number, open: number) => (open ? Math.round((booked / open) * 100) : 0);

export default function UsagePage() {
  const { clubId, timezone } = useSession();
  const monday = mondayOf(dayIn(useNow(), timezone));
  const ranges = {
    week: { label: "Esta semana", from: monday, to: addDays(monday, 6) },
    next: { label: "Próxima semana", from: addDays(monday, 7), to: addDays(monday, 13) },
    last4: { label: "Últimas 4 semanas", from: addDays(monday, -28), to: addDays(monday, -1) },
  };
  const [key, setKey] = useState<keyof typeof ranges>("week");
  const { from, to } = ranges[key];
  const usage = useQuery({
    queryKey: ["club", clubId, "sessions", "usage", from, to],
    queryFn: () => ask(api.GET("/api/clubs/{clubId}/reports/lane-usage", { params: { path: { clubId }, query: { from, to } } })),
    placeholderData: (previous) => previous,
  });

  return (
    <>
      <PageHeader title="Uso de pistas" note={`Del ${shortDay(from)} al ${shortDay(to)}. Horas con clase frente a horas abiertas.`}>
        <NativeSelect aria-label="Período" className="bg-card" value={key} onChange={(e) => setKey(e.target.value as keyof typeof ranges)}>
          {Object.entries(ranges).map(([k, r]) => (
            <option key={k} value={k}>
              {r.label}
            </option>
          ))}
        </NativeSelect>
      </PageHeader>
      <Loaded query={usage} empty="Todavía no hay piscinas.">
        {(rows) => {
          const pools = [...new Set(rows.map((r) => r.poolId))].map((id) => rows.filter((r) => r.poolId === id));
          return (
            <div className={cn("grid items-start gap-4 transition-opacity lg:grid-cols-2", usage.isPlaceholderData && "opacity-60")}>
              {pools.map((lanes) => {
                const booked = lanes.reduce((sum, l) => sum + l.bookedHours, 0);
                const open = lanes.reduce((sum, l) => sum + l.openHours, 0);
                return (
                  <Panel key={lanes[0].poolId} title={lanes[0].poolName}>
                    <p className="font-heading text-5xl leading-none font-semibold">{percent(booked, open)}%</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      ocupada: {hours(booked)} de {hours(open)} de pista
                    </p>
                    <table className="mt-5 w-full text-sm">
                      <thead className="sr-only">
                        <tr>
                          <th>Pista</th>
                          <th>Ocupación</th>
                          <th>Horas reservadas</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lanes.map((l) => (
                          <tr key={l.lane}>
                            <th scope="row" className="w-16 py-1.5 text-left font-medium whitespace-nowrap">
                              Pista {l.lane}
                            </th>
                            <td className="px-3">
                              <div className="flex items-center gap-2">
                                <div className="h-4 flex-1 rounded-r-sm bg-muted">
                                  <div
                                    className="h-full rounded-r-sm bg-primary"
                                    style={{ width: `${Math.min(100, (l.bookedHours / l.openHours) * 100)}%` }}
                                  />
                                </div>
                                <span className="w-10 text-right tabular-nums">{percent(l.bookedHours, l.openHours)}%</span>
                              </div>
                            </td>
                            <td className="w-16 text-right text-muted-foreground tabular-nums">{hours(l.bookedHours)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </Panel>
                );
              })}
            </div>
          );
        }}
      </Loaded>
    </>
  );
}
