"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Loaded } from "@/components/common";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { backend } from "@/lib/backend";
import { ROLE_LABEL } from "@/lib/format";
import { SessionProvider, useMe, useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import type { Role } from "@/shared/schemas";

const NAV: Record<Role, [href: string, label: string][]> = {
  admin: [
    ["/agenda", "Agenda"],
    ["/clases", "Clases"],
    ["/personas", "Personas"],
    ["/planes", "Planes"],
    ["/instalaciones", "Piscinas"],
    ["/niveles", "Niveles"],
    ["/uso", "Uso de pistas"],
    ["/clubes", "Clubs"],
  ],
  coach: [
    ["/hoy", "Hoy"],
    ["/agenda", "Agenda"],
    ["/personas", "Nadadores"],
    ["/planes", "Planes"],
  ],
  swimmer: [
    ["/semana", "Mi semana"],
    ["/plan", "Mi plan"],
    ["/progreso", "Mi progreso"],
  ],
};

export default function ClubLayout({ children }: { children: React.ReactNode }) {
  const me = useMe();
  return (
    <Loaded query={me}>
      {({ memberships }) =>
        memberships.length === 0 ? (
          <NoClub />
        ) : (
          <SessionProvider memberships={memberships}>
            <Shell>{children}</Shell>
          </SessionProvider>
        )
      }
    </Loaded>
  );
}

function useSignOut() {
  const router = useRouter();
  const queryClient = useQueryClient();
  return async () => {
    await backend().auth.signOut();
    queryClient.clear();
    router.replace("/login");
  };
}

function NoClub() {
  const signOut = useSignOut();
  return (
    <main className="mx-auto max-w-md px-6 py-24">
      <h1 className="text-3xl">Tu cuenta no está en ningún club activo</h1>
      <p className="mt-3 text-muted-foreground">Pide a la administración de tu club que active tu ficha.</p>
      <Button className="mt-6" onClick={signOut}>
        Salir
      </Button>
    </main>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const { role, fullName, clubId, clubName, memberships, switchClub } = useSession();
  const pathname = usePathname();
  const signOut = useSignOut();
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 bg-[var(--depth-5)] text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 px-4 sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-3 py-2.5 md:flex-none">
            {memberships.length > 1 ? (
              <NativeSelect
                aria-label="Club"
                value={clubId}
                onChange={(e) => switchClub(e.target.value)}
                className="bg-card text-foreground"
              >
                {memberships.map((m) => (
                  <option key={m.clubId} value={m.clubId}>
                    {m.clubName}
                  </option>
                ))}
              </NativeSelect>
            ) : (
              <span className="truncate font-heading text-xl font-semibold">{clubName}</span>
            )}
          </div>
          <nav aria-label="Principal" className="order-last -mx-4 w-screen overflow-x-auto px-4 sm:-mx-6 sm:px-6 md:order-none md:mx-0 md:w-auto md:flex-1 md:px-0">
            <ul className="flex gap-1">
              {NAV[role].map(([href, label]) => {
                const active = pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <li key={href}>
                    <Link
                      href={href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "block border-b-3 border-transparent px-2.5 py-3 text-sm font-medium whitespace-nowrap text-white/80 hover:text-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white",
                        active && "border-[var(--depth-2)] text-white",
                      )}
                    >
                      {label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden text-right leading-tight lg:block">
              {fullName}
              <span className="block text-xs text-white/75">{ROLE_LABEL[role]}</span>
            </span>
            <Button variant="ghost" className="text-white hover:bg-white/15 hover:text-white" onClick={signOut}>
              Salir
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}
