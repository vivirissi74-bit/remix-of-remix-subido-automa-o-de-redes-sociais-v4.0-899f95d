import { format, isValid } from "date-fns";
import { Undo2 } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { BrandIcon } from "@/components/brand-icon";
import { Button } from "@/components/ui/button";
import { SuccessBurst, SuccessCheck } from "@/components/ui/feedback";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useFlash } from "@/hooks/use-feedback";
import {
  ReferenceModelError,
  useImproveSlide,
  useModelEditBusy,
  useUndoSlide,
  type ReferenceModel,
} from "@/hooks/use-reference-models";
import { humanizeError } from "@/lib/humanize-error";
import { toast } from "@/lib/toast";

// ---------------------------------------------------------------------------
// "O que você quer melhorar neste slide?": um pedido livre sobre a planta do
// slide aberto (texto, grafismo, tamanho, papel de um bloco). A IA inclusa relê
// só este slide com o pedido e guarda a planta corrigida; a anterior fica
// guardada para o "Desfazer". Quem grava é a edge `reference-model`.
// ---------------------------------------------------------------------------

const MIN = 3;
const MAX = 600;
/** Quantas mudanças da resposta aparecem na confirmação. */
const MAX_MUDANCAS = 5;

const NO_CHANGE =
  "Não encontrei o que mudar com esse pedido. Diga de outro jeito: qual elemento e o que muda nele.";

/** A frase que a pessoa lê: o caso "a IA não mudou nada" tem texto próprio. */
function errorText(error: Error): string {
  if (error instanceof ReferenceModelError && error.code === "no_change") return NO_CHANGE;
  return humanizeError(error.message);
}

function madeAt(iso: string | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return isValid(date) ? format(date, "dd/MM 'às' HH:mm") : null;
}

