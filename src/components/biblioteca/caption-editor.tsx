import { Undo2 } from "lucide-react";
import { useRef, useState } from "react";

import { AiChoiceLine } from "@/components/ai-choice-line";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FeedbackLabel, SuccessCheck } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import type { ContentPiece } from "@/hooks/use-content-pieces";
import { useEditCaption, type EditCaptionResult } from "@/hooks/use-edit-slide";
import { useFlash } from "@/hooks/use-feedback";
import { useIsAdmin } from "@/hooks/use-is-admin";
import {
  LEGENDA_INSTRUCAO_MAX,
  efeitoNaPecaForaDaRevisao,
  estadoDoSalvar,
  legendaMudou,
  limiteDaLegenda,
  mudancasParaDesfazer,
} from "@/lib/caption-edit";
import { humanizeError } from "@/lib/humanize-error";
import { acessoAoSlide, avisoSoAdmin } from "@/lib/slide-edit";
import { toast } from "@/lib/toast";

// ---------------------------------------------------------------------------
// "O que mudar nesta legenda" (decisão do Samuel, 12/11/2026: um campo por
// coisa na página da peça). A legenda é editável no próprio lugar e "Salvar
// legenda" grava o texto da pessoa; "Melhorar legenda" pede à IA de Texto de
// Ajustes › IA que reescreva seguindo a instrução (opcional). "Desfazer" volta a
// legenda anterior. Mesmas regras de papel e confirmação do slide.
// ---------------------------------------------------------------------------

type Acao = "salvar" | "melhorar" | "desfazer";

interface Feito {
  tipo: Acao;
  resumo?: string;
  conferir?: string[];
}

const TITULO: Record<Acao, string> = {
  salvar: "Salvar a legenda de uma peça que saiu da revisão?",
  melhorar: "Melhorar a legenda de uma peça que saiu da revisão?",
  desfazer: "Desfazer a mudança na legenda?",
};
const CONFIRMAR: Record<Acao, string> = {
  salvar: "Salvar legenda",
  melhorar: "Melhorar legenda",
  desfazer: "Desfazer mudança",
};
const GERUNDIO: Record<Acao, string> = {
  salvar: "Salvando…",
  melhorar: "Melhorando…",
  desfazer: "Desfazendo…",
};

