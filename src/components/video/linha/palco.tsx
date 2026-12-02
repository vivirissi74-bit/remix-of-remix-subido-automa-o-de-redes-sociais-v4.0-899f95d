import { CUSTO_DO_PREPARO, MINUTOS_POR_CENA } from "@/lib/video-na-pagina";
import {
  ArrowRight,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Clock,
  History,
  Plus,
  RefreshCw,
  RotateCcw,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SuccessBurst } from "@/components/ui/feedback";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { formatCusto, textoEmReal } from "@/lib/custo-em-real";
import { humanizeError } from "@/lib/humanize-error";
import {
  fraseDaEspera,
  fraseDaJuncao,
  fraseDoCancelar,
  fraseDoCancelarMudanca,
  estaMudando,
  passosNaTela,
  preparandoParaEdicao,
  proximoDaPronta,
  rotuloDoPreco,
  saiuDaFila,
  TELA_DO_FORMATO,
  TEMPO_TIPICO,
  tempoDesde,
  type EstadoDoArquivo,
  type MontagemNaTela,
  type PassoNaTela,
  type RelatoDaEdicao,
} from "@/lib/linha-da-tela";
import type { CenaDaLinha, Formato } from "@/lib/linha-do-tempo";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// O palco: o centro da página, que mostra o que está escolhido na linha do
// tempo. À esquerda (ou em cima, no horizontal) a prévia no formato do vídeo;
// ao lado, o formulário da cena, o andamento ou a falha. A cena pronta fica no
// centro, com o próximo passo embaixo (protótipo, estado uma-cena).
// A proporção e a largura saem do formato (TELA_DO_FORMATO).
// ---------------------------------------------------------------------------

export function Palco({
  formato,
  moldura,
  children,
  ocupado = false,
  centro = false,
  formulario = false,
  testId,
}: {
  formato: Formato;
  moldura: ReactNode;
  children: ReactNode;
  /** a área está esperando o servidor (aria-busy) */
  ocupado?: boolean;
  /** a prévia no centro e o resto embaixo dela (a cena pronta), sem coluna ao lado */
  centro?: boolean;
  /** o formulário da cena: a prévia na largura dele (menor no horizontal) */
  formulario?: boolean;
  testId?: string;
}) {
  const tela = TELA_DO_FORMATO[formato];
  return (
    <section
      aria-busy={ocupado || undefined}
      data-testid={testId}
      className={cn(
        "flex flex-col items-center rounded-[20px] border border-[var(--via-border-soft)] bg-white px-5 py-6 sm:px-7",
        centro ? "gap-5" : "gap-8",
        !centro && !tela.empilhado && "md:flex-row md:items-start md:justify-center md:gap-9",
      )}
    >
      <div
        className={cn("max-w-full shrink-0", formulario ? tela.molduraNoFormulario : tela.moldura)}
      >
        {moldura}
      </div>
      <div
        className={cn("w-full min-w-0", centro ? "flex justify-center" : "max-w-[640px] flex-1")}
      >
        {children}
      </div>
    </section>
  );
}

