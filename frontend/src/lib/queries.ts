import { useQuery } from "@tanstack/react-query";
import type { Role } from "@/shared/schemas";
import { ask, clubApi } from "./api";
import { useSession } from "./session";

// Todas las claves empiezan por ["club", clubId]: cambiar de club las invalida juntas.

export const useLevels = () => {
  const { clubId } = useSession();
  return useQuery({
    queryKey: ["club", clubId, "levels"],
    queryFn: () => ask(clubApi.levels.$get({ param: { clubId } })),
  });
};

export const usePools = () => {
  const { clubId } = useSession();
  return useQuery({
    queryKey: ["club", clubId, "pools"],
    queryFn: () => ask(clubApi.pools.$get({ param: { clubId } })),
  });
};

export const useMembers = (role?: Role, enabled = true) => {
  const { clubId } = useSession();
  return useQuery({
    queryKey: ["club", clubId, "members", role ?? "all"],
    queryFn: () => ask(clubApi.members.$get({ param: { clubId }, query: { role } })),
    enabled,
  });
};

export const useClasses = () => {
  const { clubId } = useSession();
  return useQuery({
    queryKey: ["club", clubId, "classes"],
    queryFn: () => ask(clubApi.classes.$get({ param: { clubId } })),
  });
};

export type SwimClass = NonNullable<ReturnType<typeof useClasses>["data"]>[number];

export const usePlans = () => {
  const { clubId } = useSession();
  return useQuery({
    queryKey: ["club", clubId, "plans"],
    queryFn: () => ask(clubApi.plans.$get({ param: { clubId } })),
  });
};

export const useAgenda = (from: string, to: string, mine = false) => {
  const { clubId } = useSession();
  return useQuery({
    queryKey: ["club", clubId, "sessions", from, to, mine],
    queryFn: () =>
      ask(clubApi.sessions.$get({ param: { clubId }, query: { from, to, mine: mine ? "1" : undefined } })),
    placeholderData: (previous) => previous,
  });
};
export type AgendaSession = NonNullable<ReturnType<typeof useAgenda>["data"]>[number];

export const useProgress = (memberId: string) => {
  const { clubId } = useSession();
  return useQuery({
    queryKey: ["club", clubId, "progress", memberId],
    queryFn: () => ask(clubApi.members[":memberId"].progress.$get({ param: { clubId, memberId } })),
  });
};
export type Progress = NonNullable<ReturnType<typeof useProgress>["data"]>;
