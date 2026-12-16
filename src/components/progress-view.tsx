"use client";

import { Check } from "lucide-react";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Panel } from "@/components/common";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { kilometers, meters, shortDay, STROKE_LABEL, swimTime } from "@/lib/format";
import type { Progress } from "@/lib/queries";
import { cn } from "@/lib/utils";

const axis = { tickLine: false, axisLine: false, tick: { fill: "var(--muted-foreground)", fontSize: 12 } } as const;

function ChartTip({ active, payload, format }: {
  active?: boolean;
  payload?: readonly { value?: unknown; payload?: { label: string } }[];
  format: (value: number) => string;
}) {
  const point = payload?.[0];
  if (!active || !point?.payload) return null;
  return (
    <div className="rounded-md border bg-card px-2.5 py-1.5 shadow-sm">
      <p className="font-semibold">{format(Number(point.value))}</p>
      <p className="text-xs text-muted-foreground">{point.payload.label}</p>
    </div>
  );
}

export function Summary({ progress: { summary, member } }: { progress: Progress }) {
  const rate = summary.total ? Math.round((summary.attended / summary.total) * 100) : null;
  return (
    <dl className="grid grid-cols-2 rounded-xl border bg-card sm:grid-cols-3">
      {[
        ["Nivel", member.levelName ?? "Sin nivel"],
        ["Asistencia", rate === null ? "Sin datos" : `${rate}%`],
        ["Distancia total", kilometers(summary.distanceM)],
      ].map(([label, value], i) => (
        // En el móvil el nivel ocupa su propia fila: hay nombres largos.
        <div
          key={label}
          className={cn("px-4 py-4 sm:px-5", ["col-span-2 border-b sm:col-span-1 sm:border-b-0", "sm:border-l", "border-l"][i])}
        >
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="mt-1 font-heading text-2xl leading-none font-semibold sm:text-3xl">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function WeeklyMeters({ weekly }: { weekly: Progress["weekly"] }) {
  const data = weekly.map((w) => ({ ...w, label: `Semana del ${shortDay(w.week)}`, tick: shortDay(w.week) }));
  return (
    <Panel title="Metros por semana" note="Últimas 12 semanas">
      <div className="h-56">
        <ResponsiveContainer>
          <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} accessibilityLayer>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="tick" {...axis} interval="preserveStartEnd" minTickGap={16} />
            <YAxis {...axis} width={52} tickFormatter={(v: number) => v.toLocaleString("es-CL")} />
            <Tooltip cursor={{ fill: "var(--muted)" }} content={<ChartTip format={meters} />} />
            <Bar dataKey="distanceM" fill="var(--primary)" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <DataTable head={["Semana del", "Metros"]} rows={data.map((w) => [w.tick, meters(w.distanceM)])} />
    </Panel>
  );
}

/** Marcas del eje en segundos redondos (1, 2, 5, 10...), con aire arriba y abajo. */
function timeTicks(times: number[]) {
  const min = Math.min(...times);
  const max = Math.max(...times);
  const step = [1, 2, 5, 10, 20, 30, 60, 120, 300].map((s) => s * 1000).find((s) => (max - min) / s <= 4) ?? 600_000;
  const first = Math.floor((min - 1) / step) * step;
  const last = Math.ceil((max + 1) / step) * step;
  return Array.from({ length: (last - first) / step + 1 }, (_, i) => first + i * step);
}
const axisTime = (ms: number) => `${Math.floor(ms / 60_000)}:${String((ms / 1000) % 60).padStart(2, "0")}`;

export type Trial = Progress["trials"][number];
const eventKey = (t: Trial) => `${t.stroke}-${t.distanceM}-${t.poolLengthM}`;
export const eventName = (t: Trial) => `${t.distanceM} m ${STROKE_LABEL[t.stroke].toLowerCase()}, piscina de ${t.poolLengthM} m`;

/** `action` añade algo al final de cada tiempo de la tabla, como eliminarlo. */
export function TimesPanel({ trials, action }: { trials: Trial[]; action?: (trial: Trial) => React.ReactNode }) {
  // Cada prueba por separado: los tiempos en 25 m y en 50 m no se comparan.
  const events = [...new Map(trials.map((t) => [eventKey(t), t])).values()].sort(
    (a, b) => a.stroke.localeCompare(b.stroke) || a.distanceM - b.distanceM || a.poolLengthM - b.poolLengthM,
  );
  const [selected, setSelected] = useState("");
  const event = events.find((e) => eventKey(e) === selected) ?? events.at(-1);
  if (!event) {
    return (
      <Panel title="Tiempos">
        <p className="text-muted-foreground">Todavía no hay tiempos registrados.</p>
      </Panel>
    );
  }
  const data = trials
    .filter((t) => eventKey(t) === eventKey(event))
    .map((t) => ({ ...t, label: shortDay(t.swumOn) }));
  const best = data.reduce((a, b) => (b.timeMs < a.timeMs ? b : a));
  const gain = data[0].timeMs - best.timeMs;
  const ticks = timeTicks(data.map((t) => t.timeMs));

  return (
    <Panel title="Tiempos">
      <NativeSelect aria-label="Prueba" value={eventKey(event)} onChange={(e) => setSelected(e.target.value)}>
        {events.map((e) => (
          <option key={eventKey(e)} value={eventKey(e)}>
            {eventName(e)}
          </option>
        ))}
      </NativeSelect>
      <p className="mt-4 font-heading text-4xl leading-none font-semibold">{swimTime(best.timeMs)}</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Mejor marca, {shortDay(best.swumOn)}
        {gain > 0 && `. ${swimTime(gain)} s menos que el primer registro.`}
      </p>
      {data.length > 1 && (
        <div className="mt-4 h-48">
          <ResponsiveContainer>
            <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }} accessibilityLayer>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="label" {...axis} minTickGap={16} />
              <YAxis {...axis} width={44} domain={[ticks[0], ticks.at(-1)!]} ticks={ticks} interval={0} tickFormatter={axisTime} />
              <Tooltip cursor={{ stroke: "var(--input)" }} content={<ChartTip format={swimTime} />} />
              <Line
                dataKey="timeMs"
                type="linear"
                stroke="var(--primary)"
                strokeWidth={2}
                dot={{ r: 4, fill: "var(--primary)", stroke: "var(--card)", strokeWidth: 2 }}
                activeDot={{ r: 6, stroke: "var(--card)", strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      <p className="mt-2 text-sm text-muted-foreground">Cuanto más abajo, más rápido.</p>
      <DataTable
        label={action ? "Ver y eliminar tiempos" : undefined}
        head={["Fecha", "Tiempo"]}
        rows={data.toReversed().map((t) => [t.label, swimTime(t.timeMs)])}
        actions={action && data.toReversed().map(action)}
      />
    </Panel>
  );
}

const DataTable = ({ label = "Ver como tabla", head, rows, actions }: {
  label?: string;
  head: string[];
  rows: string[][];
  /** Una por fila, en una columna aparte. */
  actions?: React.ReactNode[];
}) => (
  <details className="mt-3">
    <summary className="cursor-pointer text-sm font-medium text-primary">{label}</summary>
    <Table className="mt-2">
      <TableHeader>
        <TableRow>
          {head.map((h, i) => (
            <TableHead key={h} className={i ? "text-right" : undefined}>
              {h}
            </TableHead>
          ))}
          {actions && (
            <TableHead className="w-12">
              <span className="sr-only">Acciones</span>
            </TableHead>
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, r) => (
          <TableRow key={r}>
            {row.map((cell, i) => (
              <TableCell key={i} className={i ? "text-right tabular-nums" : undefined}>
                {cell}
              </TableCell>
            ))}
            {actions && <TableCell className="py-1 text-right">{actions[r]}</TableCell>}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  </details>
);

export function SkillsPanel({ progress, onToggle }: {
  progress: Progress;
  onToggle?: (skillId: string, achieved: boolean) => void;
}) {
  const { skills, member, levelHistory } = progress;
  const groups = [...new Set(skills.map((s) => s.levelId))].map((id) => skills.filter((s) => s.levelId === id));
  return (
    <Panel
      title="Objetivos por nivel"
      note={levelHistory.length ? `En ${levelHistory.at(-1)!.levelName} desde el ${shortDay(levelHistory.at(-1)!.changedOn)}` : undefined}
    >
      <div className="grid gap-2">
        {groups.map((group) => {
          const done = group.filter((s) => s.achievedOn).length;
          return (
            <details key={group[0].levelId} open={group[0].levelId === member.levelId} className="rounded-lg border px-3 py-2">
              <summary className="cursor-pointer font-medium">
                {group[0].levelName}
                <span className="ml-2 text-sm font-normal text-muted-foreground">
                  {done} de {group.length}
                </span>
              </summary>
              <ul className="mt-2 grid gap-1 pb-1">
                {group.map((s) => (
                  <li key={s.id}>
                    <label className="flex min-h-9 items-center gap-3">
                      {onToggle ? (
                        <input
                          type="checkbox"
                          className="size-5 accent-[var(--ok)]"
                          checked={Boolean(s.achievedOn)}
                          onChange={(e) => onToggle(s.id, e.target.checked)}
                        />
                      ) : s.achievedOn ? (
                        <Check className="size-5 text-ok" aria-label="Logrado" />
                      ) : (
                        <span className="size-5 rounded-full border border-dashed border-input" role="img" aria-label="Pendiente" />
                      )}
                      <span className="flex-1">{s.name}</span>
                      {s.achievedOn && <span className="text-sm text-muted-foreground">{shortDay(s.achievedOn)}</span>}
                    </label>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </Panel>
  );
}

export function PlanPanel({ plan, detailed = false }: { plan: Progress["plan"]; detailed?: boolean }) {
  if (!plan) {
    return (
      <Panel title="Plan de entrenamiento">
        <p className="text-muted-foreground">Sin plan asignado.</p>
      </Panel>
    );
  }
  const done = plan.workouts.filter((w) => w.doneOn).length;
  const next = plan.workouts.find((w) => !w.doneOn);
  const weeks = [...new Set(plan.workouts.map((w) => w.week))];
  return (
    <Panel title={plan.name} note={plan.goal ?? undefined}>
      <p>
        {done} de {plan.workouts.length} entrenamientos hechos, desde el {shortDay(plan.startsOn)}
      </p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted" role="presentation">
        <div className="h-full rounded-full bg-primary" style={{ width: `${(done / plan.workouts.length) * 100}%` }} />
      </div>
      {next ? (
        <div className="mt-4 rounded-lg bg-muted p-3">
          <p className="text-sm text-muted-foreground">Siguiente: semana {next.week}, día {next.day}</p>
          <p className="text-lg font-semibold">
            {next.title}, {meters(next.distanceM)}
          </p>
          {next.description && <p>{next.description}</p>}
        </div>
      ) : (
        <p className="mt-4 font-medium text-ok">Plan completado.</p>
      )}
      {detailed && (
        <ol className="mt-5 grid gap-4">
          {weeks.map((week) => (
            <li key={week}>
              <h3 className="text-lg">Semana {week}</h3>
              <ul className="mt-1 divide-y">
                {plan.workouts
                  .filter((w) => w.week === week)
                  .map((w) => (
                    <li key={w.id} className="flex items-baseline justify-between gap-4 py-2">
                      <span>
                        {w.title}, {meters(w.distanceM)}
                        {w.description && <span className="block text-sm text-muted-foreground">{w.description}</span>}
                      </span>
                      <span className={w.doneOn ? "text-sm whitespace-nowrap text-ok" : "text-sm whitespace-nowrap text-muted-foreground"}>
                        {w.doneOn ? `Hecho el ${shortDay(w.doneOn)}` : "Pendiente"}
                      </span>
                    </li>
                  ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
