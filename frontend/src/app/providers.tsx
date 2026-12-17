"use client";

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { ApiError } from "@/lib/api";

const onError = (error: Error) => {
  // La sesión caducó: recarga completa, para no dejar datos de nadie en memoria.
  // Al entrar, un 401 es que la clave no es correcta.
  const expired = error instanceof ApiError && error.status === 401 && window.location.pathname !== "/login";
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  if (expired) window.location.assign("/login");
};

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            // Los errores del cliente (4xx) no mejoran repitiendo.
            retry: (count, error) =>
              count < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
          },
        },
        queryCache: new QueryCache({ onError }),
        mutationCache: new MutationCache({
          onError: (error) => {
            onError(error);
            toast.error(error.message);
          },
        }),
      }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <Toaster position="top-center" richColors />
    </QueryClientProvider>
  );
}
