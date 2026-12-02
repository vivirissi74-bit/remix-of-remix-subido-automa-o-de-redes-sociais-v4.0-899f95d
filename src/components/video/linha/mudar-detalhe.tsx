import { Info, Lock, RotateCcw } from "lucide-react";
import { useId, useState } from "react";
import { ExemploDoModelo } from "@/components/video/linha/exemplo-do-modelo";

import { BrandIcon } from "@/components/brand-icon";
import {
  GateEstimateLine,
  type GateEstimateState,
} from "@/components/generation/gate-estimate-line";
import { Moldura, Palco, SeloDaMoldura } from "@/components/video/linha/palco";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useOpcoesDaCorrecao } from "@/hooks/use-linha-do-tempo";
import { confirmacaoDaMudanca } from "@/components/video/linha/confirmar-mudanca";
import { contadorDeCaracteres } from "@/lib/contador-de-caracteres";
import { humanizeError } from "@/lib/humanize-error";
import { openIntegration } from "@/lib/integration-modal";
import {
  custoDaOpcao,
  estimativaDaMudanca,
  faltaContaDoReplicate,
  faltaParaMudar,
  MUDANCA_MAX,
  type OpcaoDeCorrecao,
} from "@/lib/linha-da-tela";
import type { CenaDaLinha, Formato } from "@/lib/linha-do-tempo";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// "Mudar um detalhe da cena N", no palco: muda só o que a pessoa pedir no clipe
// pronto, com um dos modelos de edição de vídeo (scene_v2v do catálogo), e o
// resto da cena fica igual. É mais um jeito de criar uma versão nova da cena: a de
// agora fica no vídeo até a mudada chegar, e dá para voltar a ela. Os modelos vêm
// do servidor (`linha_correcao_opcoes`, sem custo), cada um com o custo nesta
// cena e o que preserva; nenhum vem escolhido (a escolha é da pessoa). Uma ação
// navy: "Mudar a cena N", com a estimativa antes e a confirmação com o custo
// (gasta no modelo de edição, como o Gerar da cena).
// ---------------------------------------------------------------------------

