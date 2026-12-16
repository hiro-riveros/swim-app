"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

/** Diálogo con un formulario: envía, refresca los datos del club y se cierra. */
export function FormDialog({ trigger, title, description, submit, success, destructive, onSubmit, footer, children }: {
  trigger: React.ReactNode;
  title: string;
  description?: string;
  submit: string;
  success: string;
  destructive?: boolean;
  onSubmit: (form: FormData) => Promise<unknown>;
  /** Acciones aparte del formulario, como eliminar. Recibe cómo cerrar el diálogo. */
  footer?: (close: () => void) => React.ReactNode;
  children?: React.ReactNode;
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
          <div className="flex flex-wrap justify-end gap-2">
            {destructive && (
              <DialogClose asChild>
                <Button variant="outline" size="lg">
                  Cancelar
                </Button>
              </DialogClose>
            )}
            <Button
              type="submit"
              size="lg"
              className={cn(destructive && "bg-destructive hover:bg-destructive/85")}
              disabled={save.isPending}
            >
              {save.isPending ? "Guardando…" : submit}
            </Button>
          </div>
        </form>
        {footer && <div className="border-t pt-4">{footer(() => setOpen(false))}</div>}
      </DialogContent>
    </Dialog>
  );
}
