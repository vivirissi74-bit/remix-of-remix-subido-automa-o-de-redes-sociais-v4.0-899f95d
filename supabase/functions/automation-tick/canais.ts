import type { ChannelType } from "../_shared/types.ts";
import { soCanaisDePeca } from "../_shared/canais.ts";

/**
 * Famílias → tipos concretos. Espelha src/hooks/use-channels.ts (ponto 10). Só os
 * canais das redes do app: X, Threads e Facebook saíram em 23/11/2026 (o gatilho
 * antigo de "post de texto" passa a criar só o post do LinkedIn).
 */
export const CHANNELS_BY_FAMILY: Record<string, ChannelType[]> = {
  story: ["instagram_stories"],
  carrossel: ["instagram_carousel"],
  post_imagem: ["instagram_post"],
  post_texto: soCanaisDePeca<ChannelType>(["x_post", "threads_post", "linkedin_post", "facebook_post"]),
};

/**
 * Formatos que o gatilho cria (F3, C6 de docs/multi-marcas.md 6.3): os da família que
 * estão no padrão (F5: os formatos das contas que publicam); com nenhum ligado, a família inteira (nunca "todos os ligados", que
 * daria peça de outro formato, e nunca a família toda sempre: uma família com vários
 * formatos gastaria uma peça por formato a cada execução).
 */
export function canaisDoGatilho(familia: string, ligados: readonly ChannelType[]): ChannelType[] {
  const daFamilia = CHANNELS_BY_FAMILY[familia] ?? [];
  const ligadosDaFamilia = daFamilia.filter((tipo) => ligados.includes(tipo));
  if (ligadosDaFamilia.length > 0) return ligadosDaFamilia;
  // F5: padrão vazio (sem conta, Zernio fora ou lento) não pode multiplicar peças: um formato só
  if (ligados.length === 0) return daFamilia.slice(0, 1);
  return daFamilia;
}

