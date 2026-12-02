import { CircleSlash, Clock, GripVertical, Lock, Plus, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";

import { useSignedPaths, VideoFrame } from "@/components/video/production-studio";
import { Spinner } from "@/components/ui/spinner";
import {
  cenasNoVideo,
  comecoDaCena,
  ehCenaOriginal,
  emUsoDaCena,
  estaRefazendo,
  relogio,
  saiuDaFila,
  situacaoNoTrilho,
  TELA_DO_FORMATO,
  tempoDesde,
  trechoNoVideo,
} from "@/lib/linha-da-tela";
import { type CenaDaLinha, type Formato, type LinhaDoTempo } from "@/lib/linha-do-tempo";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// A linha do tempo embaixo do palco: um cartão por cena, na ordem do vídeo.
// Tocar num cartão escolhe o que o palco mostra. No fim, o "+" abre a cena
// seguinte no centro (lote 2); com o limite do vídeo, ele fica desabilitado com o
// motivo à vista. Com o vídeo ainda sem cena, o cartão da cena 1 diz "escrevendo".
// Arrastar um cartão para o lugar de outro troca a ordem (a alternativa de
// teclado são os botões "Mover para antes / depois" no detalhe da cena). A cena
// sendo refeita mostra a versão em uso, com o selo "Refazendo".
// ---------------------------------------------------------------------------

export function Trilho({
  formato,
  linha,
  escolhida,
  onEscolher,
  escrevendo = null,
  nomeDoModelo,
  agora,
  statusDoVideo = null,
  mais = null,
  recemProntas,
  onSoltar,
  codigoDaOrigem = null,
  travado = null,
}: {
  /**
   * a troca de cena travada, com o motivo (ex.: a leitura da referência anda no formulário
   * aberto): os cartões, o arrastar e o "+" ficam desabilitados e o motivo aparece no título
   */
  travado?: string | null;
  /** o código do vídeo de origem (o cartão "Vídeo original" mostra) */
  codigoDaOrigem?: string | null;
  /** soltou a cena arrastada no lugar de outra (a página troca a ordem) */
  onSoltar?: (arrastada: string, alvo: string) => void;
  /** cenas que ficaram prontas fora do palco: o cartão acende e diz "Ficou pronta" */
  recemProntas?: ReadonlySet<string>;
  formato: Formato;
  linha: LinhaDoTempo | null;
  /** o "+" no fim: o número da cena nova, se o formulário dela está aberto e o limite */
  mais?: {
    numero: number;
    aberto: boolean;
    trava: string | null;
    onAbrir: () => void;
  } | null;
  /** status do vídeo: cena ativa num vídeo parado aparece como falha (estadoDoPalco) */
  statusDoVideo?: string | null;
  escolhida: string | null;
  onEscolher: (cenaId: string) => void;
  /** número da cena que a pessoa está escrevendo agora (o cartão dela aparece no fim) */
  escrevendo?: number | null;
  nomeDoModelo: (id: string) => string;
  agora: number;
}) {
  const cenas = (linha?.ordem ?? [])
    .map((id) => linha?.cenas[id])
    .filter((c): c is CenaDaLinha => !!c);
  const noVideo = cenasNoVideo(linha);
  const nProntas = noVideo.length;
  const segundos = noVideo.reduce((t, c) => t + c.seg, 0);
  const resumo = !cenas.length
    ? "As cenas aparecem aqui, na ordem do vídeo"
    : nProntas
      ? `${nProntas} ${nProntas === 1 ? "cena pronta" : "cenas prontas"} · ${relogio(segundos)}`
      : "A cena aparece aqui quando ficar pronta";
  // o arquivo de cada cartão: o da cena pronta, ou a versão em uso da que está sendo refeita
  const arquivoDo = (c: CenaDaLinha) => c.pronta ?? emUsoDaCena(c)?.pronta ?? null;
  const paths = cenas.map(arquivoDo).filter((p): p is string => Boolean(p));
  const urls = useSignedPaths(paths);
  const tela = TELA_DO_FORMATO[formato];
  const [arrastada, setArrastada] = useState<string | null>(null);
  const arrastavel = Boolean(onSoltar) && cenas.length > 1 && !travado;

  return (
    <section aria-labelledby="linha-trilho" className="space-y-2.5">
      <h2
        id="linha-trilho"
        className="flex flex-wrap items-baseline gap-x-2 px-0.5 text-[15px] font-medium text-[var(--via-text-primary)]"
      >
        Linha do tempo
        <span className="text-xs font-normal text-[var(--via-text-muted)]">{resumo}</span>
        {travado ? (
          <span
            className="ml-auto text-xs font-normal text-[var(--via-text-muted)]"
            data-testid="linha-trilho-travado"
          >
            {travado}
          </span>
        ) : arrastavel ? (
          <span className="ml-auto text-xs font-normal text-[var(--via-text-muted)]">
            Arraste uma cena para trocar a ordem, ou use Mover no detalhe dela.
          </span>
        ) : null}
      </h2>
      <ol
        className="flex items-stretch gap-2.5 overflow-x-auto px-0.5 pb-2"
        data-testid="linha-trilho"
      >
        {cenas.map((cena, i) => (
          <li
            key={cena.id}
            className={cn("shrink-0", tela.cartao, arrastada === cena.id && "opacity-40")}
            draggable={arrastavel}
            onDragStart={(e) => {
              setArrastada(cena.id);
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", cena.id);
            }}
            onDragOver={(e) => {
              if (arrastada && arrastada !== cena.id) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (arrastada && arrastada !== cena.id) onSoltar?.(arrastada, cena.id);
              setArrastada(null);
            }}
            onDragEnd={() => setArrastada(null)}
          >
            <CartaoDaCena
              formato={formato}
              cena={cena}
              numero={i + 1}
              escolhida={cena.id === escolhida}
              onEscolher={() => onEscolher(cena.id)}
              arrastavel={arrastavel}
              url={arquivoDo(cena) ? urls[arquivoDo(cena)!] : undefined}
              trecho={linha ? trechoNoVideo(linha, cena.id) : null}
              // a refeita mostra o modelo da versão em uso
              nomeDoModelo={nomeDoModelo(
                (estaRefazendo(cena) ? emUsoDaCena(cena)?.modelo : null) ?? cena.modelo.id,
              )}
              agora={agora}
              comeco={comecoDaCena(linha, cena, agora)}
              statusDoVideo={statusDoVideo}
              recemPronta={Boolean(recemProntas?.has(cena.id))}
              codigoDaOrigem={codigoDaOrigem}
              travado={Boolean(travado)}
            />
          </li>
        ))}
        {mais ? (
          <li className={cn("shrink-0", tela.cartao)}>
            <CartaoMais formato={formato} {...mais} travado={Boolean(travado)} />
          </li>
        ) : null}
        {escrevendo ? (
          <li className={cn("shrink-0", tela.cartao)} aria-current="step">
            <div className="flex h-full flex-col gap-2 rounded-2xl border border-[var(--via-navy-40)] bg-[var(--via-navy-04)] p-2">
              <div
                className={cn(
                  "flex w-full items-center justify-center rounded-[10px] border border-dashed border-[var(--via-navy-30)] bg-[var(--via-gray-50)] text-center text-xs text-[var(--via-text-muted)]",
                  tela.aspecto,
                )}
              >
                <span>
                  <span className="block text-sm font-medium text-[var(--via-text-primary)]">
                    Cena {escrevendo}
                  </span>
                  escrevendo
                </span>
              </div>
            </div>
          </li>
        ) : null}
      </ol>
    </section>
  );
}

function CartaoDaCena({
  formato,
  cena,
  numero,
  escolhida,
  onEscolher,
  url,
  trecho,
  nomeDoModelo,
  agora,
  comeco,
  statusDoVideo,
  recemPronta,
  arrastavel = false,
  codigoDaOrigem = null,
  travado = false,
}: {
  /** a troca de cena está travada (o motivo aparece no título do trilho) */
  travado?: boolean;
  /** quando a cena saiu da fila (comecoDaCena); null na fila ou parada */
  comeco: string | null;
  codigoDaOrigem?: string | null;
  formato: Formato;
  cena: CenaDaLinha;
  numero: number;
  arrastavel?: boolean;
  statusDoVideo: string | null;
  recemPronta: boolean;
  escolhida: boolean;
  onEscolher: () => void;
  url: string | undefined;
  trecho: { de: number; ate: number } | null;
  nomeDoModelo: string;
  agora: number;
}) {
  const tela = TELA_DO_FORMATO[formato];
  // a mesma decisão do palco: cena ativa num vídeo parado é falha, nunca "Gerando" sem fim
  const situacao = situacaoNoTrilho(cena, statusDoVideo);
  const { estado } = situacao;
  const lado = recemPronta && estado === "pronta" ? "Ficou pronta" : situacao.rotulo;
  // a cena sendo refeita mostra a versão em uso (o arquivo, o modelo e a duração dela)
  const refazendo = estado === "gerando" && estaRefazendo(cena);
  const emUso = refazendo ? emUsoDaCena(cena) : null;
  const pronta = estado === "pronta" || refazendo;
  const cancelada = estado === "falhou" && cena.estado === "cancelada";
  const falhou = estado === "falhou" && !cancelada;
  // o tempo desde que a cena saiu da fila (na fila, nada conta)
  const ha = tempoDesde(comeco, agora);
  const naFila = !saiuDaFila(cena);
  return (
    <button
      type="button"
      onClick={onEscolher}
      disabled={travado}
      aria-pressed={escolhida}
      className={cn(
        "flex h-full w-full cursor-pointer flex-col gap-2 rounded-2xl border bg-white p-2 text-left transition-colors focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)] disabled:cursor-not-allowed disabled:opacity-60",
        escolhida
          ? "border-[var(--via-navy-40)] bg-[var(--via-navy-04)]"
          : cn("border-[var(--via-border-soft)]", !travado && "hover:bg-[var(--via-navy-06)]"),
        // ficou pronta com a página aberta, fora do palco: o cartão acende uma vez
        recemPronta && estado === "pronta" && "ce-glow",
      )}
      data-testid={`linha-cena-${cena.id}`}
    >
      <span
        className={cn(
          "relative block w-full overflow-hidden rounded-[10px]",
          tela.aspecto,
          pronta ? "bg-[var(--via-gray-100)]" : "",
          falhou || cancelada
            ? "border border-dashed border-[var(--via-navy-30)] bg-[var(--via-gray-50)]"
            : "",
          !pronta && !falhou && !cancelada
            ? "bg-[linear-gradient(160deg,var(--via-gray-100),var(--via-navy-06))]"
            : "",
        )}
      >
        {pronta && url ? <VideoFrame src={url} /> : null}
        {arrastavel ? (
          <span
            className="absolute left-1.5 top-1.5 flex size-[22px] cursor-grab items-center justify-center rounded-[7px] bg-white/90 text-[var(--via-text-primary)]"
            aria-hidden="true"
          >
            <GripVertical className="size-3.5" />
          </span>
        ) : null}
        {ehCenaOriginal(cena) ? (
          <span className="absolute inset-x-1.5 bottom-8 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-medium text-[var(--via-text-primary)]">
            <Lock className="size-3 shrink-0" aria-hidden="true" />
            Sem cenas separadas
          </span>
        ) : null}
        {refazendo ? (
          <span className="absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-medium text-[var(--via-text-primary)]">
            <Spinner className="size-3 text-[var(--via-navy)]" />
            Refazendo
          </span>
        ) : null}
        {pronta && trecho ? (
          <span className="absolute bottom-1.5 right-1.5 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white">
            {relogio(trecho.de)} a {relogio(trecho.ate)}
          </span>
        ) : null}
        {!pronta ? (
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 p-2 text-center text-xs font-medium text-[var(--via-text-primary)]">
            {falhou ? (
              <TriangleAlert aria-hidden="true" className="size-5" />
            ) : cancelada ? (
              <CircleSlash aria-hidden="true" className="size-5" />
            ) : naFila ? (
              // esperando a vez: não está trabalhando ainda
              <Clock aria-hidden="true" className="size-5" />
            ) : (
              <Spinner className="size-5 text-[var(--via-navy)]" />
            )}
            {falhou || cancelada ? (
              lado
            ) : (
              <span>
                {lado}
                {ha && !naFila ? (
                  <span className="block font-normal text-[var(--via-text-muted)]">há {ha}</span>
                ) : null}
              </span>
            )}
          </span>
        ) : null}
      </span>
      <span className="flex justify-between gap-1.5 text-xs font-medium text-[var(--via-text-primary)]">
        {ehCenaOriginal(cena) ? "Vídeo original" : `Cena ${numero}`}
        <span className="font-normal text-[var(--via-text-muted)]">{lado}</span>
      </span>
      <span className="truncate text-xs text-[var(--via-text-muted)]">
        {ehCenaOriginal(cena)
          ? `${codigoDaOrigem ?? "Vídeo de antes"} · ${cena.seg} s`
          : `${nomeDoModelo} · ${emUso?.seg ?? cena.seg} s`}
      </span>
      <span className="line-clamp-2 min-h-[2.6em] text-xs leading-snug text-[var(--via-text-body)]">
        {emUso?.pedido ?? cena.pedido}
      </span>
    </button>
  );
}

/** O "+" no fim da linha do tempo: abre a cena seguinte no centro, ou diz o limite. */
function CartaoMais({
  numero,
  aberto,
  trava,
  onAbrir,
  travado = false,
}: {
  formato: Formato;
  numero: number;
  aberto: boolean;
  trava: string | null;
  onAbrir: () => void;
  /** a troca de cena está travada (o motivo aparece no título do trilho) */
  travado?: boolean;
}) {
  const motivo = useId();
  if (trava) {
    return (
      <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--via-navy-30)] px-3 py-6 text-center">
        <button
          type="button"
          disabled
          aria-describedby={motivo}
          className="flex cursor-not-allowed flex-col items-center gap-2 text-sm font-medium text-[var(--via-text-faint)]"
          data-testid="linha-mais"
        >
          <span className="flex size-11 items-center justify-center rounded-full border border-[var(--via-border)] bg-white">
            <Plus className="size-5" aria-hidden="true" />
          </span>
          Adicionar cena
        </button>
        <p id={motivo} className="text-xs text-[var(--via-text-muted)]">
          {trava}
        </p>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onAbrir}
      disabled={travado}
      aria-pressed={aberto}
      className={cn(
        "flex h-full min-h-[220px] w-full cursor-pointer flex-col items-center justify-center gap-2.5 rounded-2xl border px-3 py-6 text-center text-sm font-medium text-[var(--via-text-primary)] transition-colors focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)] disabled:cursor-not-allowed disabled:opacity-60",
        aberto
          ? "border-[var(--via-navy-40)] bg-[var(--via-navy-04)]"
          : cn(
              "border-dashed border-[var(--via-navy-30)]",
              !travado && "hover:bg-[var(--via-navy-06)]",
            ),
      )}
      data-testid="linha-mais"
    >
      <span className="flex size-11 items-center justify-center rounded-full border border-[var(--via-navy-30)] bg-white">
        <Plus className="size-5" aria-hidden="true" />
      </span>
      {aberto ? (
        <span>
          Cena {numero}
          <span className="block text-xs font-normal text-[var(--via-text-muted)]">escrevendo</span>
        </span>
      ) : (
        "Adicionar cena"
      )}
    </button>
  );
}
