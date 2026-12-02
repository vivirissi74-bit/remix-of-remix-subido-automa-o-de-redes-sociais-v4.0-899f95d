import { CUSTO_DO_PREPARO } from "@/lib/video-na-pagina";
import {
  ArrowLeft,
  ArrowRight,
  Info,
  Lock,
  PencilLine,
  RefreshCw,
  Trash2,
  Undo2,
} from "lucide-react";
import type * as React from "react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { BRAND_LABEL } from "@/lib/brands";
import { formatCusto, textoEmReal } from "@/lib/custo-em-real";
import { correcaoDaCena, rotuloDaMudanca } from "@/lib/linha-da-tela";
import type { CenaDaLinha } from "@/lib/linha-do-tempo";

// ---------------------------------------------------------------------------
// O detalhe da cena escolhida na linha do tempo: o que a pessoa pediu, a fala e
// a legenda, o modelo, a duração e o custo; e o que dá para fazer com ela:
// gerar de novo ou mudar um detalhe (nos dois, a cena de agora fica até a nova
// chegar), mover para antes ou depois
// (a alternativa de teclado ao arrastar), apagar (com Desfazer no aviso) e voltar
// para uma versão anterior. Cena feita para começar no fim de outra que não vem
// mais antes dela ganha o aviso, com "Refazer".
// ---------------------------------------------------------------------------

export interface AcoesDaCena {
  onRefazer?: () => void;
  /** "Mudar um detalhe": abre no palco o formulário da mudança (só na cena pronta) */
  onMudarDetalhe?: () => void;
  /** por que não dá para refazer (ex.: o vídeo original): aparece ao lado, desabilitado */
  refazerBloqueado?: string | null;
  /**
   * Mover para antes/depois: os dois aparecem com mais de uma cena; na ponta, o lado
   * que não dá fica desabilitado (sem salto de layout nem perda de foco), e os dois
   * travam enquanto a ordem vai ao servidor.
   */
  mover?: {
    antes: (() => void) | null;
    depois: (() => void) | null;
    ocupado: boolean;
  } | null;
  onApagar?: () => void;
  apagando?: boolean;
}

