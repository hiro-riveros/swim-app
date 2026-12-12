"use client";

import { Field, Loaded, PageHeader } from "@/components/common";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ask, clubApi } from "@/lib/api";
import { usePools } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { poolInput } from "@/shared/schemas";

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
          onSubmit={async (form) => {
            const parsed = poolInput.safeParse({
              name: form.get("name"),
              lengthM: Number(form.get("lengthM")),
              laneCount: Number(form.get("laneCount")),
              opensAt: form.get("opensAt"),
              closesAt: form.get("closesAt"),
            });
            if (!parsed.success) throw new Error(parsed.error.issues[0].message);
            await ask(clubApi.pools.$post({ param: { clubId }, json: parsed.data }));
          }}
        >
          <Field label="Nombre">{(id) => <Input id={id} name="name" required maxLength={120} />}</Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Largo (metros)">
              {(id) => <Input id={id} name="lengthM" type="number" min={10} max={50} defaultValue={25} required />}
            </Field>
            <Field label="Cantidad de pistas">
              {(id) => <Input id={id} name="laneCount" type="number" min={1} max={12} defaultValue={6} required />}
            </Field>
            <Field label="Abre">{(id) => <Input id={id} name="opensAt" type="time" defaultValue="07:00" required />}</Field>
            <Field label="Cierra">{(id) => <Input id={id} name="closesAt" type="time" defaultValue="21:00" required />}</Field>
          </div>
        </FormDialog>
      </PageHeader>
      <Loaded query={pools} empty="Todavía no hay piscinas.">
        {(rows) => (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((p) => (
              <li key={p.id} className="rounded-xl border bg-card p-5">
                <h2 className="text-2xl">{p.name}</h2>
                <p className="mt-1 text-muted-foreground">
                  {p.lengthM} m, {p.lanes.length} {p.lanes.length === 1 ? "pista" : "pistas"}
                </p>
                <p className="text-muted-foreground">
                  Abre de {p.opensAt} a {p.closesAt}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </>
  );
}
