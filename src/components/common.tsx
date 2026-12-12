"use client";

import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function PageHeader({ title, note, children }: { title: string; note?: string; children?: React.ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div>
        <h1 className="text-3xl leading-none">{title}</h1>
        {note && <p className="mt-2 text-muted-foreground">{note}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function Panel({ title, note, className, children }: {
  title?: string;
  note?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("rounded-xl border bg-card p-4 sm:p-5", className)}>
      {title && <h2 className="text-xl leading-tight">{title}</h2>}
      {note && <p className="mt-0.5 text-sm text-muted-foreground">{note}</p>}
      <div className={cn(title && "mt-4")}>{children}</div>
    </section>
  );
}

/** Campo con etiqueta enlazada. Recibe el control como función para pasarle el id. */
export function Field({ label, hint, className, children }: {
  label: string;
  hint?: string;
  className?: string;
  children: (id: string) => React.ReactNode;
}) {
  const id = useId();
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children(id)}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Carga, error con reintento, vacío o contenido. */
export function Loaded<T>({ query, empty, children }: {
  query: { data: T | undefined; error: Error | null; isPending: boolean; refetch: () => unknown };
  empty?: React.ReactNode;
  children: (data: T) => React.ReactNode;
}) {
  if (query.data !== undefined) {
    if (empty && Array.isArray(query.data) && query.data.length === 0) return <Empty>{empty}</Empty>;
    return <>{children(query.data)}</>;
  }
  if (query.error) {
    return (
      <div role="alert" className="rounded-xl border bg-card p-6">
        <p>{query.error.message}</p>
        <Button variant="outline" className="mt-3" onClick={() => query.refetch()}>
          Reintentar
        </Button>
      </div>
    );
  }
  return (
    <div className="grid gap-3" aria-busy="true" aria-label="Cargando">
      <Skeleton className="h-16" />
      <Skeleton className="h-16" />
      <Skeleton className="h-16" />
    </div>
  );
}

export const Empty = ({ children }: { children: React.ReactNode }) => (
  <div className="rounded-xl border border-dashed border-input px-6 py-10 text-center text-muted-foreground">
    {children}
  </div>
);

const DEPTHS = [
  { background: "var(--depth-1)", color: "var(--foreground)" },
  { background: "var(--depth-2)", color: "var(--foreground)" },
  { background: "var(--depth-3)", color: "#061c28" },
  { background: "var(--depth-4)", color: "#fff" },
  { background: "var(--depth-5)", color: "#fff" },
];

/** Color de un nivel según su posición: más avanzado, más profundo. */
export function depthOf(level: string | null, levels: { name: string }[] | undefined) {
  const i = level ? (levels?.findIndex((l) => l.name === level) ?? -1) : -1;
  return i < 0 ? { background: "var(--muted)", color: "var(--foreground)" } : DEPTHS[Math.min(i, DEPTHS.length - 1)];
}

export const LevelTag = ({ level, levels }: { level: string | null; levels: { name: string }[] | undefined }) => (
  <span className="inline-block rounded-sm px-1.5 py-0.5 text-xs font-medium whitespace-nowrap" style={depthOf(level, levels)}>
    {level ?? "Sin nivel"}
  </span>
);
