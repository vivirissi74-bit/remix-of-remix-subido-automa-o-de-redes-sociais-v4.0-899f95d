// Estado do desenho em camadas de uma peça de modelo (ação `camadas` do edit-slide), no próprio
// item: andamento enquanto desenha, fim visível quando termina inteiro e, quando
// não sai inteiro, o motivo com o próximo passo (trocar a IA em Ajustes ou
// desenhar de novo). Usado no Criar (StepPublish) e na página da peça.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import { DEFAULT_PROVIDER } from "@/components/ai-role-grid";
import { AiCostLine } from "@/components/biblioteca/ai-cost-line";
import { SuccessCheck } from "@/components/ui/feedback";
import { Spinner } from "@/components/ui/spinner";
import { useAppSetting, type AiProviders } from "@/hooks/use-app-settings";
import { supabase } from "@/integrations/supabase/client";
import {
  andamentoDasCamadas,
  avisoDasCamadas,
  camadasConcluidasAgora,
  slidesDoDeNovo,
  type CamadasJob,
} from "@/lib/camadas";
import { getFunctionError } from "@/lib/edge-functions";
import { avisoDoDesenhoDeNovo } from "@/lib/slide-edit";

export function CamadasStatus({
  pieceId,
  job,
  compacto = false,
  pendentes,
  pausadoPor,
}: {
  pieceId: string;
  job: CamadasJob | null | undefined;
  /** linha pequena (faixa do Criar) em vez do bloco da página da peça */
  compacto?: boolean;
  /** a fila de redesenho (adapted_content.camadas_pendentes): o que estava nela também falta */
  pendentes?: Record<string, unknown> | null;
  /** por que "Desenhar de novo" espera agora (ex.: ajuste à mão sem salvar), com a frase */
  pausadoPor?: string;
}) {
  const queryClient = useQueryClient();
  const providers = useAppSetting<AiProviders>("ai_providers");
  const deNovo = useMutation({
    mutationFn: async () => {
      // terminou com falhas: só elas; parou no meio: só os que faltam (pedir a peça inteira
      // redesenharia do original os slides que tinham desenho feito com pedido)
      const indices = slidesDoDeNovo(job, Date.now(), pendentes) ?? undefined;
      const { error } = await supabase.functions.invoke("edit-slide", {
        body: { action: "camadas", piece_id: pieceId, ...(indices ? { indices } : {}) },
      });
      if (error) {
        const lido = await getFunctionError(
          error,
          "Não deu para pedir o desenho agora. Tente de novo.",
        );
        throw new Error(lido.message);
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["piece", pieceId] });
      void queryClient.invalidateQueries({ queryKey: ["pieces"] });
    },
  });
  const texto = compacto ? "text-xs" : "text-sm";
  const andamento = andamentoDasCamadas(job);
  if (andamento) {
    return (
      <p
        role="status"
        aria-busy="true"
        className={`flex items-center gap-1.5 tabular-nums text-[var(--via-text-muted)] ${texto}`}
      >
        <Spinner className="size-3.5" />
        {andamento}.{" "}
        {job?.total === 1 ? "Ele muda quando ficar pronto." : "Cada slide muda quando fica pronto."}
      </p>
    );
  }
  const aviso = avisoDasCamadas(job, Date.now(), pendentes);
  // quantos slides o "Desenhar de novo" desenha (null = não se sabe: a frase diz por slide)
  const chamadasDoDeNovo = avisoDoDesenhoDeNovo(
    (providers.data?.generator ?? DEFAULT_PROVIDER).driver,
    slidesDoDeNovo(job, Date.now(), pendentes)?.length ?? null,
  );
  if (aviso) {
    return (
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${texto}`} role="status">
        <span className="text-[var(--via-text-muted)]">{aviso.texto}</span>
        {aviso.acao === "ajustes" ? (
          <Link to="/config" search={{ aba: "ia" }} className="font-medium underline">
            Abrir Ajustes › IA
          </Link>
        ) : (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 font-medium underline disabled:opacity-60"
            disabled={deNovo.isPending || Boolean(pausadoPor)}
            onClick={() => deNovo.mutate()}
          >
            {deNovo.isPending ? (
              <>
                <Spinner className="size-3.5" />
                Pedindo o desenho…
              </>
            ) : (
              "Desenhar de novo"
            )}
          </button>
        )}
        {deNovo.isError ? (
          <span className="text-[var(--via-text-muted)]">{deNovo.error.message}</span>
        ) : null}
        {aviso.acao === "de_novo" && pausadoPor ? (
          <span className="basis-full text-[var(--via-text-muted)]">{pausadoPor}</span>
        ) : null}
        {/* na faixa do Criar e do onboarding, conteúdo de carrossel não mostra custo (20/11) */}
        {aviso.acao === "de_novo" && !compacto ? (
          // provedor, modelo e o teto de chamadas antes do clique (o desenho usa a IA de Texto)
          <span className="flex basis-full flex-col gap-0.5" data-testid="custo-desenhar-de-novo">
            <AiCostLine role="generator" />
            {chamadasDoDeNovo ? (
              <span className="text-[var(--via-text-muted)]">{chamadasDoDeNovo}</span>
            ) : null}
          </span>
        ) : null}
      </div>
    );
  }
  if (camadasConcluidasAgora(job)) {
    return (
      <p role="status" className={`flex items-center gap-1.5 ${texto}`}>
        <SuccessCheck />
        Slides desenhados no estilo do modelo. Próximo: confira cada slide.
      </p>
    );
  }
  return null;
}
