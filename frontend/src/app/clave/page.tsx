"use client";

import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { toast } from "sonner";
import { AuthCard } from "@/components/auth-card";
import { Field } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { backend } from "@/lib/backend";

export default function PasswordPage() {
  return (
    <AuthCard title="Crear una clave nueva">
      <Suspense>
        <PasswordForm />
      </Suspense>
    </AuthCard>
  );
}

function PasswordForm() {
  const token = useSearchParams().get("token");
  return token ? <NewPassword token={token} /> : <RequestLink />;
}

function RequestLink() {
  const request = useMutation({
    mutationFn: async (form: FormData) => {
      const { error } = await backend().auth.requestPasswordReset({
        email: String(form.get("email")),
        redirectTo: `${location.origin}/clave`,
      });
      if (error) throw new Error("No se pudo enviar el correo. Inténtalo de nuevo.");
    },
  });
  if (request.isSuccess) {
    return (
      <p>
        Si ese correo tiene cuenta en un club, recibirás un enlace para crear tu clave. Revisa también la carpeta de
        correo no deseado.
      </p>
    );
  }
  return (
    <form
      method="post"
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        request.mutate(new FormData(e.currentTarget));
      }}
    >
      <Field label="Correo" hint="El mismo que le diste a tu club.">
        {(id) => <Input id={id} name="email" type="email" autoComplete="username" required className="h-11" />}
      </Field>
      <Button type="submit" className="h-11 text-base" disabled={request.isPending}>
        {request.isPending ? "Enviando…" : "Enviarme el enlace"}
      </Button>
      <Link href="/login" className="text-sm font-medium text-primary underline underline-offset-4">
        Volver a entrar
      </Link>
    </form>
  );
}

function NewPassword({ token }: { token: string }) {
  const router = useRouter();
  const save = useMutation({
    mutationFn: async (form: FormData) => {
      const { error } = await backend().auth.resetPassword({ token, newPassword: String(form.get("password")) });
      if (error) throw new Error("El enlace no es válido o caducó. Pide uno nuevo.");
    },
    onSuccess: () => {
      toast.success("Clave guardada. Ya puedes entrar.");
      router.replace("/login");
    },
  });
  return (
    <form
      method="post"
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(new FormData(e.currentTarget));
      }}
    >
      <Field label="Clave nueva" hint="Al menos 10 caracteres.">
        {(id) => (
          <Input id={id} name="password" type="password" autoComplete="new-password" minLength={10} required className="h-11" />
        )}
      </Field>
      <Button type="submit" className="h-11 text-base" disabled={save.isPending}>
        {save.isPending ? "Guardando…" : "Guardar clave"}
      </Button>
      <Link href="/clave" className="text-sm font-medium text-primary underline underline-offset-4">
        Pedir otro enlace
      </Link>
    </form>
  );
}
