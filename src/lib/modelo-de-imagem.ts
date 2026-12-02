// O nome do modelo de imagem escolhido em Ajustes › IA, como a lista de lá mostra
// ("Gemini 3 Pro Image"). Usado nas linhas de custo do slide inteiro (o Criar e o
// campo "O que mudar neste slide" do slide que é imagem).

import { DRIVER_LABEL } from "@/components/ai-role-grid";
import { MODELS_BY_DRIVER, type AiProviderConfig } from "@/hooks/use-app-settings";
import { INCLUSO_IMAGEM } from "../../supabase/functions/_shared/modelos-inclusos";

export function nomeDoModeloDeImagem(cfg: AiProviderConfig): string {
  const model = cfg.model?.trim() || (cfg.driver === "lovable-gateway" ? INCLUSO_IMAGEM : "");
  const rotulo = MODELS_BY_DRIVER[cfg.driver]?.find((opcao) => opcao.value === model)?.label;
  return rotulo?.split(" — ")[0]?.trim() || model || DRIVER_LABEL[cfg.driver];
}