export function ImproveSlide({
  model,
  slideIndex,
}: {
  model: Pick<ReferenceModel, "id" | "analysis">;
  /** índice do slide aberto, a partir de 0 */
  slideIndex: number;
}) {
  const id = useId();
  const improve = useImproveSlide(model.id);
  const undo = useUndoSlide(model.id);
  // o que está sendo gravado neste modelo agora, por aqui ou por outra ação
  const modelBusy = useModelEditBusy(model.id);
  const [pedido, setPedido] = useState("");
  const [touched, setTouched] = useState(false);
  const [undone, setUndone] = useState(false);
  /** as mudanças da melhoria feita nesta visita; melhoria antiga não tem isto */
  const [changes, setChanges] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // terminou, tem efeito: o símbolo aparece por um instante antes da linha compacta
  const [bursting, burst] = useFlash(1600);

  const text = pedido.trim();
  const invalid = text.length < MIN || text.length > MAX;
  const working = improve.isPending || undo.isPending;
  // uma alteração por vez no modelo: a segunda falharia depois da espera
  const busy = working || modelBusy !== null;
  const waitingFor = working ? null : modelBusy;
  // Estado atual depois de toda ação: a frase de resultado daqui ("Slide
  // atualizado", "A planta anterior voltou") fala da última ação. Quando outra
  // ação começa neste modelo (imagem posta ou tirada num lugar, analisar de
  // novo), ela deixa de ser verdade e sai da tela.
  useEffect(() => {
    if (!waitingFor) return;
    setUndone(false);
    setChanges(null);
    setError(null);
  }, [waitingFor]);
  const pendingUndo = model.analysis?.desfazer;
  const canUndo = pendingUndo?.slide === slideIndex;
  const undoDate = canUndo ? madeAt(pendingUndo?.em) : null;

  const fail = (cause: Error) => {
    const message = errorText(cause);
    setError(message);
    toast.error(message);
  };

  const undoNow = () => {
    setError(null);
    undo.mutate(model.id, {
      onSuccess: () => {
        setChanges(null);
        setUndone(true);
      },
      onError: fail,
    });
  };

  return (
    <section
      className="space-y-2 border-t border-[var(--via-border-soft)] pt-4"
      aria-busy={working}
    >
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          setTouched(true);
          if (invalid || busy) return;
          setUndone(false);
          setChanges(null);
          setError(null);
          improve.mutate(
            { id: model.id, slide: slideIndex, pedido: text },
            {
              onSuccess: (data) => {
                setPedido("");
                setTouched(false);
                setChanges(
                  (Array.isArray(data.mudancas) ? data.mudancas : [])
                    .filter((item): item is string => typeof item === "string")
                    .map((item) => item.trim())
                    .filter(Boolean)
                    .slice(0, MAX_MUDANCAS),
                );
                burst();
              },
              onError: fail,
            },
          );
        }}
      >
        <label htmlFor={id} className="block text-sm font-medium text-[var(--via-text-primary)]">
          O que você quer melhorar neste slide?
        </label>
        <Textarea
          id={id}
          value={pedido}
          onChange={(event) => {
            setPedido(event.target.value);
            // pedido novo: o resultado do desfazer anterior já não é o assunto
            if (undone) setUndone(false);
          }}
          placeholder="Ex.: sublinhe só a última frase, tire a seta do rodapé, o título é maior, essa caixa é um botão"
          rows={3}
          maxLength={MAX}
          disabled={busy}
          aria-invalid={(touched && invalid) || (error !== null && !working)}
          aria-describedby={error && !working ? `${id}-erro` : undefined}
          className="text-sm"
        />
        {touched && invalid ? (
          <p role="alert" className="text-[0.8125rem] text-[var(--via-coral-dark)]">
            Escreva de {MIN} a {MAX} letras dizendo o que mudar.
          </p>
        ) : null}
        {/* o erro fica ao lado do campo: o aviso some, a tela não pode ficar igual */}
        {error && !working ? (
          <p
            id={`${id}-erro`}
            role="alert"
            className="text-[0.8125rem] text-[var(--via-coral-dark)]"
          >
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="outline" disabled={busy}>
            {improve.isPending ? <Spinner /> : null}
            {improve.isPending ? "Melhorando…" : "Melhorar este slide"}
          </Button>
          <span className="inline-flex min-w-0 items-center gap-1.5 text-[0.8125rem] text-[var(--via-text-muted)]">
            <BrandIcon name="gemini" className="size-3.5 shrink-0" />
            Análise · Gemini incluso · usa os créditos de IA do Lovable
          </span>
        </div>
      </form>

      {waitingFor ? (
        <p role="status" className="text-[0.8125rem] text-[var(--via-text-muted)]">
          Aguarde terminar: {waitingFor}.
        </p>
      ) : null}

      {improve.isPending ? (
        <p role="status" className="text-[0.8125rem] text-[var(--via-text-muted)]">
          Relendo este slide com o seu pedido. Leva até um minuto e só este slide é refeito; os
          outros não mudam.
        </p>
      ) : bursting && changes ? (
        <SuccessBurst title="Slide atualizado" detail="Compare a planta com o original acima." />
      ) : changes && canUndo ? (
        // melhoria feita agora: o que mudou, o próximo passo e a volta
        <div className="space-y-2 text-[0.8125rem] text-[var(--via-text-primary)]">
          <p role="status" className="flex items-start gap-1.5">
            <SuccessCheck className="mt-0.5" />
            <span>
              Slide atualizado. Próximo: compare a planta com o original acima; se não ficou como
              você queria, desfaça ou peça de outro jeito.
            </span>
          </p>
          {changes.length ? (
            <ul className="list-disc space-y-0.5 pl-5 text-[var(--via-text-muted)]">
              {changes.map((change, i) => (
                <li key={i}>{change}</li>
              ))}
            </ul>
          ) : null}
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={undoNow}>
            {undo.isPending ? <Spinner /> : <Undo2 aria-hidden="true" />}
            {undo.isPending ? "Desfazendo…" : "Desfazer"}
          </Button>
        </div>
      ) : canUndo ? (
        // melhoria de outra visita: só a volta, sem parecer que acabou de acontecer
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={undoNow}>
            {undo.isPending ? <Spinner /> : <Undo2 aria-hidden="true" />}
            {undo.isPending ? "Desfazendo…" : "Desfazer a última melhoria"}
          </Button>
          <span className="text-[0.8125rem] text-[var(--via-text-muted)]">
            {undoDate
              ? `Este slide foi melhorado em ${undoDate}.`
              : "Este slide já foi melhorado uma vez."}
          </span>
        </div>
      ) : undone ? (
        <p
          role="status"
          className="flex items-center gap-1.5 text-[0.8125rem] text-[var(--via-text-primary)]"
        >
          <SuccessCheck />A planta anterior voltou. Se quiser, escreva o pedido de outro jeito.
        </p>
      ) : null}
    </section>
  );
}