export function CenaDetalhe({
  cena,
  numero,
  nomeDoModelo,
  vozNome,
  acoes = {},
  avisoDoComeco = null,
  versoes = [],
  onVoltarVersao,
  voltandoVersao = null,
  topo = null,
}: {
  cena: CenaDaLinha;
  numero: number;
  nomeDoModelo: (id: string) => string;
  vozNome: string;
  acoes?: AcoesDaCena;
  /** "Esta cena foi feita para começar no fim da cena X…" */
  avisoDoComeco?: string | null;
  /** as versões anteriores prontas, com a posição delas em `versoes` */
  versoes?: { indice: number; versao: CenaDaLinha }[];
  onVoltarVersao?: (indice: number) => void;
  /** a versão que está voltando (posição), para o carregamento no botão */
  voltandoVersao?: number | null;
  /** linha a mais no topo do detalhe (ex.: de que vídeo a cena original veio) */
  topo?: ReactNode;
}) {
  const fala = cena.fala.trim();
  // a cena pronta pode vir com um aviso do servidor (ex.: a legenda não entrou, a
  // cena refeita não saiu): a frase já é humana e a cena continua valendo
  const aviso = cena.estado === "pronta" ? cena.erro?.trim() || null : null;
  const provedor = BRAND_LABEL[cena.modelo.provedor] ?? cena.modelo.provedor;
  // a versão que veio do "Mudar um detalhe": o pedido da mudança e o modelo de edição
  const mudanca = correcaoDaCena(cena);
  const mudadaCom = rotuloDaMudanca(cena, nomeDoModelo);
  const pronta = cena.estado === "pronta";
  // o estilo da referência que foi ao modelo nesta cena (o plano, contado a partir de 1)
  const estiloUsado = cena.envio?.estilo?.trecho ? cena.envio.estilo : null;
  // a versão de antes: a guardada por último
  // só com a cena pronta e nada andando nela (o servidor recusaria, e com uma tentativa em
  // curso a lista ainda não tem a versão em uso)
  const podeVoltar = pronta && !cena.em_uso;
  const anterior = podeVoltar && versoes.length ? Math.max(...versoes.map((v) => v.indice)) : null;
  return (
    <section
      aria-labelledby="linha-detalhe"
      className="space-y-4 rounded-[20px] border border-[var(--via-border-soft)] bg-white px-5 py-4 sm:px-6"
      data-testid="linha-detalhe"
    >
      <h2 id="linha-detalhe" className="text-[15px] font-medium text-[var(--via-text-primary)]">
        Cena {numero}
      </h2>
      {pronta && (acoes.onMudarDetalhe || acoes.onRefazer || acoes.refazerBloqueado) ? (
        // as duas ações que mudam a cena, grandes e sempre visíveis, com o resultado de cada uma
        <div className="grid gap-2.5 sm:grid-cols-2" data-testid="linha-acoes-principais">
          {acoes.onMudarDetalhe ? (
            <AcaoGrande
              icone={<PencilLine aria-hidden="true" />}
              titulo="Mudar um detalhe"
              frase="Muda só o que você pedir no clipe pronto. O resto da cena fica igual."
              onClick={acoes.onMudarDetalhe}
              testId="linha-detalhe-mudar"
            />
          ) : null}
          {acoes.onRefazer || acoes.refazerBloqueado ? (
            <AcaoGrande
              icone={<RefreshCw aria-hidden="true" />}
              titulo="Gerar de novo"
              frase={
                acoes.refazerBloqueado ??
                "Cria outro clipe a partir do mesmo começo. Pode trocar o modelo."
              }
              onClick={acoes.onRefazer}
              testId="linha-detalhe-refazer"
            />
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2" data-testid="linha-acoes">
        {!pronta && acoes.onRefazer ? (
          <AcaoDaCena type="button" onClick={acoes.onRefazer} data-testid="linha-detalhe-refazer">
            <RefreshCw aria-hidden="true" />
            Refazer
          </AcaoDaCena>
        ) : null}
        {acoes.mover ? (
          <>
            <AcaoDaCena
              type="button"
              disabled={!acoes.mover.antes}
              aria-disabled={acoes.mover.ocupado || undefined}
              aria-busy={acoes.mover.ocupado || undefined}
              onClick={acoes.mover.ocupado ? undefined : (acoes.mover.antes ?? undefined)}
              data-testid="linha-mover-antes"
            >
              <ArrowLeft aria-hidden="true" />
              Mover para antes
            </AcaoDaCena>
            <AcaoDaCena
              type="button"
              disabled={!acoes.mover.depois}
              aria-disabled={acoes.mover.ocupado || undefined}
              aria-busy={acoes.mover.ocupado || undefined}
              onClick={acoes.mover.ocupado ? undefined : (acoes.mover.depois ?? undefined)}
              data-testid="linha-mover-depois"
            >
              Mover para depois
              <ArrowRight aria-hidden="true" />
            </AcaoDaCena>
          </>
        ) : null}
        {anterior !== null && onVoltarVersao ? (
          // só depois de mudar ou gerar de novo: volta à versão de antes (as outras ficam na lista)
          <AcaoDaCena
            type="button"
            disabled={voltandoVersao !== null}
            aria-busy={voltandoVersao === anterior || undefined}
            onClick={() => onVoltarVersao(anterior)}
            data-testid="linha-voltar-anterior"
          >
            {voltandoVersao === anterior ? <Spinner /> : <Undo2 aria-hidden="true" />}
            {voltandoVersao === anterior ? "Voltando…" : "Voltar à versão anterior"}
          </AcaoDaCena>
        ) : null}
        {acoes.onApagar ? (
          <AcaoDaCena
            type="button"
            disabled={acoes.apagando}
            aria-busy={acoes.apagando || undefined}
            onClick={acoes.onApagar}
            data-testid="linha-apagar"
          >
            {acoes.apagando ? <Spinner /> : <Trash2 aria-hidden="true" />}
            {acoes.apagando ? "Apagando…" : "Apagar"}
          </AcaoDaCena>
        ) : null}
      </div>
      {topo}
      {avisoDoComeco ? (
        <div
          className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] border border-[var(--via-border-soft)] bg-[var(--via-navy-04)] px-3 py-2.5 text-sm text-[var(--via-text-body)]"
          role="note"
          data-testid="linha-aviso-do-comeco"
        >
          <span className="flex min-w-0 flex-1 gap-2">
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--via-navy)]" />
            <span>{avisoDoComeco}</span>
          </span>
          {acoes.onRefazer ? (
            <Button type="button" variant="outline" size="sm" onClick={acoes.onRefazer}>
              <RefreshCw aria-hidden="true" />
              {pronta ? "Gerar de novo" : "Refazer"}
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className="grid gap-6 md:grid-cols-[1.5fr_1fr_1fr]">
        <Bloco titulo="O que você pediu">
          <p className="whitespace-pre-wrap">{cena.pedido}</p>
          {estiloUsado ? (
            <p className="text-[var(--via-text-muted)]" data-testid="linha-detalhe-estilo">
              Estilo da referência: plano {estiloUsado.plano + 1}
            </p>
          ) : null}
          {mudanca?.texto ? (
            <p className="whitespace-pre-wrap text-[var(--via-text-muted)]">
              Mudança: “{mudanca.texto}”
            </p>
          ) : null}
        </Bloco>
        <Bloco titulo="Fala e legenda">
          <p>{fala ? `“${fala}”` : "Sem fala nesta cena."}</p>
          <p className="text-xs text-[var(--via-text-muted)]">
            {fala
              ? `${vozNome} · ${aviso ? "saiu sem legenda" : cena.legenda ? "legenda ligada" : "legenda desligada"}`
              : "Sem narração e sem legenda"}
          </p>
        </Bloco>
        <Bloco titulo="Modelo e custo">
          <p>
            {cena.tipo === "original"
              ? "Vídeo original"
              : (mudadaCom ?? nomeDoModelo(cena.modelo.id))}{" "}
            · {cena.seg} s · {cena.resolucao}
          </p>
          <p className="text-xs text-[var(--via-text-muted)]">
            {cena.custo_usd != null && cena.custo_usd > 0
              ? `${formatCusto(cena.custo_usd)} na sua conta do ${provedor}`
              : cena.tipo === "original"
                ? `Preparo do original: ${textoEmReal(CUSTO_DO_PREPARO)} na sua conta do Replicate`
                : `Sem estimativa · cobrado na sua conta do ${provedor}`}
          </p>
        </Bloco>
      </div>
      {aviso ? (
        <p
          className="flex gap-2 border-t border-[var(--via-border-soft)] pt-3 text-sm text-[var(--via-text-body)]"
          role="note"
          data-testid="linha-detalhe-aviso"
        >
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--via-navy)]" />
          <span>{aviso}</span>
        </p>
      ) : null}
      {versoes.length ? (
        <div
          className="space-y-1.5 border-t border-[var(--via-border-soft)] pt-3"
          data-testid="linha-versoes"
        >
          <h3 className="text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--via-text-muted)]">
            Versões desta cena ({versoes.length})
          </h3>
          <ul className="divide-y divide-[var(--via-border-soft)]">
            {versoes.map(({ indice, versao }) => (
              <li key={indice} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0 text-sm text-[var(--via-text-body)]">
                  {rotuloDaMudanca(versao, nomeDoModelo) ?? nomeDoModelo(versao.modelo.id)} ·{" "}
                  {versao.seg} s
                  <span className="text-[var(--via-text-muted)]">
                    {" · "}
                    {quando(versao.pronta_em ?? versao.pedida_em)}
                  </span>
                </span>
                {onVoltarVersao && podeVoltar ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={voltandoVersao !== null}
                    aria-busy={voltandoVersao === indice || undefined}
                    onClick={() => onVoltarVersao(indice)}
                  >
                    {voltandoVersao === indice ? <Spinner /> : null}
                    {voltandoVersao === indice ? "Voltando…" : "Voltar para esta"}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

/** "16/11, 14:32" */
function quando(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1 text-sm text-[var(--via-text-body)]">
      <h3 className="text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--via-text-muted)]">
        {titulo}
      </h3>
      {children}
    </div>
  );
}

/** A linha "Veio do vídeo V-XXXX" da cena original (com o cadeado). */
export function OrigemDaCena({ children }: { children: ReactNode }) {
  return (
    <p
      className="flex items-center gap-2 text-sm text-[var(--via-text-body)]"
      data-testid="linha-origem"
    >
      <Lock aria-hidden="true" className="size-4 shrink-0 text-[var(--via-navy)]" />
      <span>{children}</span>
    </p>
  );
}

/** Uma das duas ações que mudam a cena: ícone, nome e o resultado em uma linha. */
function AcaoGrande({
  icone,
  titulo,
  frase,
  onClick,
  testId,
}: {
  icone: ReactNode;
  titulo: string;
  frase: string;
  /** sem ação: desabilitado, e a frase diz por quê */
  onClick?: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className="flex items-start gap-3 rounded-[14px] border border-[var(--via-border-soft)] bg-white px-4 py-3.5 text-left text-[var(--via-text-primary)] transition-colors hover:bg-[var(--via-navy-06)] focus-visible:shadow-[var(--via-shadow-focus)] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-white [&_svg]:mt-0.5 [&_svg]:size-5 [&_svg]:shrink-0"
      data-testid={testId}
    >
      {icone}
      <span className="min-w-0">
        <span className="block text-[15px] font-medium">{titulo}</span>
        <span className="mt-0.5 block text-[13px] leading-snug text-[var(--via-text-muted)]">
          {frase}
        </span>
      </span>
    </button>
  );
}

/**
 * Ação da linha de baixo do detalhe (mover, voltar à versão, apagar): botão com borda,
 * 40 px, sempre visível. O "outline" do DS vira texto sublinhado; aqui a ação precisa
 * parecer botão (pedido do dono do produto, protótipo aprovado em 17/11).
 */
function AcaoDaCena({
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode }) {
  return (
    <button
      {...props}
      type="button"
      className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[10px] border border-[var(--via-border-soft)] bg-white px-3.5 text-sm font-medium text-[var(--via-text-primary)] transition-colors hover:bg-[var(--via-navy-06)] focus-visible:shadow-[var(--via-shadow-focus)] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-white aria-disabled:cursor-not-allowed aria-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0"
    >
      {children}
    </button>
  );
}