export function MudarDetalheForm({
  jobId,
  formato,
  cena,
  numero,
  clipeUrl,
  enviando,
  bloqueio = null,
  onMudar,
  onCancelar,
}: {
  jobId: string;
  formato: Formato;
  cena: CenaDaLinha;
  numero: number;
  /** link da versão de agora (toca na moldura) */
  clipeUrl: string | undefined;
  /** o pedido está indo ao servidor */
  enviando: boolean;
  /** trava que não é da cena (ex.: teto de vídeos em produção, com aviso acima) */
  bloqueio?: string | null;
  /** A confirmação com o custo espera a promessa: fecha quando o servidor responde. */
  onMudar: (pedido: { texto: string; modelId: string }) => void | Promise<unknown>;
  onCancelar: () => void;
}) {
  const opcoes = useOpcoesDaCorrecao(jobId, cena);
  const { isAdmin } = useIsAdmin();
  const [texto, setTexto] = useState("");
  const [modeloId, setModeloId] = useState<string | null>(null);
  // mudar gasta no modelo de edição: confirma com o custo antes, como o Gerar da cena
  const [confirmando, setConfirmando] = useState(false);
  const campoId = useId();
  const grupoId = useId();
  const lista: OpcaoDeCorrecao[] = opcoes.data?.opcoes ?? [];
  const escolhida = lista.find((o) => o.model_id === modeloId) ?? null;
  const falta = faltaParaMudar(texto, escolhida);
  const pode = !falta && !bloqueio && !enviando;
  const contador = contadorDeCaracteres(texto, MUDANCA_MAX);
  const est = estimativaDaMudanca(escolhida, cena.seg);
  const estimativa: GateEstimateState = opcoes.isLoading
    ? { kind: "loading" }
    : opcoes.isError
      ? {
          kind: "error",
          error: opcoes.error as Error,
          onRetry: () => void opcoes.refetch(),
        }
      : !est
        ? { kind: "pending", reason: "Escolha o modelo da mudança." }
        : est.usd != null
          ? { kind: "catalog", maxUsd: est.usd, dependsOn: est.depende }
          : { kind: "none", reason: est.depende };

  const mudar = () => {
    if (!pode || !escolhida) return;
    return onMudar({ texto: texto.trim(), modelId: escolhida.model_id });
  };

  const moldura = (
    <Moldura formato={formato}>
      {clipeUrl ? (
        <video
          key={clipeUrl}
          src={clipeUrl}
          autoPlay
          muted
          loop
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
  );

  return (
    <Palco
      formato={formato}
      moldura={moldura}
      ocupado={enviando}
      formulario
      testId="linha-palco-mudar"
    >
      <form
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (pode && escolhida) setConfirmando(true);
        }}
        data-testid="linha-mudar-form"
      >
        <div className="space-y-1">
          <h2 className="text-lg font-medium text-[var(--via-text-primary)]">
            Mudar um detalhe da cena {numero}
          </h2>
          <p className="text-sm text-[var(--via-text-muted)]">
            Muda só o que você pedir no clipe pronto: o resto da cena fica igual. A cena de agora
            fica até a corrigida chegar, e dá para voltar a ela.
          </p>
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <Label htmlFor={campoId}>O que mudar nesta cena</Label>
            <span
              className={cn(
                "text-xs tabular-nums",
                contador.passou
                  ? "font-medium text-[var(--via-text-primary)]"
                  : "text-[var(--via-text-muted)]",
              )}
              data-testid="linha-mudar-contador"
            >
              {contador.rotulo}
            </span>
          </div>
          <Textarea
            id={campoId}
            rows={3}
            value={texto}
            onChange={(event) => setTexto(event.target.value)}
            placeholder="Ex.: deixe o gato mais realista, com pelo de verdade; o resto igual"
            disabled={enviando}
            data-testid="linha-mudar-texto"
          />
          {/* o exemplo do modelo de edição escolhido (sem escolha, nenhum) */}
          <ExemploDoModelo
            modeloId={modeloId}
            nome={lista.find((o) => o.model_id === modeloId)?.nome}
            contexto="edicao"
            atual={texto}
            onUsar={setTexto}
            desabilitado={enviando}
          />
        </div>

        <div className="space-y-1.5">
          <p className="text-sm font-medium text-[var(--via-text-primary)]" id={grupoId}>
            Modelo da mudança
          </p>
          {opcoes.isLoading ? (
            <div
              className="space-y-2"
              aria-busy="true"
              role="status"
              aria-label="Carregando os modelos"
            >
              <Skeleton className="h-[68px] w-full rounded-[14px]" />
              <Skeleton className="h-[68px] w-full rounded-[14px]" />
              <Skeleton className="h-[68px] w-full rounded-[14px]" />
            </div>
          ) : opcoes.isError ? (
            <div className="flex flex-wrap items-center gap-3" role="alert">
              <p className="text-sm text-[var(--via-text-body)]">
                {humanizeError(opcoes.error instanceof Error ? opcoes.error.message : null)}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={opcoes.isFetching}
                aria-busy={opcoes.isFetching || undefined}
                onClick={() => void opcoes.refetch()}
              >
                {opcoes.isFetching ? <Spinner /> : <RotateCcw aria-hidden="true" />}
                {opcoes.isFetching ? "Tentando…" : "Tentar de novo"}
              </Button>
            </div>
          ) : lista.length ? (
            <>
              <RadioGroup
                value={modeloId ?? ""}
                onValueChange={(v) => setModeloId(v || null)}
                aria-labelledby={grupoId}
                className="gap-2"
                disabled={enviando}
              >
                {lista.map((o) => (
                  <LinhaDaOpcao
                    key={o.model_id}
                    opcao={o}
                    seg={cena.seg}
                    marcada={o.model_id === modeloId}
                    grupo={grupoId}
                  />
                ))}
              </RadioGroup>
              {faltaContaDoReplicate(lista) ? (
                isAdmin ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openIntegration("replicate")}
                  >
                    <BrandIcon name="replicate" />
                    Conectar o Replicate
                  </Button>
                ) : (
                  <p className="text-sm text-[var(--via-text-muted)]">
                    Peça a um administrador para conectar o Replicate.
                  </p>
                )
              ) : null}
            </>
          ) : (
            <p className="flex gap-2 text-sm text-[var(--via-text-body)]" role="note">
              <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--via-navy)]" />
              {opcoes.data?.motivo ?? "Nenhum modelo de edição de vídeo está disponível agora."}
            </p>
          )}
        </div>

        <div className="space-y-2 border-t border-[var(--via-border-soft)] pt-4">
          <GateEstimateLine
            estimate={estimativa}
            action={
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" onClick={onCancelar} disabled={enviando}>
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={!pode}
                  aria-busy={enviando || undefined}
                  data-testid="linha-mudar-enviar"
                >
                  {enviando ? <Spinner /> : null}
                  {enviando ? "Enviando…" : `Mudar a cena ${numero}`}
                </Button>
              </div>
            }
          />
          {falta && !enviando ? (
            // o botão desabilitado sempre diz por quê (o teto de vídeos ativos já tem aviso acima)
            <p className="text-xs text-[var(--via-text-muted)]" role="status">
              {falta}
            </p>
          ) : null}
        </div>
      </form>

      {confirmando && est ? (
        <ConfirmDialog
          open
          onOpenChange={setConfirmando}
          {...confirmacaoDaMudanca({ numero, usd: est.usd, depende: est.depende })}
          onConfirm={async () => {
            await mudar();
          }}
        />
      ) : null}
    </Palco>
  );
}

