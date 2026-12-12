"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useSession } from "@/lib/session";

/** Diálogo con un formulario: envía, refresca los datos del club y se cierra. */
export function FormDialog({ trigger, title, description, submit, success, onSubmit, children }: {
  trigger: React.ReactNode;
  title: string;
  description?: string;
  submit: string;
  success: string;
  onSubmit: (form: FormData) => Promise<unknown>;
  children: React.ReactNode;
}) {
  const { clubId } = useSession();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const save = useMutation({
    mutationFn: onSubmit,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["club", clubId] });
      toast.success(success);
      setOpen(false);
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-2xl">{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            // Un formulario dentro de otro diálogo no debe enviar el de fuera.
            e.stopPropagation();
            save.mutate(new FormData(e.currentTarget));
          }}
        >
          {children}
          <Button type="submit" size="lg" className="justify-self-end" disabled={save.isPending}>
            {save.isPending ? "Guardando…" : submit}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
