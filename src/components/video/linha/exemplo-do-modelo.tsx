import { ChevronDown } from "lucide-react";
import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { exemploDe, fichaDe, FICHA_GENERICA, type ContextoDaFaixa } from "@/lib/fichas-de-video";
import { toast } from "@/lib/toast";

// ---------------------------------------------------------------------------
// "Ver exemplo": um texto pronto do modelo escolhido, para quem não sabe por onde
// começar. É texto nosso (sem pessoa, sem marca, dentro do tamanho ideal do modelo),
// escrito do jeito que a pessoa escreveria no campo. "Usar como ponto de partida"
// só preenche o campo; com texto já escrito, troca e oferece Desfazer.
// ---------------------------------------------------------------------------

/** O exemplo do modelo neste contexto; null sem exemplo (ou modelo sem ficha própria). */
function exemploDoModelo(
  modeloId: string | null | undefined,
  contexto: ContextoDaFaixa,
): string | null {
  if (!modeloId) return null;
  const ficha = fichaDe(modeloId);
  if (ficha === FICHA_GENERICA) return null;
  return exemploDe(ficha, contexto);
}

export function ExemploDoModelo({
  modeloId,
  nome,
  contexto,
  atual,
  onUsar,
  desabilitado = false,
}: {
  modeloId: string | null | undefined;
  /** nome do modelo na tela ("Kling 4.0") */
  nome: string | null | undefined;
  contexto: ContextoDaFaixa;
  /** o que está no campo agora (para o Desfazer) */
  atual: string;
  onUsar: (texto: string) => void;
  desabilitado?: boolean;
}) {
  // o campo de agora, para o Desfazer do toast (clicado segundos depois)
  const campo = useRef(atual);
  useEffect(() => {
    campo.current = atual;
  });
  const exemplo = exemploDoModelo(modeloId, contexto);
  if (!exemplo) return null;
  const usar = () => {
    const antes = atual;
    onUsar(exemplo);
    if (antes.trim()) {
      toast.success("O exemplo entrou no lugar do seu texto.", {
        duration: 8000,
        action: {
          label: "Desfazer",
          onClick: () => {
            // a pessoa já mexeu no exemplo: voltar apagaria o que ela escreveu depois
            if (campo.current !== exemplo) {
              toast.info("O texto mudou depois do exemplo. Nada foi desfeito.");
              return;
            }
            onUsar(antes);
          },
        },
      });
    }
  };
  return (
    <Collapsible>
      <CollapsibleTrigger
        className="group inline-flex cursor-pointer items-center gap-1 text-sm font-medium text-[var(--via-text-primary)] underline-offset-2 hover:underline focus-visible:shadow-[var(--via-shadow-focus)] focus-visible:outline-none"
        data-testid="linha-ver-exemplo"
      >
        {nome ? `Ver um exemplo para o ${nome}` : "Ver um exemplo"}
        <ChevronDown
          aria-hidden="true"
          className="size-3.5 transition-transform group-data-[state=open]:rotate-180"
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-2 pt-1.5">
        <p
          className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-[12px] border border-[var(--via-border-soft)] bg-[var(--via-navy-04)] px-3 py-2.5 text-sm text-[var(--via-text-body)]"
          data-testid="linha-exemplo-texto"
        >
          {exemplo}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={desabilitado}
          onClick={usar}
          data-testid="linha-usar-exemplo"
        >
          {atual.trim() ? "Trocar o meu texto por este" : "Usar como ponto de partida"}
        </Button>
      </CollapsibleContent>
    </Collapsible>
  );
}