/** Um modelo de edição: nome, custo nesta cena e o que preserva; indisponível com o motivo. */
function LinhaDaOpcao({
  opcao,
  seg,
  marcada,
  grupo,
}: {
  opcao: OpcaoDeCorrecao;
  seg: number;
  marcada: boolean;
  grupo: string;
}) {
  const id = `${grupo}-${opcao.model_id.replace(/[^\w-]/g, "-")}`;
  const fora = !opcao.disponivel;
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex items-start gap-3 rounded-[14px] border px-3.5 py-3 transition-colors",
        // selecionado: borda fina e tinta leve
        marcada
          ? "border-[var(--via-navy)] bg-[var(--via-navy-04)]"
          : "border-[var(--via-border-soft)]",
        fora ? "cursor-not-allowed" : "cursor-pointer hover:bg-[var(--via-navy-06)]",
      )}
      data-testid={`linha-mudar-modelo-${opcao.model_id.replace(/\//g, "-")}`}
    >
      <RadioGroupItem id={id} value={opcao.model_id} disabled={fora} className="mt-0.5" />
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <span
            className={cn(
              "inline-flex items-center gap-2 text-sm font-medium text-[var(--via-text-primary)]",
              fora && "opacity-60",
            )}
          >
            <BrandIcon name="replicate" className="size-4 shrink-0" />
            {opcao.nome}
          </span>
          {fora ? null : (
            <span className="text-sm text-[var(--via-text-primary)]">
              {custoDaOpcao(opcao, seg)}
            </span>
          )}
        </span>
        {opcao.preserva ? (
          <span className={cn("block text-sm text-[var(--via-text-body)]", fora && "opacity-60")}>
            {opcao.preserva}
          </span>
        ) : null}
        {fora && opcao.motivo ? (
          <span className="flex items-start gap-1.5 text-sm font-medium text-[var(--via-text-primary)]">
            <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            {opcao.motivo}
          </span>
        ) : null}
      </span>
    </label>
  );
}
