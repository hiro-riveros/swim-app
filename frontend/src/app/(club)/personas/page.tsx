"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Empty, Field, LevelTag, Loaded, PageHeader } from "@/components/common";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ask, clubApi } from "@/lib/api";
import { ROLE_LABEL } from "@/lib/format";
import { useLevels, useMembers } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { type Role, ROLES } from "@/shared/schemas";

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export default function PeoplePage() {
  const { clubId, role, memberId } = useSession();
  const isAdmin = role === "admin";
  const [filter, setFilter] = useState<Role>("swimmer");
  const [search, setSearch] = useState("");
  const members = useMembers(filter);
  const levels = useLevels().data;
  const queryClient = useQueryClient();
  const setActive = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      ask(clubApi.members[":id"].$patch({ param: { clubId, id }, json: { active } })),
    onSuccess: (_, { active }) => {
      queryClient.invalidateQueries({ queryKey: ["club", clubId, "members"] });
      toast.success(active ? "Ficha activada" : "Ficha desactivada. Ya no puede entrar al club.");
    },
  });

  return (
    <>
      <PageHeader title={isAdmin ? "Personas" : "Nadadores"}>{isAdmin && <NewMember />}</PageHeader>
      <div className="mb-4 flex flex-wrap gap-2">
        <Input
          type="search"
          aria-label="Buscar por nombre"
          placeholder="Buscar por nombre"
          className="max-w-64 bg-card"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {isAdmin && (
          <NativeSelect aria-label="Rol" value={filter} onChange={(e) => setFilter(e.target.value as Role)} className="bg-card">
            <option value="swimmer">Nadadores</option>
            <option value="coach">Entrenadores</option>
            <option value="admin">Administración</option>
          </NativeSelect>
        )}
      </div>
      <Loaded query={members} empty="Todavía no hay nadie aquí.">
        {(rows) => {
          const shown = rows.filter((m) => (isAdmin || m.active) && fold(m.fullName).includes(fold(search)));
          if (shown.length === 0) return <Empty>Nadie coincide con «{search}».</Empty>;
          return (
            <div className="overflow-x-auto rounded-xl border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Nombre</TableHead>
                    {filter === "swimmer" && <TableHead>Nivel</TableHead>}
                    {isAdmin && <TableHead>Cuenta</TableHead>}
                    {isAdmin && <TableHead className="pr-4 text-right">Ficha</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell className={cn("pl-4 text-base font-medium", !m.active && "text-muted-foreground")}>
                        {m.role === "swimmer" ? (
                          <Link href={`/personas/${m.id}`} className="underline decoration-input underline-offset-4 hover:decoration-primary">
                            {m.fullName}
                          </Link>
                        ) : (
                          m.fullName
                        )}
                        {!m.active && " (inactiva)"}
                      </TableCell>
                      {filter === "swimmer" && (
                        <TableCell>
                          <LevelTag level={m.levelName} levels={levels} />
                        </TableCell>
                      )}
                      {isAdmin && (
                        <TableCell>{m.email ?? (m.active ? <NewAccount id={m.id} name={m.fullName} /> : "Sin cuenta")}</TableCell>
                      )}
                      {isAdmin && (
                        <TableCell className="pr-4 text-right whitespace-nowrap">
                          <EditMember id={m.id} name={m.fullName} isSelf={m.id === memberId} />
                          {m.id !== memberId && (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`${m.active ? "Desactivar" : "Activar"} a ${m.fullName}`}
                              disabled={setActive.isPending}
                              onClick={() => setActive.mutate({ id: m.id, active: !m.active })}
                            >
                              {m.active ? "Desactivar" : "Activar"}
                            </Button>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          );
        }}
      </Loaded>
    </>
  );
}

function NewMember() {
  const { clubId } = useSession();
  const levels = useLevels().data ?? [];
  const [role, setRole] = useState<Role>("swimmer");
  return (
    <FormDialog
      trigger={<Button size="lg">Añadir persona</Button>}
      title="Añadir persona"
      description="Crea su ficha. La cuenta para entrar es opcional y se añade después."
      submit="Crear ficha"
      success="Ficha creada"
      onSubmit={(form) =>
        ask(
          clubApi.members.$post({
            param: { clubId },
            json: { fullName: String(form.get("fullName")), role, levelId: String(form.get("levelId") ?? "") || null },
          }),
        )
      }
    >
      <Field label="Nombre y apellido">{(id) => <Input id={id} name="fullName" required maxLength={120} />}</Field>
      <Field label="Rol">
        {(id) => (
          <NativeSelect id={id} className="w-full" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {ROLES.toReversed().map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      {role === "swimmer" && (
        <Field label="Nivel">
          {(id) => (
            <NativeSelect id={id} name="levelId" className="w-full">
              <option value="">Sin nivel</option>
              {levels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
      )}
    </FormDialog>
  );
}

function EditMember({ id, name, isSelf }: { id: string; name: string; isSelf: boolean }) {
  const { clubId } = useSession();
  const param = { clubId, id };
  return (
    <FormDialog
      trigger={
        <Button variant="ghost" size="sm" aria-label={`Editar a ${name}`}>
          Editar
        </Button>
      }
      title={`Editar a ${name}`}
      submit="Guardar cambios"
      success="Ficha guardada"
      onSubmit={(form) =>
        ask(clubApi.members[":id"].$patch({ param, json: { fullName: String(form.get("fullName")) } }))
      }
      footer={
        isSelf
          ? undefined
          : (close) => (
              <FormDialog
                trigger={<Button variant="destructive">Eliminar ficha</Button>}
                title={`¿Eliminar a ${name}?`}
                description="Se borran para siempre su ficha, asistencias, tiempos, objetivos y cuenta de acceso. Si solo deja el club, desactiva su ficha: conserva el historial."
                submit="Eliminar para siempre"
                success="Ficha eliminada"
                destructive
                onSubmit={async (form) => {
                  if (String(form.get("confirm")).trim() !== name) throw new Error(`Escribe «${name}» para confirmar`);
                  const { accountLeft } = await ask(clubApi.members[":id"].$delete({ param }));
                  close();
                  if (accountLeft) toast.warning("Su cuenta de acceso no se pudo borrar. Ya no entra en ningún club.");
                }}
              >
                <Field label={`Para confirmar, escribe «${name}»`}>
                  {(fid) => <Input id={fid} name="confirm" required autoComplete="off" />}
                </Field>
              </FormDialog>
            )
      }
    >
      <Field label="Nombre y apellido">
        {(fid) => <Input id={fid} name="fullName" defaultValue={name} required maxLength={120} />}
      </Field>
    </FormDialog>
  );
}

function NewAccount({ id, name }: { id: string; name: string }) {
  const { clubId } = useSession();
  return (
    <FormDialog
      trigger={
        <Button variant="outline" size="sm" aria-label={`Crear cuenta para ${name}`}>
          Crear cuenta
        </Button>
      }
      title={`Cuenta para ${name}`}
      description="Podrá entrar con este correo. Para poner su clave, en la pantalla de acceso debe pulsar «Crea una nueva»."
      submit="Crear cuenta"
      success="Cuenta creada. Avísale de que ya puede crear su clave."
      onSubmit={(form) =>
        ask(clubApi.members[":id"].account.$post({ param: { clubId, id }, json: { email: String(form.get("email")) } }))
      }
    >
      <Field label="Correo">{(fid) => <Input id={fid} name="email" type="email" required />}</Field>
    </FormDialog>
  );
}
