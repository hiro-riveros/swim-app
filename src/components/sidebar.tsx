"use client";

import {
  Building2,
  CalendarDays,
  ChartColumn,
  ClipboardList,
  LogOut,
  type LucideIcon,
  Medal,
  Menu,
  Repeat,
  Sun,
  TrendingUp,
  Users,
  Waves,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useState } from "react";
import { LaneMark } from "@/components/common";
import { Dialog, DialogOverlay, DialogPortal, DialogTrigger } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { ROLE_LABEL } from "@/lib/format";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import type { Role } from "@/shared/schemas";

type Item = { href: string; label: string; icon: LucideIcon };

/** Primero lo de cada día; `settings` es lo que se configura una vez. */
const NAV: Record<Role, { daily: Item[]; settings?: Item[] }> = {
  admin: {
    daily: [
      { href: "/agenda", label: "Agenda", icon: CalendarDays },
      { href: "/clases", label: "Clases", icon: Repeat },
      { href: "/personas", label: "Personas", icon: Users },
      { href: "/planes", label: "Planes", icon: ClipboardList },
      { href: "/uso", label: "Uso de pistas", icon: ChartColumn },
    ],
    settings: [
      { href: "/instalaciones", label: "Piscinas", icon: Waves },
      { href: "/niveles", label: "Niveles", icon: Medal },
      { href: "/clubes", label: "Clubs", icon: Building2 },
    ],
  },
  coach: {
    daily: [
      { href: "/hoy", label: "Hoy", icon: Sun },
      { href: "/agenda", label: "Agenda", icon: CalendarDays },
      { href: "/personas", label: "Nadadores", icon: Users },
      { href: "/planes", label: "Planes", icon: ClipboardList },
    ],
  },
  swimmer: {
    daily: [
      { href: "/semana", label: "Mi semana", icon: CalendarDays },
      { href: "/plan", label: "Mi plan", icon: ClipboardList },
      { href: "/progreso", label: "Mi progreso", icon: TrendingUp },
    ],
  },
};

function useIsActive() {
  const pathname = usePathname();
  return (href: string) => pathname === href || pathname.startsWith(`${href}/`);
}

const focusRing = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sidebar-active";

/** Barra fija en pantallas anchas; en las estrechas se abre desde una franja superior. */
export function Sidebar({ onSignOut }: { onSignOut: () => void }) {
  const { clubName } = useSession();
  const [open, setOpen] = useState(false);
  return (
    <>
      <aside className="hidden w-60 shrink-0 bg-sidebar text-sidebar-foreground lg:block">
        <div className="sticky top-0 h-dvh">
          <SidebarContent onSignOut={onSignOut} />
        </div>
      </aside>
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 bg-sidebar px-2 text-sidebar-foreground lg:hidden">
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger aria-label="Abrir el menú" className={cn("grid size-11 place-items-center rounded-lg", focusRing)}>
            <Menu />
          </DialogTrigger>
          <DialogPortal>
            <DialogOverlay />
            <DialogPrimitive.Content
              aria-describedby={undefined}
              className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] bg-sidebar text-sidebar-foreground shadow-xl outline-none data-open:animate-in data-open:slide-in-from-left data-closed:animate-out data-closed:slide-out-to-left"
            >
              <DialogPrimitive.Title className="sr-only">Menú</DialogPrimitive.Title>
              <SidebarContent onSignOut={onSignOut} onNavigate={() => setOpen(false)} />
              <DialogPrimitive.Close
                aria-label="Cerrar el menú"
                className={cn("absolute top-3 right-2 grid size-11 place-items-center rounded-lg", focusRing)}
              >
                <X />
              </DialogPrimitive.Close>
            </DialogPrimitive.Content>
          </DialogPortal>
        </Dialog>
        <span className="truncate font-heading text-lg font-semibold">{clubName}</span>
      </header>
    </>
  );
}

function SidebarContent({ onSignOut, onNavigate }: { onSignOut: () => void; onNavigate?: () => void }) {
  const { role, fullName, clubId, clubName, memberships, switchClub } = useSession();
  const { daily, settings } = NAV[role];
  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className={cn("px-5 pt-6 pb-5", onNavigate && "pr-14")}>
        <LaneMark className="h-7" />
        {memberships.length > 1 ? (
          <NativeSelect
            aria-label="Club"
            value={clubId}
            onChange={(e) => switchClub(e.target.value)}
            className="mt-4 -ml-1 w-full [&_option]:text-foreground [&_select]:border-sidebar-foreground/30 [&_select]:bg-white/10 [&_select]:font-semibold [&_svg]:text-sidebar-foreground"
          >
            {memberships.map((m) => (
              <option key={m.clubId} value={m.clubId}>
                {m.clubName}
              </option>
            ))}
          </NativeSelect>
        ) : (
          <p className="mt-3 font-heading text-xl leading-tight font-semibold text-white">{clubName}</p>
        )}
      </div>
      <nav aria-label="Principal" className="flex-1 px-3">
        <NavList items={daily} onNavigate={onNavigate} />
        {settings && (
          <>
            <p className="mt-6 mb-1.5 px-3 text-sm text-sidebar-foreground/75">Configuración</p>
            <NavList items={settings} onNavigate={onNavigate} />
          </>
        )}
      </nav>
      <div className="m-3 flex items-center gap-2 border-t border-sidebar-foreground/15 px-2 pt-4 pb-1">
        <p className="min-w-0 flex-1 leading-tight">
          <span className="block truncate font-medium text-white">{fullName}</span>
          <span className="text-sm text-sidebar-foreground/75">{ROLE_LABEL[role]}</span>
        </p>
        <button
          type="button"
          onClick={onSignOut}
          className={cn("flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium hover:bg-white/10", focusRing)}
        >
          <LogOut className="size-4" aria-hidden />
          Salir
        </button>
      </div>
    </div>
  );
}

function NavList({ items, onNavigate }: { items: Item[]; onNavigate?: () => void }) {
  const isActive = useIsActive();
  return (
    <ul className="grid gap-1">
      {items.map(({ href, label, icon: Icon }) => {
        const active = isActive(href);
        return (
          <li key={href}>
            <Link
              href={href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-11 items-center gap-3 rounded-lg px-3 font-medium hover:bg-white/10",
                focusRing,
                active && "bg-sidebar-active text-foreground hover:bg-sidebar-active focus-visible:outline-white",
              )}
            >
              <Icon className="size-5 shrink-0" aria-hidden />
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Con pocas secciones, en el móvil quedan siempre a mano abajo. */
export const hasTabs = (role: Role) => !NAV[role].settings;

export function BottomTabs() {
  const { role } = useSession();
  const isActive = useIsActive();
  return (
    <nav aria-label="Secciones" className="fixed inset-x-0 bottom-0 z-30 border-t bg-card lg:hidden">
      <ul className="flex">
        {NAV[role].daily.map(({ href, label, icon: Icon }) => {
          const active = isActive(href);
          return (
            <li key={href} className="flex-1">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-15 flex-col items-center justify-center gap-0.5 text-xs font-medium text-muted-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                  active && "font-semibold text-primary",
                )}
              >
                <Icon className="size-5" aria-hidden />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