export function CaptionEditor({
  piece,
  caption,
  mostrarIA = true,
  pausadoPor,
}: {
  piece: ContentPiece;
  caption: string;
  /** A tela da peça mostra a escolha de IA uma vez só: com o campo do slide na tela, ela fica lá. */
  mostrarIA?: boolean;
  /**
   * Por que salvar, melhorar e desfazer a legenda esperam agora (ex.: ajuste à mão
   * sem salvar: gravar a legenda mudaria a peça e o ajuste não salvaria mais). O
   * texto continua editável; as ações ficam travadas, com a frase.
   */
  pausadoPor?: string;
}) {
  const { isAdmin, isLoading: adminLoading } = useIsAdmin();
  const edit = useEditCaption(piece.id);
  const [rascunho, setRascunho] = useState(caption);
  const [base, setBase] = useState(caption);
  const [instrucao, setInstrucao] = useState("");
  const [acaoAtual, setAcaoAtual] = useState<Acao | null>(null);
  const [confirmando, setConfirmando] = useState<Acao | null>(null);
  const [feito, setFeito] = useState<Feito | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvoOn, flashSalvo] = useFlash(2000);
  const [melhoradoOn, flashMelhorado] = useFlash(2000);

  // a legenda mudou por fora (Realtime, outra aba): o rascunho segue, se a pessoa não mexeu nele
  if (caption !== base) {
    setBase(caption);
    if (!legendaMudou(rascunho, base)) setRascunho(caption);
  }

  const encerrada = piece.status === "rejected" || piece.status === "archived";
  const acesso = acessoAoSlide(piece.status, isAdmin);
  const foraDaRevisao = piece.status !== "draft";
  // F5: o limite da legenda é o da rede, constante
  const limite = limiteDaLegenda();
  const mudou = legendaMudou(rascunho, caption);
  const salvar = estadoDoSalvar(rascunho, caption, limite);
  const podeDesfazer = mudancasParaDesfazer(piece.adapted_content) > 0;
  const ocupado = edit.isPending;
  const parado = ocupado || Boolean(pausadoPor);
  // o Desfazer do toast é clicado depois: ele lê a pausa de agora
  const pausadoAgora = useRef(pausadoPor);
  pausadoAgora.current = pausadoPor;

  const executar = async (acao: Acao, confirmar: boolean) => {
    setErro(null);
    setFeito(null);
    setAcaoAtual(acao);
    try {
      const resultado: EditCaptionResult = await edit.mutateAsync(
        acao === "salvar"
          ? { texto: rascunho, confirmar }
          : acao === "melhorar"
            ? { instrucao: instrucao.trim(), confirmar }
            : { desfazer: true, confirmar },
      );
      setRascunho(resultado.legenda);
      setFeito({ tipo: acao, resumo: resultado.resumo, conferir: resultado.conferir });
      if (acao === "melhorar") {
        setInstrucao("");
        flashMelhorado();
      }
      if (acao === "salvar") flashSalvo();
      if (acao !== "desfazer") {
        toast.success(acao === "salvar" ? "Legenda salva" : "Legenda melhorada", {
          description: resultado.resumo,
          action: {
            label: "Desfazer",
            onClick: () => {
              if (pausadoAgora.current) {
                toast.error("Não deu para desfazer agora", { description: pausadoAgora.current });
                return;
              }
              pedir("desfazer");
            },
          },
        });
      }
    } catch (e) {
      setErro(humanizeError(e instanceof Error ? e.message : String(e)));
    } finally {
      setAcaoAtual(null);
    }
  };

  const pedir = (acao: Acao) => {
    if (foraDaRevisao) setConfirmando(acao);
    else void executar(acao, false);
  };

  if (encerrada || (acesso === "so-admin" && !adminLoading)) {
    return (
      <section className="space-y-3" aria-label="Legenda">
        <p className="via-eyebrow">Legenda</p>
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--via-text-body)]">
          {caption}
        </p>
        {!encerrada ? (
          <p className="text-sm text-[var(--via-text-muted)]" data-testid="legenda-so-admin">
            {avisoSoAdmin(piece.status)}
          </p>
        ) : null}
      </section>
    );
  }

  return (
    <section className="space-y-3" aria-label="Legenda" aria-busy={ocupado}>
      <label htmlFor="texto-da-legenda" className="via-eyebrow block">
        Legenda
      </label>
      <Textarea
        id="texto-da-legenda"
        value={rascunho}
        onChange={(e) => {
          setRascunho(e.target.value);
          if (erro) setErro(null);
          if (feito) setFeito(null);
        }}
        disabled={ocupado}
        rows={6}
        className="max-h-[28rem] min-h-32 leading-relaxed [field-sizing:content]"
        aria-describedby="legenda-contagem"
        data-testid="texto-da-legenda"
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => pedir("salvar")}
          disabled={!salvar.pode || parado}
        >
          <FeedbackLabel done={salvoOn} doneLabel="Legenda salva">
            {acaoAtual === "salvar" ? <Spinner /> : null}
            {acaoAtual === "salvar" ? "Salvando…" : "Salvar legenda"}
          </FeedbackLabel>
        </Button>
        {mudou ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setRascunho(caption);
              setErro(null);
            }}
            disabled={ocupado}
          >
            Descartar mudança
          </Button>
        ) : null}
        {podeDesfazer ? (
          <Button variant="ghost" size="sm" onClick={() => pedir("desfazer")} disabled={parado}>
            {acaoAtual === "desfazer" ? <Spinner /> : <Undo2 aria-hidden="true" />}
            {acaoAtual === "desfazer" ? "Desfazendo…" : "Desfazer"}
          </Button>
        ) : null}
        <span
          id="legenda-contagem"
          className={
            rascunho.trim().length > limite
              ? "ml-auto text-sm text-[var(--via-coral-dark)]"
              : "ml-auto text-sm text-[var(--via-text-muted)]"
          }
        >
          {rascunho.trim().length} de {limite} caracteres
        </span>
      </div>
      {pausadoPor ? (
        <p
          role="status"
          className="text-sm text-[var(--via-text-muted)]"
          data-testid="legenda-pausada"
        >
          {pausadoPor}
        </p>
      ) : null}
      {salvar.motivo ? (
        <p className="text-sm text-[var(--via-coral-dark)]" role="alert">
          {salvar.motivo}
        </p>
      ) : null}

      <div className="space-y-2 pt-1">
        <label
          htmlFor="pedido-da-legenda"
          className="block text-sm font-medium text-[var(--via-text-primary)]"
        >
          O que mudar nesta legenda
        </label>
        <Input
          id="pedido-da-legenda"
          value={instrucao}
          onChange={(e) => setInstrucao(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !mudou && !parado) {
              e.preventDefault();
              pedir("melhorar");
            }
          }}
          maxLength={LEGENDA_INSTRUCAO_MAX}
          disabled={ocupado}
          placeholder="Ex.: mais curta, termina chamando para o WhatsApp"
        />
        <p className="text-sm text-[var(--via-text-muted)]">
          {mudou
            ? "Salve ou descarte a sua mudança antes de pedir à IA."
            : "Opcional. Sem pedido, a IA deixa a legenda mais clara e direta, sem mudar o sentido nem inventar dados."}
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => pedir("melhorar")}
            disabled={mudou || parado}
          >
            <FeedbackLabel done={melhoradoOn} doneLabel="Legenda melhorada">
              {acaoAtual === "melhorar" ? <Spinner /> : null}
              {acaoAtual === "melhorar" ? "Melhorando…" : "Melhorar legenda"}
            </FeedbackLabel>
          </Button>
        </div>
        {/* qual IA escreve, com "Trocar": só quando o campo do slide (que já mostra) não está na tela */}
        {mostrarIA ? <AiChoiceLine papeis={["generator"]} /> : null}
      </div>

      {erro ? (
        <p className="text-sm text-[var(--via-coral-dark)]" role="alert">
          {erro}
        </p>
      ) : null}

      {feito ? (
        <div className="space-y-1 text-sm" role="status" aria-live="polite">
          <p className="inline-flex items-center gap-1.5 font-medium text-[var(--via-text-primary)]">
            <SuccessCheck />
            {feito.tipo === "desfazer"
              ? "Mudança desfeita: a legenda voltou como estava."
              : feito.tipo === "salvar"
                ? "Legenda salva."
                : (feito.resumo ?? "Legenda melhorada.")}
          </p>
          <p className="text-[var(--via-text-muted)]">Próximo: confira a legenda.</p>
          {feito.conferir?.length ? (
            <p className="text-[var(--via-text-muted)]">
              Confira estes números: {feito.conferir.join(", ")}.
            </p>
          ) : null}
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmando !== null}
        onOpenChange={(aberto) => !aberto && setConfirmando(null)}
        title={confirmando ? TITULO[confirmando] : ""}
        description={efeitoNaPecaForaDaRevisao(piece.status)}
        confirmLabel={confirmando ? CONFIRMAR[confirmando] : ""}
        busyLabel={confirmando ? GERUNDIO[confirmando] : ""}
        onConfirm={() => (confirmando ? executar(confirmando, true) : Promise.resolve())}
      />
    </section>
  );
}
