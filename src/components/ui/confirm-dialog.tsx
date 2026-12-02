import { useState, type ReactNode } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Spinner } from "@/components/ui/spinner";

// ---------------------------------------------------------------------------
// Confirmação de ação que não volta atrás (regra "Carregamento e confirmação"
// do AGENTS.md): título com verbo e objeto, o efeito concreto, uma ação
// primária com o verbo e Cancelar em outline. O botão confirmado entra em
// carregamento (Spinner + gerúndio) e o diálogo só fecha quando a ação termina
// ou falha. Ação barata e reversível não usa isto: oferece "Desfazer" no toast.
// ---------------------------------------------------------------------------

/**
 * `onConfirm` devolve isto para o diálogo seguir aberto: a resposta revelou algo que a
 * pessoa resolve ali mesmo (ex.: o endereço do perfil que não deu para descobrir).
 */
export const MANTER_ABERTO = "confirm-dialog:manter-aberto";

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** "Excluir este modelo?" */
  title: string;
  /** O que muda, quanto custa, o que se perde. */
  description: ReactNode;
  /** Verbo + objeto: "Excluir modelo". Nunca "OK" ou "Sim". */
  confirmLabel: string;
  /** Gerúndio mostrado enquanto roda: "Excluindo…" */
  busyLabel: string;
  /**
   * Erro deve ser tratado aqui dentro (toast); o diálogo fecha ao terminar, a não ser
   * que a promessa devolva MANTER_ABERTO.
   */
  onConfirm: () => Promise<unknown>;
  /** Falta algo no diálogo (ex.: escolher a conta): a ação primária fica desabilitada. */
  confirmDisabled?: boolean;
  /** Botão que fecha sem agir. Troque quando "Cancelar" confundir com a ação ("Manter agendamento"). */
  cancelLabel?: string;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  busyLabel,
  onConfirm,
  confirmDisabled = false,
  cancelLabel = "Cancelar",
}: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    let fechar = true;
    try {
      fechar = (await onConfirm()) !== MANTER_ABERTO;
    } finally {
      setBusy(false);
      if (fechar) onOpenChange(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(next) => (busy ? undefined : onOpenChange(next))}>
      <AlertDialogContent aria-busy={busy}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="text-sm text-muted-foreground">{description}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy || confirmDisabled}
            data-testid="confirmar-acao"
            onClick={(event) => {
              // o Radix fecharia no clique; aqui só fecha quando a ação termina
              event.preventDefault();
              void confirm();
            }}
          >
            {busy ? <Spinner /> : null}
            {busy ? busyLabel : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