/** A prévia no formato do vídeo. `tracejada`: ainda não há imagem. */
export function Moldura({
  formato,
  tracejada = false,
  className,
  children,
}: {
  formato: Formato;
  tracejada?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "relative w-full overflow-hidden rounded-2xl",
        TELA_DO_FORMATO[formato].aspecto,
        tracejada
          ? "flex items-center justify-center border border-dashed border-[var(--via-navy-30)] bg-[var(--via-gray-50)] p-6 text-center text-sm text-[var(--via-text-muted)]"
          : "border border-[var(--via-border-soft)] bg-[var(--via-gray-100)]",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Selo sobre a prévia ("Cena 1", "Imagem enviada · vertical"). */
export function SeloDaMoldura({ children }: { children: ReactNode }) {
  return (
    <span className="absolute left-2.5 top-2.5 z-[1] rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-medium text-white">
      {children}
    </span>
  );
}

/** Caixa de aviso do palco (motivo, o que fazer enquanto espera). */
function Aviso({ icone, children }: { icone: ReactNode; children: ReactNode }) {
  return (
    <div className="flex gap-2 rounded-[14px] border border-[var(--via-border-soft)] bg-[var(--via-navy-04)] px-3 py-2.5 text-sm text-[var(--via-text-body)] [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-[var(--via-navy)]">
      {icone}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

// ── gerando ─────────────────────────────────────────────────────────────────

export function PalcoGerando({
  formato,
  cena,
  numero,
  nomeDoModelo,
  vozNome,
  agora,
  comeco,
  onCancelar,
  proxima = null,
  fundoUrl = null,
  esperaCena = null,
}: {
  formato: Formato;
  cena: CenaDaLinha;
  numero: number;
  nomeDoModelo: string;
  vozNome: string;
  agora: number;
  /** quando a cena saiu da fila (comecoDaCena); null enquanto espera a vez */
  comeco: string | null;
  /** a cena veio de outro vídeo e espera esta ser preparada (esperaNaConversao); null na vez dela */
  esperaCena?: number | null;
  /** o quadro de onde a cena parte (o fim da anterior ou a imagem enviada), desfocado */
  fundoUrl?: string | null;
  /** cancela no servidor; o diálogo fecha quando termina */
  onCancelar: () => Promise<unknown>;
  /** a próxima cena dá para escrever enquanto esta gera (null: limite do vídeo) */
  proxima?: { numero: number; onEscrever: () => void } | null;
}) {
  const [confirmar, setConfirmar] = useState(false);
  const passos = passosNaTela(cena, nomeDoModelo, vozNome, comeco);
  // a cena que veio de outro vídeo não é gerada: só a legenda e o tamanho (uma por vez)
  const daConversao = preparandoParaEdicao(cena);
  const esperando = daConversao && esperaCena != null;
  const naFila = !saiuDaFila(cena) || esperando;
  const comecou = tempoDesde(comeco, agora);
  return (
    <Palco
      formato={formato}
      ocupado
      testId="linha-palco-gerando"
      moldura={
        <Moldura
          formato={formato}
          className="bg-[linear-gradient(160deg,var(--via-gray-100),var(--via-navy-06))]"
        >
          {fundoUrl ? (
            <>
              <img
                src={fundoUrl}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 size-full scale-110 object-cover blur-md"
              />
              <span className="absolute inset-0 bg-[var(--via-gray-50)]/55" aria-hidden="true" />
            </>
          ) : null}
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 text-sm font-medium text-[var(--via-text-primary)]">
            <Spinner className="size-11 text-[var(--via-navy)]" />
            <span aria-hidden="true">
              {naFila
                ? `Cena ${numero} na fila`
                : daConversao
                  ? `Preparando a cena ${numero}`
                  : `Gerando a cena ${numero}`}
            </span>
          </div>
        </Moldura>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-medium text-[var(--via-text-primary)]" role="status">
            {naFila
              ? `A cena ${numero} está na fila`
              : daConversao
                ? `Preparando a cena ${numero} para edição`
                : `A cena ${numero} está sendo gerada`}
          </h2>
          <p className="text-sm text-[var(--via-text-muted)]">
            {esperando
              ? `Começa quando a cena ${esperaCena} terminar. Uma cena é preparada por vez.`
              : `${daConversao ? `Costuma levar cerca de ${MINUTOS_POR_CENA} minutos.` : TEMPO_TIPICO} ${
                  naFila ? "Começa em instantes." : comecou ? `Começou há ${comecou}.` : ""
                }`}
          </p>
        </div>
        {esperando ? null : (
          <ul className="border-t border-[var(--via-border-soft)]" data-testid="linha-passos">
            {passos.map((passo) => (
              <LinhaDoPasso key={passo.chave} passo={passo} agora={agora} />
            ))}
          </ul>
        )}
        <Aviso icone={<Clock aria-hidden="true" />}>
          {fraseDaEspera(esperando ? "fila" : "cena", Boolean(proxima))}
        </Aviso>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            className="-ml-3"
            onClick={() => setConfirmar(true)}
            data-testid="linha-cancelar-cena"
          >
            Cancelar esta cena
          </Button>
          {proxima ? (
            <Button type="button" onClick={proxima.onEscrever} data-testid="linha-escrever-proxima">
              <Plus aria-hidden="true" />
              Escrever a cena {proxima.numero}
            </Button>
          ) : null}
        </div>
      </div>
      <ConfirmDialog
        open={confirmar}
        onOpenChange={setConfirmar}
        title={`Cancelar a cena ${numero}?`}
        description={
          daConversao
            ? "O preparo para agora e a cena fica fora do vídeo. O clipe e a fala do vídeo original ficam guardados para tentar de novo."
            : fraseDoCancelar(cena.custo_usd)
        }
        confirmLabel={daConversao ? "Parar o preparo" : "Parar a geração"}
        busyLabel="Parando…"
        onConfirm={onCancelar}
      />
    </Palco>
  );
}

// ── sendo refeita ───────────────────────────────────────────────────────────

/**
 * A cena pronta sendo refeita: a versão em uso toca no centro (ela fica até a
 * nova chegar) e o andamento da nova aparece ao lado, com "Cancelar a nova". Com
 * um detalhe sendo mudado ("Mudar um detalhe"), o mesmo palco fala da mudança.
 */
export function PalcoRefazendo({
  formato,
  cena,
  numero,
  emUsoUrl,
  esperaCena,
  nomeDoModelo,
  vozNome,
  agora,
  comeco,
  onCancelarNova,
  proxima = null,
}: {
  formato: Formato;
  cena: CenaDaLinha;
  numero: number;
  /** link da versão em uso */
  emUsoUrl: string | undefined;
  /** a nova espera esta cena terminar (fila); null quando já anda */
  esperaCena: number | null;
  nomeDoModelo: string;
  vozNome: string;
  agora: number;
  /** quando a nova saiu da fila (comecoDaCena); null enquanto espera a vez */
  comeco: string | null;
  onCancelarNova: () => Promise<unknown>;
  proxima?: { numero: number; onEscrever: () => void } | null;
}) {
  const [confirmar, setConfirmar] = useState(false);
  const passos = passosNaTela(cena, nomeDoModelo, vozNome, comeco);
  const comecou = tempoDesde(comeco, agora);
  const mudando = estaMudando(cena);
  const titulo =
    esperaCena != null
      ? mudando
        ? `A mudança da cena ${numero} está na fila`
        : `A cena ${numero} nova está na fila`
      : mudando
        ? `Mudando um detalhe da cena ${numero}`
        : `A cena ${numero} está sendo refeita`;
  return (
    <Palco
      formato={formato}
      ocupado
      testId="linha-palco-refazendo"
      moldura={
        <Moldura formato={formato}>
          {emUsoUrl ? (
            <video
              key={emUsoUrl}
              src={emUsoUrl}
              controls
              playsInline
              preload="metadata"
              className="absolute inset-0 size-full object-cover"
              aria-label={`Cena ${numero}, a versão de agora`}
            />
          ) : (
            <Skeleton className="absolute inset-0 rounded-none" aria-busy="true" />
          )}
          <SeloDaMoldura>Cena {numero} · a versão de agora</SeloDaMoldura>
        </Moldura>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-medium text-[var(--via-text-primary)]" role="status">
            {titulo}
          </h2>
          <p className="text-sm text-[var(--via-text-muted)]">
            {mudando
              ? "A cena de agora fica no vídeo até a mudada chegar."
              : "A cena de agora fica no vídeo até a nova chegar."}{" "}
            {esperaCena != null
              ? `${mudando ? "A mudança" : "A nova"} começa quando a cena ${esperaCena} terminar.`
              : `${TEMPO_TIPICO}${comecou ? ` Começou há ${comecou}.` : ""}`}
          </p>
        </div>
        {esperaCena == null ? (
          <ul className="border-t border-[var(--via-border-soft)]" data-testid="linha-passos">
            {passos.map((passo) => (
              <LinhaDoPasso key={passo.chave} passo={passo} agora={agora} />
            ))}
          </ul>
        ) : null}
        <Aviso icone={<Clock aria-hidden="true" />}>
          {fraseDaEspera(esperaCena != null ? "fila" : "cena", Boolean(proxima))}
        </Aviso>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            className="-ml-3"
            onClick={() => setConfirmar(true)}
            data-testid="linha-cancelar-nova"
          >
            {mudando ? "Cancelar a mudança" : "Cancelar a nova"}
          </Button>
          {proxima ? (
            <Button type="button" onClick={proxima.onEscrever} data-testid="linha-escrever-proxima">
              <Plus aria-hidden="true" />
              Escrever a cena {proxima.numero}
            </Button>
          ) : null}
        </div>
      </div>
      <ConfirmDialog
        open={confirmar}
        onOpenChange={setConfirmar}
        title={
          mudando ? `Cancelar a mudança da cena ${numero}?` : `Cancelar a cena ${numero} nova?`
        }
        description={
          mudando
            ? fraseDoCancelarMudanca(numero, cena.custo_usd)
            : `A nova para agora e a cena ${numero} continua com a versão de agora. ${
                cena.custo_usd != null && cena.custo_usd > 0
                  ? `A nova pode custar até ${formatCusto(cena.custo_usd)}; o que o provedor já cobrou pode não voltar.`
                  : "O que o provedor já cobrou pode não voltar."
              }`
        }
        confirmLabel={mudando ? "Parar a mudança" : "Parar a nova"}
        busyLabel="Parando…"
        onConfirm={onCancelarNova}
      />
    </Palco>
  );
}

// ── na fila (esperando a vez) ───────────────────────────────────────────────

export function PalcoNaFila({
  formato,
  cena,
  numero,
  esperaCena,
  nomeDoModelo,
  tirando,
  onTirar,
  proxima = null,
}: {
  formato: Formato;
  cena: CenaDaLinha;
  numero: number;
  /** a cena que está gerando agora (esta começa quando ela terminar) */
  esperaCena: number;
  nomeDoModelo: string;
  tirando: boolean;
  /** tira da fila: não gastou nada, sem confirmação */
  onTirar: () => void;
  proxima?: { numero: number; onEscrever: () => void } | null;
}) {
  return (
    <Palco
      formato={formato}
      testId="linha-palco-fila"
      moldura={
        <Moldura formato={formato} tracejada>
          <div className="flex flex-col items-center gap-3">
            <Clock aria-hidden="true" className="size-7 text-[var(--via-navy)]" />
            Cena {numero} na fila
          </div>
        </Moldura>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-medium text-[var(--via-text-primary)]" role="status">
            A cena {numero} está na fila
          </h2>
          <p className="text-sm text-[var(--via-text-muted)]">
            Começa quando a cena {esperaCena} terminar. Uma cena é gerada por vez.
          </p>
        </div>
        <p className="text-sm text-[var(--via-text-body)]">
          {nomeDoModelo} · {cena.seg} s · {rotuloDoPreco(cena.custo_usd ?? null)}. Nada foi gerado
          nem cobrado ainda.
        </p>
        <Aviso icone={<Clock aria-hidden="true" />}>
          {fraseDaEspera("fila", Boolean(proxima))}
        </Aviso>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            className="-ml-3"
            disabled={tirando}
            aria-busy={tirando || undefined}
            onClick={onTirar}
            data-testid="linha-tirar-da-fila"
          >
            {tirando ? <Spinner /> : null}
            {tirando ? "Tirando…" : "Tirar da fila"}
          </Button>
          {proxima ? (
            <Button type="button" onClick={proxima.onEscrever} data-testid="linha-escrever-proxima">
              <Plus aria-hidden="true" />
              Escrever a cena {proxima.numero}
            </Button>
          ) : null}
        </div>
      </div>
    </Palco>
  );
}

function LinhaDoPasso({ passo, agora }: { passo: PassoNaTela; agora: number }) {
  const ha = tempoDesde(passo.desde, agora);
  const direita =
    passo.estado === "feito"
      ? "Pronta"
      : passo.estado === "agora"
        ? ha
          ? `Há ${ha}`
          : "Agora"
        : passo.chave === "acabamento"
          ? "Entra quando a cena chegar"
          : "A seguir";
  return (
    <li
      className={cn(
        "grid grid-cols-[22px_1fr_auto] items-center gap-2.5 border-b border-[var(--via-border-soft)] py-3 text-sm",
        passo.estado === "depois"
          ? "text-[var(--via-text-faint)]"
          : "text-[var(--via-text-primary)]",
      )}
    >
      {passo.estado === "feito" ? (
        <CircleCheck aria-hidden="true" className="size-[18px] text-[var(--via-navy)]" />
      ) : passo.estado === "agora" ? (
        <Spinner className="size-[18px] text-[var(--via-navy)]" />
      ) : (
        <CircleDashed aria-hidden="true" className="size-[18px]" />
      )}
      <span className="min-w-0">
        {passo.rotulo}
        <span className="block truncate text-xs text-[var(--via-text-muted)]">{passo.detalhe}</span>
      </span>
      <span className="text-xs text-[var(--via-text-muted)]">{direita}</span>
    </li>
  );
}

// ── falhou ──────────────────────────────────────────────────────────────────

export function PalcoFalhou({
  formato,
  cena,
  numero,
  motivo,
  onRefazer,
  original = null,
  acabamento = null,
}: {
  formato: Formato;
  cena: CenaDaLinha;
  numero: number;
  motivo: string;
  onRefazer: () => void;
  /** o vídeo original não ficou pronto: "Tentar de novo" prepara ele de novo neste vídeo */
  original?: { tentando: boolean } | null;
  /**
   * a cena veio de um vídeo do Diretor ("Editar na linha do tempo") e o acabamento falhou:
   * "Tentar de novo" (onRefazer) refaz só a legenda e o tamanho; "Gerar de novo" abre o formulário
   */
  acabamento?: { tentando: boolean; onGerarDeNovo: () => void } | null;
}) {
  const cancelada = cena.estado === "cancelada";
  const titulo = original
    ? cancelada
      ? "O preparo do vídeo original foi cancelado"
      : "O vídeo original não ficou pronto"
    : acabamento
      ? cancelada
        ? `O acabamento da cena ${numero} foi cancelado`
        : `A cena ${numero} não ficou pronta`
      : cancelada
        ? `A cena ${numero} foi cancelada`
        : `A cena ${numero} não saiu`;
  const tentando = Boolean(original?.tentando || acabamento?.tentando);
  return (
    <Palco
      formato={formato}
      testId="linha-palco-falhou"
      moldura={
        <Moldura formato={formato} tracejada>
          <div className="flex flex-col items-center gap-3">
            <TriangleAlert aria-hidden="true" className="size-7 text-[var(--via-navy)]" />
            {titulo}.
          </div>
        </Moldura>
      }
    >
      <div className="space-y-4">
        <h2 className="text-lg font-medium text-[var(--via-text-primary)]" role="status">
          {titulo}
        </h2>
        <Aviso icone={<CircleAlert aria-hidden="true" />}>
          <span className="font-medium text-[var(--via-text-primary)]">Motivo:</span>{" "}
          {humanizeError(motivo)}
        </Aviso>
        {original ? null : (
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-[var(--via-text-primary)]">O que você pediu</p>
            <p className="whitespace-pre-wrap rounded-[14px] border border-[var(--via-border)] bg-white px-3 py-2.5 text-sm text-[var(--via-text-body)]">
              {cena.pedido}
            </p>
            {cena.fala.trim() ? (
              <p className="text-sm text-[var(--via-text-muted)]">Fala: “{cena.fala.trim()}”</p>
            ) : null}
          </div>
        )}
        <p className="flex gap-2 text-sm text-[var(--via-text-muted)]">
          <ArrowRight aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            <span className="font-medium text-[var(--via-text-primary)]">Próximo:</span>{" "}
            {original
              ? "tente de novo. O preparo recomeça neste vídeo, e o vídeo original fica como está."
              : acabamento
                ? "tente de novo. Só a legenda e o tamanho rodam de novo, com o clipe e a fala do vídeo original. Ou gere a cena de novo num modelo da linha do tempo."
                : "refaça a cena. Dá para mudar o pedido, a fala ou o modelo antes de gerar de novo."}
          </span>
        </p>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--via-border-soft)] pt-4">
          <p className="text-sm text-[var(--via-text-muted)]">
            {original
              ? `Nada foi gerado com modelo de vídeo. Preparar de novo custa ${textoEmReal(CUSTO_DO_PREPARO)} na sua conta do Replicate.`
              : acabamento
                ? "O clipe e a fala do vídeo original ficam guardados."
                : "O seu pedido e a fala ficam guardados."}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {acabamento ? (
              <Button
                type="button"
                variant="outline"
                onClick={acabamento.onGerarDeNovo}
                disabled={tentando}
                data-testid="linha-gerar-de-novo"
              >
                Gerar de novo
              </Button>
            ) : null}
            <Button
              type="button"
              onClick={onRefazer}
              disabled={tentando}
              aria-busy={tentando || undefined}
              data-testid="linha-refazer"
            >
              {tentando ? <Spinner /> : <RefreshCw aria-hidden="true" />}
              {original || acabamento
                ? tentando
                  ? original
                    ? "Preparando…"
                    : "Enviando…"
                  : "Tentar de novo"
                : `Refazer a cena ${numero}`}
            </Button>
          </div>
        </div>
      </div>
    </Palco>
  );
}

// ── pronta ──────────────────────────────────────────────────────────────────

/** Uma cena pronta na ordem do vídeo, com o link assinado do arquivo dela. */
export interface CenaParaTocar {
  id: string;
  numero: number;
  url: string | undefined;
}

/** O arquivo do vídeo inteiro: em dia (com o link), juntando, esperando a fila ou falhou. */
export interface ArquivoParaTocar {
  estado: EstadoDoArquivo;
  url: string | undefined;
  erro: string | null;
  esperaCena: number | null;
}

/**
 * A versão do vídeo inteiro que o palco toca (versões do vídeo, 20/11/2026): a em uso ou a
 * que a pessoa tocou na lista. As cenas e o "Só esta cena" seguem as cenas de agora.
 */
export interface VersaoNoPalco {
  /** o selo sobre o vídeo ("Versão 3 · Edição do seu Claude") */
  selo: string;
  /** é o arquivo das cenas de agora: toca como o vídeo inteiro de sempre (`arquivo`) */
  doArquivo: boolean;
  /** link assinado do arquivo desta versão (quando não é o das cenas de agora) */
  url: string | undefined;
  /** a edição do Claude chegou com a página aberta: o efeito de conclusão */
  chegouAgora: { titulo: string; detalhe: string } | null;
  /** o que o Claude disse que fez e o que ficou de fora; null sem nada a dizer */
  relato?: RelatoDaEdicao | null;
}

export function PalcoPronta({
  formato,
  cena,
  numero,
  prontas,
  arquivo,
  proxima,
  travaDoMais,
  chegouAgora,
  andamento = null,
  modoInicial = "inteiro",
  versao = null,
  montagem = null,
}: {
  /** a versão do vídeo inteiro que toca; null = o arquivo das cenas, sem selo de versão */
  versao?: VersaoNoPalco | null;
  /**
   * o vídeo inteiro foi montado num arquivo novo com a página aberta (montagemQueChegou):
   * o palco passa para o "Vídeo inteiro" com o efeito de conclusão
   */
  montagem?: MontagemNaTela | null;
  /** o vídeo tem cena sendo feita (andamentoDoVideo): a frase e o próximo passo falam dela */
  andamento?: string | null;
  formato: Formato;
  /** "cena" quando a pessoa escolheu a cena no trilho: o palco abre nela */
  modoInicial?: "inteiro" | "cena";
  /** a cena escolhida na linha do tempo */
  cena: CenaDaLinha;
  numero: number;
  /** as cenas prontas, na ordem (tocam uma a uma enquanto o arquivo junta) */
  prontas: CenaParaTocar[];
  arquivo: ArquivoParaTocar;
  /** acrescentar a próxima cena; null quando o vídeo chegou ao limite */
  proxima: { numero: number; onAdicionar: () => void } | null;
  /** por que não dá para acrescentar (limite do vídeo) */
  travaDoMais: string | null;
  /** a cena ficou pronta com a página aberta: efeito de conclusão */
  chegouAgora: boolean;
}) {
  const varias = prontas.length > 1;
  const [modo, setModo] = useState<"inteiro" | "cena">(modoInicial);
  // a edição que chega com a página aberta abre o vídeo inteiro, onde ela toca
  const chegouEdicao = Boolean(versao?.chegouAgora);
  useEffect(() => {
    if (chegouEdicao) setModo("inteiro");
  }, [chegouEdicao]);
  // o vídeo inteiro montado de novo com a página aberta também abre o vídeo inteiro
  const montado = montagem?.path ?? null;
  useEffect(() => {
    if (montado) setModo("inteiro");
  }, [montado]);
  // trocar de modo tira o efeito da montagem (ele não volta ao voltar para o vídeo inteiro)
  const [montagemVista, setMontagemVista] = useState<string | null>(null);
  const escolherModo = (novo: "inteiro" | "cena") => {
    if (novo === modo) return;
    setModo(novo);
    if (montado) setMontagemVista(montado);
  };
  const inteiro = varias && modo === "inteiro";
  const montagemNaTela = montagem && inteiro && montagem.path !== montagemVista ? montagem : null;
  // o palco mostra o vídeo todo: no "Vídeo inteiro" ou, com uma cena só, a própria cena
  const verInteiro = !varias || modo === "inteiro";
  const daVersao = versao && verInteiro ? versao : null;
  const tocaEdicao = Boolean(daVersao && !daVersao.doArquivo);
  const daCena = prontas.find((p) => p.id === cena.id);
  const fala = cena.fala.trim();
  const comAviso = Boolean(cena.erro?.trim());
  const detalhe =
    (fala
      ? cena.legenda && !comAviso
        ? "Já com a fala e a legenda."
        : "Já com a fala."
      : "Pronta para usar.") + (comAviso ? " Veja o aviso no detalhe da cena." : "");
  const arquivoEmDia = arquivo.estado === "em_dia" && arquivo.url;
  // as cenas tocam uma a uma enquanto o arquivo junta (a versão editada já é um arquivo só)
  const umaAUma = inteiro && !arquivoEmDia && !tocaEdicao;
  const tocando = tocaEdicao ? daVersao?.url : inteiro ? arquivo.url : daCena?.url;
  const selo = daVersao?.selo ?? (inteiro ? "Vídeo inteiro" : `Cena ${numero}`);
  const passo = proximoDaPronta(andamento, proxima?.numero ?? null, travaDoMais);
  return (
    <Palco
      formato={formato}
      centro
      testId="linha-palco-pronta"
      moldura={
        umaAUma ? (
          // o arquivo ainda junta: as cenas prontas tocam uma a uma
          <TocadorDeCenas formato={formato} cenas={prontas} />
        ) : (
          <Moldura formato={formato}>
            {tocando ? (
              <video
                key={tocando}
                src={tocando}
                controls
                playsInline
                preload="metadata"
                className="absolute inset-0 size-full object-cover"
                aria-label={selo}
              />
            ) : (
              <Skeleton className="absolute inset-0 rounded-none" aria-busy="true" />
            )}
            <SeloDaMoldura>{selo}</SeloDaMoldura>
          </Moldura>
        )
      }
    >
      <div className="flex flex-col items-center gap-4">
        {varias ? (
          <div
            className="inline-flex gap-1.5"
            role="group"
            aria-label="O que tocar"
            data-testid="linha-tocar"
          >
            <ChoiceChip selected={modo === "inteiro"} onClick={() => escolherModo("inteiro")}>
              Vídeo inteiro
            </ChoiceChip>
            <ChoiceChip selected={modo === "cena"} onClick={() => escolherModo("cena")}>
              Só esta cena
            </ChoiceChip>
          </div>
        ) : null}
        {daVersao?.chegouAgora ? (
          <SuccessBurst
            compacto
            title={daVersao.chegouAgora.titulo}
            detail={daVersao.chegouAgora.detalhe}
          />
        ) : null}
        {montagemNaTela ? (
          // a junção terminou com a página aberta: o vídeo inteiro acima já é o arquivo novo
          <div data-testid="linha-montagem">
            <SuccessBurst compacto title={montagemNaTela.titulo} detail={montagemNaTela.detalhe} />
          </div>
        ) : null}
        {tocaEdicao && daVersao?.relato ? (
          // com a versão editada tocando: o que o Claude fez e, sempre à vista, o que ficou de fora
          <RelatoDoClaude relato={daVersao.relato} />
        ) : null}
        {arquivo.estado === "juntando" && varias ? (
          // a junção roda agora: o andamento fica no próprio palco (o Baixar diz o mesmo no
          // topo), também em "Só esta cena", que é onde a cena nova abre depois do "+"
          <p
            className="flex items-center justify-center gap-2 text-center text-sm text-[var(--via-text-body)]"
            role="status"
            data-testid="linha-juntando"
          >
            <Spinner className="size-4 shrink-0 text-[var(--via-navy)]" />
            {fraseDaJuncao(prontas.length, umaAUma)}
          </p>
        ) : umaAUma ? (
          // o estado do arquivo (esperando, "Juntar de novo") fica junto do Baixar
          <p className="text-center text-sm text-[var(--via-text-muted)]" role="status">
            {arquivo.estado === "falhou"
              ? `${humanizeError(arquivo.erro)} Enquanto isso, as cenas tocam uma a uma.`
              : "Enquanto as cenas não estão juntas, elas tocam uma a uma."}
          </p>
        ) : null}
        {arquivo.estado === "juntando" ? (
          <p className="max-w-[640px] text-center text-sm text-[var(--via-text-muted)]">
            {fraseDaEspera("juncao")}
          </p>
        ) : null}
        {chegouAgora && !montagemNaTela ? (
          // a cena e o vídeo inteiro no mesmo instante: o do vídeo inteiro ganha
          <SuccessBurst compacto title={`A cena ${numero} ficou pronta`} detail={detalhe} />
        ) : null}
        {andamento ? (
          // o vídeo ainda tem cena sendo feita: o estado do vídeo manda, mesmo nesta cena pronta
          <p
            className="flex items-center gap-2 text-center text-sm text-[var(--via-text-body)]"
            role="status"
            data-testid="linha-andamento"
          >
            <Spinner className="size-4 shrink-0 text-[var(--via-navy)]" />
            {andamento}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-3">
          <p className="text-sm text-[var(--via-text-body)]">
            <span className="font-medium text-[var(--via-text-primary)]">Próximo:</span>{" "}
            {passo.frase}
          </p>
          {proxima && passo.botao ? (
            <Button type="button" onClick={proxima.onAdicionar} data-testid="linha-adicionar">
              <Plus aria-hidden="true" />
              {passo.botao}
            </Button>
          ) : null}
        </div>
      </div>
    </Palco>
  );
}

/**
 * O relato da versão editada sob o palco: "O que o seu Claude fez" com a primeira frase
 * ("Ver tudo" abre o relato inteiro) e, sempre à vista, o que ficou de fora. O relato é
 * texto do Claude: sai como texto, já limitado (relatoDaEdicao).
 */
function RelatoDoClaude({ relato }: { relato: RelatoDaEdicao }) {
  const [aberto, setAberto] = useState(false);
  const verTudo = (rotulo: string) => (
    <CollapsibleTrigger asChild>
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto px-1 text-sm"
        data-testid="linha-relato-ver-tudo"
      >
        {rotulo}
      </Button>
    </CollapsibleTrigger>
  );
  return (
    <div className="w-full max-w-[640px] space-y-2 text-sm" data-testid="linha-relato">
      {relato.resumo ? (
        <Collapsible open={aberto} onOpenChange={setAberto}>
          <p className="text-[var(--via-text-body)]">
            <span className="font-medium text-[var(--via-text-primary)]">
              O que o seu Claude fez:
            </span>{" "}
            {aberto ? null : relato.resumo}
            {relato.inteiro && !aberto ? verTudo("Ver tudo") : null}
          </p>
          {relato.inteiro ? (
            <CollapsibleContent>
              <p
                className="mt-1 whitespace-pre-line text-[var(--via-text-body)]"
                data-testid="linha-relato-inteiro"
              >
                {relato.inteiro}
              </p>
              {verTudo("Ver menos")}
            </CollapsibleContent>
          ) : null}
        </Collapsible>
      ) : null}
      {relato.deFora.length ? (
        <div data-testid="linha-ficou-de-fora">
          <Aviso icone={<CircleAlert aria-hidden="true" />}>
            <p>
              <span className="font-medium text-[var(--via-text-primary)]">Ficou de fora:</span>{" "}
              {relato.deFora.join(" ")}
            </p>
          </Aviso>
        </div>
      ) : null}
    </div>
  );
}

/**
 * As cenas prontas tocando uma depois da outra, enquanto o arquivo do vídeo
 * inteiro não está em dia. Cada cena é o arquivo dela; acabou uma, entra a próxima.
 */
function TocadorDeCenas({ formato, cenas }: { formato: Formato; cenas: CenaParaTocar[] }) {
  const [vez, setVez] = useState(0);
  const i = Math.min(vez, Math.max(0, cenas.length - 1));
  const atual = cenas[i];
  return (
    <Moldura formato={formato}>
      {atual?.url ? (
        <video
          key={atual.id}
          src={atual.url}
          controls
          playsInline
          // a primeira espera o play; as seguintes entram sozinhas
          autoPlay={i > 0}
          preload="metadata"
          onEnded={() => setVez((k) => (k + 1 < cenas.length ? k + 1 : k))}
          className="absolute inset-0 size-full object-cover"
          aria-label={`Vídeo inteiro, cena ${atual.numero}`}
        />
      ) : (
        <Skeleton className="absolute inset-0 rounded-none" aria-busy="true" />
      )}
      {atual ? (
        <SeloDaMoldura>
          Cena {atual.numero} · {i + 1} de {cenas.length}
        </SeloDaMoldura>
      ) : null}
    </Moldura>
  );
}

// ── preparando o vídeo original ─────────────────────────────────────────────

/** O vídeo novo começa com um vídeo do fluxo de hoje: ele é copiado no tamanho do vídeo. */
export function PalcoPreparandoOriginal({
  formato,
  codigo,
}: {
  formato: Formato;
  /** o código do vídeo de origem ("V-3F9A") */
  codigo: string | null;
}) {
  return (
    <Palco
      formato={formato}
      ocupado
      testId="linha-palco-preparando"
      moldura={
        <Moldura
          formato={formato}
          className="bg-[linear-gradient(160deg,var(--via-gray-100),var(--via-navy-06))]"
        >
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 text-sm font-medium text-[var(--via-text-primary)]">
            <Spinner className="size-11 text-[var(--via-navy)]" />
            <span aria-hidden="true">Vídeo original</span>
          </div>
        </Moldura>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-medium text-[var(--via-text-primary)]" role="status">
            Preparando o vídeo original…
          </h2>
          <p className="text-sm text-[var(--via-text-muted)]">
            {codigo
              ? `O vídeo ${codigo} entra como a cena 1. `
              : "O vídeo de origem entra como a cena 1. "}
            Leva alguns minutos e o original fica como está.
          </p>
        </div>
        <Aviso icone={<Clock aria-hidden="true" />}>{fraseDaEspera("original", true)}</Aviso>
      </div>
    </Palco>
  );
}

// ── vídeo parado ────────────────────────────────────────────────────────────

/**
 * A cena (ou a junção) sem toque do motor há mais de 15 min com a página aberta:
 * há quanto tempo e "Tentar agora" (o mesmo padrão do aviso de vídeo parado do
 * Início e do JobCard).
 */
export function AvisoDeParada({
  ha,
  onTentar,
}: {
  /** "há 20 min" */
  ha: string;
  /** aciona o motor; true = respondeu */
  onTentar: () => Promise<boolean>;
}) {
  const [retomando, setRetomando] = useState(false);
  const tentar = async () => {
    setRetomando(true);
    try {
      await onTentar();
    } finally {
      setRetomando(false);
    }
  };
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[var(--via-navy-30)] bg-white px-4 py-3"
      role="status"
      data-testid="linha-parada"
    >
      <p className="min-w-0 flex-1 text-sm text-[var(--via-text-body)]">
        <span className="font-medium text-[var(--via-text-primary)]">
          Este vídeo está parado {ha}.
        </span>{" "}
        Tente agora. Se continuar parado, deixe a Automação de Redes Sociais aberta nesta aba e
        volte em alguns minutos.
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={retomando}
        aria-busy={retomando || undefined}
        onClick={() => void tentar()}
        data-testid="linha-tentar-agora"
      >
        {retomando ? <Spinner /> : <RefreshCw aria-hidden="true" />}
        {retomando ? "Retomando…" : "Tentar agora"}
      </Button>
    </div>
  );
}
