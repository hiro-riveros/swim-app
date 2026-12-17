"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Pencil, X } from "lucide-react";
import { levelColor, Field, Loaded, PageHeader } from "@/components/common";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ask } from "@/lib/api";
import { useLevels } from "@/lib/queries";
import { useSession } from "@/lib/session";

type Level = NonNullable<ReturnType<typeof useLevels>["data"]>[number];

const nameIn = (form: FormData) => ({ name: String(form.get("name")) });

export default function LevelsPage() {
  const { clubId } = useSession();
  const levels = useLevels();
  const queryClient = useQueryClient();
  const reorder = useMutation({
    mutationFn: (ids: string[]) => ask(api.PUT("/api/clubs/{clubId}/levels/order", { params: { path: { clubId } }, body: { ids } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["club", clubId] }),
  });
  const move = (rows: Level[], from: number, to: number) => {
    const ids = rows.map((l) => l.id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    reorder.mutate(ids);
  };
  return (
    <>
      <PageHeader title="Niveles y objetivos" note="Del más inicial al más avanzado">
        <FormDialog
          trigger={<Button size="lg">Añadir nivel</Button>}
          title="Añadir nivel"
          description="Se añade como el más avanzado. Después puedes moverlo."
          submit="Crear nivel"
          success="Nivel creado"
          onSubmit={(form) => ask(api.POST("/api/clubs/{clubId}/levels", { params: { path: { clubId } }, body: nameIn(form) }))}
        >
          <Field label="Nombre">{(id) => <Input id={id} name="name" required maxLength={120} />}</Field>
        </FormDialog>
      </PageHeader>
      <Loaded query={levels} empty="Todavía no hay niveles.">
        {(rows) => (
          <ol className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {rows.map((level, i) => (
              <li key={level.id} className="flex flex-col overflow-hidden rounded-xl border bg-card">
                <div className="flex items-center gap-1 py-3 pr-2 pl-4" style={levelColor(level.name, rows)}>
                  <h2 className="min-w-0 flex-1 text-2xl">{level.name}</h2>
                  <MoveButton
                    label={`Mover ${level.name} antes`}
                    disabled={i === 0 || reorder.isPending}
                    onClick={() => move(rows, i, i - 1)}
                  >
                    <ChevronLeft />
                  </MoveButton>
                  <MoveButton
                    label={`Mover ${level.name} después`}
                    disabled={i === rows.length - 1 || reorder.isPending}
                    onClick={() => move(rows, i, i + 1)}
                  >
                    <ChevronRight />
                  </MoveButton>
                </div>
                <ul className="flex-1 divide-y px-4 py-1">
                  {level.skills.map((s) => (
                    <Skill key={s.id} skill={s} />
                  ))}
                  {level.skills.length === 0 && <li className="py-3 text-muted-foreground">Sin objetivos todavía.</li>}
                </ul>
                <div className="flex flex-wrap gap-2 border-t p-3">
                  <FormDialog
                    trigger={
                      <Button variant="outline" aria-label={`Añadir objetivo a ${level.name}`}>
                        Añadir objetivo
                      </Button>
                    }
                    title={`Objetivo para ${level.name}`}
                    submit="Añadir objetivo"
                    success="Objetivo añadido"
                    onSubmit={(form) =>
                      ask(api.POST("/api/clubs/{clubId}/levels/{id}/skills", { params: { path: { clubId, id: level.id } }, body: nameIn(form) }))
                    }
                  >
                    <Field label="Qué debe lograr">
                      {(id) => <Input id={id} name="name" required maxLength={120} placeholder="50 m espalda sin parar" />}
                    </Field>
                  </FormDialog>
                  <EditLevel level={level} />
                </div>
              </li>
            ))}
          </ol>
        )}
      </Loaded>
    </>
  );
}

// Hereda el color del encabezado, que cambia con cada nivel.
const MoveButton = ({ label, disabled, onClick, children }: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) => (
  <button
    type="button"
    aria-label={label}
    disabled={disabled}
    onClick={onClick}
    className="grid size-8 shrink-0 place-items-center rounded-lg hover:bg-current/15 focus-visible:outline-2 focus-visible:outline-current disabled:opacity-35 [&_svg]:size-5"
  >
    {children}
  </button>
);

function EditLevel({ level }: { level: Level }) {
  const { clubId } = useSession();
  const param = { clubId, id: level.id };
  return (
    <FormDialog
      trigger={
        <Button variant="outline" aria-label={`Editar ${level.name}`}>
          Editar
        </Button>
      }
      title={`Editar ${level.name}`}
      submit="Guardar cambios"
      success="Nivel guardado"
      onSubmit={(form) => ask(api.PATCH("/api/clubs/{clubId}/levels/{id}", { params: { path: param }, body: nameIn(form) }))}
      footer={(close) => (
        <FormDialog
          trigger={<Button variant="destructive">Eliminar nivel</Button>}
          title={`¿Eliminar ${level.name}?`}
          description="Se borra con sus objetivos. Solo se puede si nadie está ni ha estado en él y no lo usa ninguna clase ni plan."
          submit="Eliminar nivel"
          success="Nivel eliminado"
          destructive
          onSubmit={async () => {
            await ask(api.DELETE("/api/clubs/{clubId}/levels/{id}", { params: { path: param } }));
            close();
          }}
        />
      )}
    >
      <Field label="Nombre">
        {(id) => <Input id={id} name="name" defaultValue={level.name} required maxLength={120} />}
      </Field>
    </FormDialog>
  );
}

function Skill({ skill }: { skill: Level["skills"][number] }) {
  const { clubId } = useSession();
  const param = { clubId, skillId: skill.id };
  return (
    <li className="flex items-center justify-between gap-1 py-1.5">
      <span className="min-w-0 flex-1">{skill.name}</span>
      <FormDialog
        trigger={
          <Button variant="ghost" size="icon-sm" aria-label={`Corregir «${skill.name}»`}>
            <Pencil />
          </Button>
        }
        title="Corregir objetivo"
        description="Quienes ya lo lograron lo conservan."
        submit="Guardar cambios"
        success="Objetivo guardado"
        onSubmit={(form) => ask(api.PATCH("/api/clubs/{clubId}/levels/skills/{skillId}", { params: { path: param }, body: nameIn(form) }))}
      >
        <Field label="Qué debe lograr">
          {(id) => <Input id={id} name="name" defaultValue={skill.name} required maxLength={120} />}
        </Field>
      </FormDialog>
      <FormDialog
        trigger={
          <Button variant="ghost" size="icon-sm" aria-label={`Quitar «${skill.name}»`}>
            <X />
          </Button>
        }
        title={`¿Quitar «${skill.name}»?`}
        description="También se borra de los nadadores que ya lo habían logrado."
        submit="Quitar objetivo"
        success="Objetivo quitado"
        destructive
        onSubmit={() => ask(api.DELETE("/api/clubs/{clubId}/levels/skills/{skillId}", { params: { path: param } }))}
      />
    </li>
  );
}
