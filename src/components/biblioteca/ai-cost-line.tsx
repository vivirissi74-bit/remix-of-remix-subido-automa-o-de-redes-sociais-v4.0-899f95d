import { DEFAULT_PROVIDER, DRIVER_BRAND, modelShortLabel } from "@/components/ai-role-grid";
import { CustoLinha } from "@/components/video/custo-linha";
import { useAppSetting, type AiProviders } from "@/hooks/use-app-settings";

// ---------------------------------------------------------------------------
// Provedor, modelo e custo antes de gerar (regra do produto: a linha aparece
// sempre, ao lado do botão que gasta). Lê a IA escolhida em Ajustes › IA para o
// papel: "image" (fotos e artes) ou "generator" (texto da peça). A IA inclusa
// não tem custo; com chave própria ainda não há preço cadastrado, e a linha diz
// isso em vez de sumir.
// ---------------------------------------------------------------------------

const ROLE_WORD = { image: "Imagem", generator: "Texto" } as const;

export function AiCostLine({ role }: { role: keyof typeof ROLE_WORD }) {
  const providers = useAppSetting<AiProviders>("ai_providers");
  if (providers.isLoading) return null;
  const config = providers.data?.[role] ?? DEFAULT_PROVIDER;
  const included = config.driver === "lovable-gateway";
  // o nome do modelo como o card "IA desta peça" mostra (nunca o id técnico);
  // o provedor vai no logo da linha
  const nome = modelShortLabel(config, role);
  return (
    <span data-testid={`custo-${role}`} className="inline-flex">
      <CustoLinha
        marcas={[DRIVER_BRAND[config.driver]]}
        texto={
          included
            ? `${ROLE_WORD[role]}: ${nome} incluso · usa os créditos de IA do Lovable`
            : `${ROLE_WORD[role]}: ${nome} · Sem estimativa: é cobrado na sua conta do provedor`
        }
      />
    </span>
  );
}
