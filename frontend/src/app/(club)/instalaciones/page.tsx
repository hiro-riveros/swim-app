"use client";

import { Field, Loaded, PageHeader } from "@/components/common";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ask } from "@/lib/api";
import { usePools } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { poolInput } from "@/lib/schemas";

type Pool = NonNullable<ReturnType<typeof usePools>["data"]>[number];

export default function PoolsPage() {
  const { clubId } = useSession();
  const pools = usePools();
  return (
    <>
      <PageHeader title="Piscinas">
        <FormDialog
          trigger={<Button size="lg">Añadir piscina</Button>}
          title="Añadir piscina"
          submit="Crear piscina"
          success="Piscina creada"
          onSubmit={(form) => ask(api.POST("/api/clubs/{clubId}/pools", { params: { path: { clubId } }, body: readPool(form) }))}
        >
          <PoolFields />
        </FormDialog>
      </PageHeader>
      <Loaded query={pools} empty="Todavía no hay piscinas.">
        {(rows) => (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((p) => (
              <li key={p.id} className="flex items-start justify-between gap-3 rounded-xl border bg-card p-5">
                <div>
                  <h2 className="text-2xl">{p.name}</h2>
                  <p className="mt-1 text-muted-foreground">
                    {p.lengthM} m, {p.lanes.length} {p.lanes.length === 1 ? "pista" : "pistas"}
                  </p>
                  <p className="text-muted-foreground">
                    Abre de {p.opensAt} a {p.closesAt}
                  </p>
                </div>
                <EditPool pool={p} />
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </>
  );
}

function EditPool({ pool }: { pool: Pool }) {
  const { clubId } = useSession();
  const param = { clubId, id: pool.id };
  return (
    <FormDialog
      trigger={
        <Button variant="outline" aria-label={`Editar ${pool.name}`}>
          Editar
        </Button>
      }
      title={`Editar ${pool.name}`}
      description="Si una clase en curso quedara fuera del horario o sin pista, te avisaremos y no se guardará nada."
      submit="Guardar cambios"
      success="Piscina guardada"
      onSubmit={(form) => ask(api.PUT("/api/clubs/{clubId}/pools/{id}", { params: { path: param }, body: readPool(form) }))}
      footer={(close) => (
        <FormDialog
          trigger={<Button variant="destructive">Eliminar piscina</Button>}
          title={`¿Eliminar ${pool.name}?`}
          description="Solo se puede si nunca ha tenido clases."
          submit="Eliminar piscina"
          success="Piscina eliminada"
          destructive
          onSubmit={async () => {
            await ask(api.DELETE("/api/clubs/{clubId}/pools/{id}", { params: { path: param } }));
            close();
          }}
        />
      )}
    >
      <PoolFields pool={pool} />
    </FormDialog>
  );
}

function readPool(form: FormData) {
  const parsed = poolInput.safeParse({
    name: form.get("name"),
    lengthM: Number(form.get("lengthM")),
    laneCount: Number(form.get("laneCount")),
    opensAt: form.get("opensAt"),
    closesAt: form.get("closesAt"),
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  return parsed.data;
}

function PoolFields({ pool }: { pool?: Pool }) {
  return (
    <>
      <Field label="Nombre">
        {(id) => <Input id={id} name="name" defaultValue={pool?.name} required maxLength={120} />}
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Largo (metros)">
          {(id) => <Input id={id} name="lengthM" type="number" min={10} max={50} defaultValue={pool?.lengthM ?? 25} required />}
        </Field>
        <Field label="Cantidad de pistas">
          {(id) => (
            <Input id={id} name="laneCount" type="number" min={1} max={12} defaultValue={pool?.lanes.length ?? 6} required />
          )}
        </Field>
        <Field label="Abre">
          {(id) => <Input id={id} name="opensAt" type="time" defaultValue={pool?.opensAt ?? "07:00"} required />}
        </Field>
        <Field label="Cierra">
          {(id) => <Input id={id} name="closesAt" type="time" defaultValue={pool?.closesAt ?? "21:00"} required />}
        </Field>
      </div>
    </>
  );
}
