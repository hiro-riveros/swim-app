import { LaneMark } from "@/components/common";

/** Fondo de las pantallas de acceso: cuatro pistas vistas desde arriba. */
export function AuthCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh md:grid-cols-[1fr_minmax(26rem,34rem)]">
      <div aria-hidden className="relative hidden grid-cols-4 overflow-hidden md:grid">
        {[1, 2, 3, 4].map((n) => (
          <div key={n} className="relative flex justify-center border-l-2 border-dashed border-white/70 pt-10 first:border-l-0" style={{ background: `var(--level-${n})` }}>
            <div className="absolute top-36 bottom-0 w-3 rounded-t-full bg-foreground/15" />
            <span className={`relative font-heading text-7xl font-semibold ${n > 3 ? "text-white" : "text-foreground"}`}>{n}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-col justify-center bg-card px-6 py-12 sm:px-12">
        <p className="flex items-center gap-2.5 font-heading text-xl font-semibold">
          <LaneMark className="h-7" />
          Swim-App
        </p>
        <h1 className="mt-6 mb-6 text-4xl leading-none">{title}</h1>
        {children}
      </div>
    </main>
  );
}
