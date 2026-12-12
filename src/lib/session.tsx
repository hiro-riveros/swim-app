"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { Role } from "@/shared/schemas";
import { ask, client } from "./api";

type Membership = {
  clubId: string;
  clubName: string;
  timezone: string;
  memberId: string;
  fullName: string;
  role: Role;
};
type Session = Membership & { memberships: Membership[]; switchClub: (clubId: string) => void };

const SessionContext = createContext<Session | null>(null);
const STORAGE_KEY = "swim-app.club";

export const useMe = () => useQuery({ queryKey: ["me"], queryFn: () => ask(client.api.me.$get()) });

export function SessionProvider({ memberships, children }: { memberships: Membership[]; children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [clubId, setClubId] = useState(() => localStorage.getItem(STORAGE_KEY));
  const current = memberships.find((m) => m.clubId === clubId) ?? memberships[0];
  const switchClub = useCallback(
    (id: string) => {
      localStorage.setItem(STORAGE_KEY, id);
      setClubId(id);
      queryClient.removeQueries({ queryKey: ["club"] });
    },
    [queryClient],
  );
  const value = useMemo(() => ({ ...current, memberships, switchClub }), [current, memberships, switchClub]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession necesita SessionProvider");
  return session;
}
