"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { Field, PageHeader } from "@/components/common";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { api, ask } from "@/lib/api";
import { ROLE_LABEL, TIMEZONE_LABEL } from "@/lib/format";
import { useSession } from "@/lib/session";
import { clubInput, TIMEZONES } from "@/lib/schemas";

export default function ClubsPage() {
  const { clubId, memberships, switchClub } = useSession();
  const queryClient = useQueryClient();
  const router = useRouter();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["me"] });
  return (
    <>
      <PageHeader title="Clubs" note="Cada club tiene sus propias personas, piscinas, niveles y clases">
        <FormDialog
          trigger={<Button size="lg">Nuevo club</Button>}
          title="Nuevo club"
          description="Quedarás como administrador/a. Después añade sus piscinas, niveles y personas."
          submit="Crear club"
          success="Club creado. Empieza por añadir una piscina."
          onSubmit={async (form) => {
            const parsed = clubInput.safeParse({ name: form.get("name"), timezone: form.get("timezone") });
            if (!parsed.success) throw new Error(parsed.error.issues[0].message);
            const club = await ask(api.POST("/api/clubs", { body: parsed.data }));
            await refresh();
            switchClub(club.id);
            router.push("/instalaciones");
          }}
        >
          <Field label="Nombre">{(id) => <Input id={id} name="name" required maxLength={120} />}</Field>
          <Field label="Hora local" hint="No se puede cambiar después: las clases se programan con ella.">
            {(id) => (
              <NativeSelect id={id} name="timezone" className="w-full">
                {TIMEZONES.map((zone) => (
                  <option key={zone} value={zone}>
                    {TIMEZONE_LABEL[zone]}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
        </FormDialog>
      </PageHeader>
      <ul className="grid gap-2">
        {memberships.map((m) => (
          <li key={m.clubId} className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border bg-card p-4">
            <div className="min-w-56 flex-1">
              <h2 className="text-2xl">{m.clubName}</h2>
              <p className="text-muted-foreground">{ROLE_LABEL[m.role]}</p>
            </div>
            <div className="flex gap-2">
              {m.role === "admin" && (
                <FormDialog
                  trigger={
                    <Button variant="outline" size="lg" aria-label={`Cambiar el nombre de ${m.clubName}`}>
                      Cambiar nombre
                    </Button>
                  }
                  title="Cambiar nombre"
                  submit="Guardar cambios"
                  success="Nombre guardado"
                  onSubmit={async (form) => {
                    await ask(api.PATCH("/api/clubs/{clubId}", { params: { path: { clubId: m.clubId } }, body: { name: String(form.get("name")) } }));
                    await refresh();
                  }}
                >
                  <Field label="Nombre">
                    {(id) => <Input id={id} name="name" defaultValue={m.clubName} required maxLength={120} />}
                  </Field>
                </FormDialog>
              )}
              {m.clubId === clubId ? (
                <p className="self-center px-2 font-medium text-primary">Estás aquí</p>
              ) : (
                <Button
                  size="lg"
                  aria-label={`Entrar en ${m.clubName}`}
                  onClick={() => {
                    switchClub(m.clubId);
                    router.push("/");
                  }}
                >
                  Entrar
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
