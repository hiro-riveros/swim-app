import { useQuery } from "@tanstack/react-query";
import type { Role } from "@/lib/schemas";
import { api, ask } from "./api";
import { useSession } from "./session";

// Todas las claves empiezan por ["club", clubId]: cambiar de club las invalida juntas.

export const useLevels = () => {
  const { clubId } = useSession();
  return useQuery({
    queryKey: ["club", clubId, "levels"],
    queryFn: () => ask(api.GET("/api/clubs/{clubId}/levels", { params: { path: { clubId } } })),
  });
};

export const usePools = () => {
  const { clubId } = useSession();
  return useQuery({
    queryKey: ["club", clubId, "pools"],
    queryFn: () => ask(api.GET("/api/clubs/{clubId}/pools", { params: { path: { clubId } } })),
  });
};

export const useMembers = (role?: Role, enabled = true) => {
  const { clubId } = useSession();
  return useQuery({
    queryKey: ["club", clubId, "members", role ?? "all"],
    queryFn: () => ask(api.GET("/api/clubs/{clubId}/members", { params: { path: { clubId }, query: { role } } })),
    enabled,
  });
};

export const useClasses = () => {
  const { clubId } = useSession();
  return useQuery({
    queryKey: ["club", clubId, "classes"],
    queryFn: () => ask(api.GET("/api/clubs/{clubId}/classes", { params: { path: { clubId } } })),
  });
};

export type SwimClass = NonNullable<ReturnType<typeof useClasses>["data"]>[number];

export const usePlans = () => {
  const { clubId } = useSession();
  return useQuery({
    queryKey: ["club", clubId, "plans"],
    queryFn: () => ask(api.GET("/api/clubs/{clubId}/plans", { params: { path: { clubId } } })),
  });
};

export const useAgenda = (from: string, to: string, mine = false) => {
  const { clubId } = useSession();
  return useQuery({
    queryKey: ["club", clubId, "sessions", from, to, mine],
    queryFn: () =>
      ask(api.GET("/api/clubs/{clubId}/sessions", { params: { path: { clubId }, query: { from, to, mine: mine ? "1" : undefined } } })),
    placeholderData: (previous) => previous,
  });
};
export type AgendaSession = NonNullable<ReturnType<typeof useAgenda>["data"]>[number];

export const useProgress = (memberId: string) => {
  const { clubId } = useSession();
  return useQuery({
    queryKey: ["club", clubId, "progress", memberId],
    queryFn: () => ask(api.GET("/api/clubs/{clubId}/members/{memberId}/progress", { params: { path: { clubId, memberId } } })),
  });
};
export type Progress = NonNullable<ReturnType<typeof useProgress>["data"]>;
