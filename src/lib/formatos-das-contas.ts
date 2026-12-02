// O padrão de formatos vem das contas (F5 de docs/plano-multicontas.md e 6.5 de
// docs/multi-marcas.md, 22/11/2026). Espelho de
// supabase/functions/_shared/formatos-das-contas.ts: a união dos formatos marcados em
// Contas (`zernio_account_formats`) das contas listadas agora que publicam (status ok).
// Conta nova sem chave no mapa conta com os formatos da rede. Sem conta, o servidor
// faz um carrossel. É padrão (o que sai sem formato marcado), nunca permissão.

import {
  CANAIS_DE_PECA,
  CHANNEL_TYPES,
  formatoSaiNaRede,
  type ChannelType,
} from "@/hooks/use-channels";

export interface ContaParaPadrao {
  accountId: string;
  platform: string;
  status?: string;
}

export type MapaDeFormatos = Record<string, { formats?: unknown } | undefined>;

/**
 * Formatos de peça da rede (sem Reel; rede que saiu do app, como o X, não tem nenhum).
 * O LinkedIn tem o post e o carrossel (que sai lá como documento PDF).
 */
export function formatosDaRede(platform: string): ChannelType[] {
  return CANAIS_DE_PECA.filter((tipo) => formatoSaiNaRede(tipo, platform));
}

export function formatosDoPadrao(
  contas: readonly ContaParaPadrao[],
  mapa: MapaDeFormatos | null | undefined,
): ChannelType[] {
  const escolhidos = new Set<ChannelType>();
  for (const conta of contas) {
    if ((conta.status ?? "ok") !== "ok") continue;
    const marcados = mapa?.[conta.accountId];
    const lista: unknown[] = marcados
      ? Array.isArray(marcados.formats)
        ? marcados.formats
        : []
      : formatosDaRede(conta.platform);
    for (const tipo of lista) {
      if (
        CANAIS_DE_PECA.includes(tipo as ChannelType) &&
        formatoSaiNaRede(tipo as string, conta.platform)
      ) {
        escolhidos.add(tipo as ChannelType);
      }
    }
  }
  return CHANNEL_TYPES.filter((tipo) => escolhidos.has(tipo));
}
