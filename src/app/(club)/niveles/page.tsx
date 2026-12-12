"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { depthOf, Field, Loaded, PageHeader } from "@/components/common";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ask, clubApi } from "@/lib/api";
import { useLevels } from "@/lib/queries";
import { useSession } from "@/lib/session";

export default function LevelsPage() {
  const { clubId } = useSession();
  const levels = useLevels();
  const queryClient = useQueryClient();
  const removeSkill = useMutation({
    mutationFn: (skillId: string) => ask(clubApi.levels.skills[":skillId"].$delete({ param: { clubId, skillId } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["club", clubId] }),
  });
  return (
    <>
      <PageHeader title="Niveles y objetivos" note="Del más inicial al más avanzado">
        <FormDialog
          trigger={<Button size="lg">Añadir nivel</Button>}
          title="Añadir nivel"
          description="Se añade como el más avanzado."
          submit="Crear nivel"
          success="Nivel creado"
          onSubmit={(form) => ask(clubApi.levels.$post({ param: { clubId }, json: { name: String(form.get("name")) } }))}
        >
          <Field label="Nombre">{(id) => <Input id={id} name="name" required maxLength={120} />}</Field>
        </FormDialog>
      </PageHeader>
      <Loaded query={levels} empty="Todavía no hay niveles.">
        {(rows) => (
          <ol className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {rows.map((level) => (
              <li key={level.id} className="overflow-hidden rounded-xl border bg-card">
                <h2 className="px-4 py-3 text-2xl" style={depthOf(level.name, rows)}>
                  {level.name}
                </h2>
                <ul className="divide-y px-4 py-1">
                  {level.skills.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-2 py-1.5">
                      {s.name}
                      <FormDialog
                        trigger={
                          <Button variant="ghost" size="icon-sm" aria-label={`Quitar «${s.name}»`}>
                            <X />
                          </Button>
                        }
                        title={`¿Quitar «${s.name}»?`}
                        description="También se borra de los nadadores que ya lo habían logrado."
                        submit="Quitar objetivo"
                        success="Objetivo quitado"
                        onSubmit={() => removeSkill.mutateAsync(s.id)}
                      >
                        {null}
                      </FormDialog>
                    </li>
                  ))}
                  {level.skills.length === 0 && <li className="py-3 text-muted-foreground">Sin objetivos todavía.</li>}
                </ul>
                <div className="border-t p-3">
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
                      ask(
                        clubApi.levels[":id"].skills.$post({
                          param: { clubId, id: level.id },
                          json: { name: String(form.get("name")) },
                        }),
                      )
                    }
                  >
                    <Field label="Qué debe lograr">
                      {(id) => <Input id={id} name="name" required maxLength={120} placeholder="50 m espalda sin parar" />}
                    </Field>
                  </FormDialog>
                </div>
              </li>
            ))}
          </ol>
        )}
      </Loaded>
    </>
  );
}
