"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthCard } from "@/components/auth-card";
import { Field } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { backend } from "@/lib/backend";

export default function LoginPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const signIn = useMutation({
    mutationFn: async (form: FormData) => {
      const { error } = await backend().auth.signIn.email({
        email: String(form.get("email")),
        password: String(form.get("password")),
      });
      if (error) {
        throw new Error(
          error.status === 401 ? "El correo o la clave no coinciden" : "No se pudo entrar. Inténtalo de nuevo.",
        );
      }
    },
    onSuccess: () => {
      queryClient.clear();
      router.replace("/");
    },
  });

  return (
    <AuthCard title="Entrar">
      <form
        // Si se envía antes de cargar el JavaScript, la clave no debe ir en la URL.
        method="post"
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          signIn.mutate(new FormData(e.currentTarget));
        }}
      >
        <Field label="Correo">
          {(id) => <Input id={id} name="email" type="email" autoComplete="username" required className="h-11" />}
        </Field>
        <Field label="Clave">
          {(id) => (
            <Input id={id} name="password" type="password" autoComplete="current-password" required className="h-11" />
          )}
        </Field>
        <Button type="submit" className="h-11 text-base" disabled={signIn.isPending}>
          {signIn.isPending ? "Entrando…" : "Entrar"}
        </Button>
      </form>
      <p className="mt-6 text-sm text-muted-foreground">
        ¿Primera vez aquí o no recuerdas tu clave?{" "}
        <Link href="/clave" className="font-medium text-primary underline underline-offset-4">
          Crea una nueva
        </Link>
      </p>
    </AuthCard>
  );
}
