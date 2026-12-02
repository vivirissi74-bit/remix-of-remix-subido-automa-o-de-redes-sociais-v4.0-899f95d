import { Trash2 } from "lucide-react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Spinner } from "@/components/ui/spinner";

// ---------------------------------------------------------------------------
// Lixeira no canto da capa (padrão de excluir em todo o app; o X é só de fechar). Fica fora do link ou botão do card, que precisa ter
// `group/capa` no pai; surge ao passar o mouse, e em tela de toque fica sempre à
// vista.
//
// Dois jeitos (decisão do Samuel, 21/11/2026):
// - com `confirmar`: o X apaga o item inteiro e pergunta antes (ConfirmDialog,
//   fecha só quando a exclusão termina);
// - sem `confirmar`: o X faz uma ação barata e reversível (tirar o slide à vista)
//   na hora; quem chama oferece o "Desfazer" no toast.
// ---------------------------------------------------------------------------

export interface ConfirmacaoDaCapa {
  titulo: string;
  descricao: string;
  /** verbo + objeto: "Excluir post" */
  confirmLabel: string;
}

export function ExcluirNaCapa({
  rotulo,
  confirmar,
  pendente,
  onExcluir,
  onApontar,
}: {
  /** O que o leitor de tela anuncia e a dica do botão: "Excluir o slide 3". */
  rotulo: string;
  confirmar?: ConfirmacaoDaCapa;
  pendente: boolean;
  /** Erro tratado aqui dentro de quem chama (toast). */
  onExcluir: () => Promise<unknown>;
  /** O mouse entrou ou saiu do X (a capa para de passar os slides enquanto isso). */
  onApontar?: (sobre: boolean) => void;
}) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={pendente && !confirmar ? "Excluindo…" : rotulo}
        aria-busy={pendente || undefined}
        title={rotulo}
        data-testid="excluir-capa"
        // aria-disabled e não disabled: botão desabilitado pode não avisar a saída
        // do mouse, e a capa ficaria parada
        aria-disabled={pendente || undefined}
        onClick={() => {
          if (pendente) return;
          if (confirmar) setAberto(true);
          else void onExcluir();
        }}
        onPointerEnter={() => onApontar?.(true)}
        onPointerLeave={() => onApontar?.(false)}
        onFocus={() => onApontar?.(true)}
        onBlur={() => onApontar?.(false)}
        className="absolute right-2 top-2 z-10 inline-flex size-7 items-center justify-center rounded-full bg-white text-[var(--via-text-primary)] opacity-0 shadow-[var(--via-shadow-sm)] transition-opacity duration-[var(--via-dur)] focus-visible:opacity-100 focus-visible:shadow-[var(--via-shadow-focus)] focus-visible:outline-none group-hover/capa:opacity-100 aria-disabled:opacity-100 [@media(hover:none)]:opacity-100"
      >
        {pendente && !confirmar ? (
          <Spinner className="size-4" aria-hidden="true" />
        ) : (
          <Trash2 className="size-4" aria-hidden="true" />
        )}
      </button>
      {confirmar ? (
        <ConfirmDialog
          open={aberto}
          onOpenChange={setAberto}
          title={confirmar.titulo}
          description={<p>{confirmar.descricao}</p>}
          confirmLabel={confirmar.confirmLabel}
          busyLabel="Excluindo…"
          onConfirm={onExcluir}
        />
      ) : null}
    </>
  );
}
