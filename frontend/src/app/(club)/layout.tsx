"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { Loaded } from "@/components/common";
import { BottomTabs, hasTabs, Sidebar } from "@/components/sidebar";
import { Button } from "@/components/ui/button";
import { api, ask } from "@/lib/api";
import { SessionProvider, useMe, useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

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
    await ask(api.POST("/api/auth/sign-out"));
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
  const tabs = hasTabs(useSession().role);
  const signOut = useSignOut();
  return (
    // --tabs: lo que ocupan las secciones fijas abajo en el móvil.
    <div className={cn("min-h-dvh lg:flex", tabs ? "[--tabs:3.75rem] lg:[--tabs:0px]" : "[--tabs:0px]")}>
      <Sidebar onSignOut={signOut} />
      <main className="min-w-0 flex-1 px-4 pt-6 pb-[calc(var(--tabs)+2rem)] sm:px-6 lg:px-8 lg:pt-9">
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>
      {tabs && <BottomTabs />}
    </div>
  );
}
