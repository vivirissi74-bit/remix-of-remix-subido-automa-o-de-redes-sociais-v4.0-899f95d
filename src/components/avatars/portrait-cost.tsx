import { formatCusto, useCotacao } from "@/lib/custo-em-real";
import { BrandIcon } from "@/components/brand-icon";
import { useReplicateVideoModels } from "@/hooks/use-video-models";

// ---------------------------------------------------------------------------
// Retrato do apresentador gerado por IA: provedor, modelo e custo à vista antes
// do clique (regra do produto: toda geração mostra isso; sem preço cadastrado,
// "Sem estimativa", nunca a linha sumindo). O modelo é o primário do catálogo
// na capacidade `avatar_identity`, o mesmo que o servidor usa.
// ---------------------------------------------------------------------------

export function PortraitCostLine({ className }: { className?: string }) {
  useCotacao();
  const models = useReplicateVideoModels("avatar_identity");
  const model = models.data?.find((m) => m.isDefault) ?? models.data?.[0] ?? null;
  const cost =
    model?.usdPerImage != null && !model.costUnverified
      ? `${formatCusto(model.usdPerImage)} por retrato`
      : "Sem estimativa";
  return (
    <p
      className={`flex flex-wrap items-center gap-x-1.5 text-xs text-[var(--via-text-muted)] ${className ?? ""}`}
      data-testid="retrato-custo"
      aria-busy={models.isLoading}
    >
      <BrandIcon name="replicate" className="size-3.5" />
      Replicate · {models.isLoading
        ? "conferindo o modelo…"
        : (model?.label ?? "modelo padrão")} · {models.isLoading ? "conferindo o custo…" : cost}
    </p>
  );
}
