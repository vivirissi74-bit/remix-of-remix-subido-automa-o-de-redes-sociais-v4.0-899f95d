// _shared/reference-costs.ts — quanto custa ler um post de referência pelo Treg
// e por qual provedor. Puro (sem rede e sem Deno): a faixa do Criar mostra a
// estimativa daqui antes de gastar e a edge `reference-model` usa a mesma
// tabela para montar a chamada e o teto.
//
// Provedor fixo por rede, nunca a rota automática do Treg (`treg.*`): ela pode
// cair num provedor que só devolve a capa do carrossel. Cada rota abaixo foi
// conferida com um post real em 10/11/2026 (docs/modelos-de-referencia.md):
// Instagram, carrossel de 9 imagens: 9 de 9 nos dois provedores;
// LinkedIn, documento de 6 páginas: 6 de 6.
// Rota nova só entra depois do mesmo teste.

export type ReferencePlatform = 'instagram' | 'linkedin';

export type ReferenceParser = 'scrapecreators_instagram' | 'tikhub_instagram' | 'tikhub_linkedin';

export interface TregRoute {
  /** id do endpoint no catálogo do Treg */
  endpoint: string;
  /** nome do parâmetro de consulta que leva o link do post */
  param: string;
  /** parâmetros fixos da rota */
  extra?: Record<string, string>;
  /** nome do provedor na tela */
  provider: string;
  /** preço por chamada, em dólar */
  usd: number;
  parser: ReferenceParser;
}

/** A primeira rota é a principal; as seguintes são reserva, na ordem. */
export const READ_ROUTES: Record<ReferencePlatform, TregRoute[]> = {
  instagram: [
    // TikHub primeiro: entrega a imagem em 1080 px. O ScrapeCreators manda o
    // original (até 4096 px), que estoura a memória da edge ao decodificar;
    // fica de reserva e só serve quando a imagem cabe (reference-images.ts).
    {
      endpoint: 'tikhub.x.instagram-v1-fetch-post-by-url',
      param: 'post_url',
      provider: 'TikHub',
      usd: 0.001,
      parser: 'tikhub_instagram',
    },
    {
      endpoint: 'scrapecreators.x.v1-instagram-post',
      param: 'url',
      extra: { trim: 'true' },
      provider: 'ScrapeCreators',
      usd: 0.00188,
      parser: 'scrapecreators_instagram',
    },
  ],
  linkedin: [
    {
      endpoint: 'tikhub.x.linkedin-web-v2-get-post-detail',
      param: 'url',
      provider: 'TikHub',
      usd: 0.001,
      parser: 'tikhub_linkedin',
    },
  ],
};

export function isReferencePlatform(platform: string): platform is ReferencePlatform {
  return platform === 'instagram' || platform === 'linkedin';
}

export interface ReadEstimate {
  /** o que a leitura custa quando a rota principal responde */
  usd: number;
  /** o máximo, se todas as reservas forem tentadas */
  max_usd: number;
  provider: string;
}

/** null = leitura sem custo (site, prints) ou rede sem rota cadastrada. */
export function estimateRead(platform: string): ReadEstimate | null {
  if (!isReferencePlatform(platform)) return null;
  const routes = READ_ROUTES[platform];
  return {
    usd: routes[0].usd,
    max_usd: round6(routes.reduce((sum, route) => sum + route.usd, 0)),
    provider: routes[0].provider,
  };
}

/**
 * Teto por chamada, enviado em X-Treg-Route-Max-Cost. O padrão do Treg é
 * US$ 1,00; aqui é o preço da rota com folga, para um reajuste pequeno do
 * provedor não derrubar a leitura.
 */
export function routeCeiling(route: TregRoute): number {
  return Math.max(0.005, round6(route.usd * 2));
}

/** "US$ 0,002" / "US$ 0,0019": dólar com vírgula, sem zeros sobrando. */
export function formatUsd(usd: number): string {
  const digits = usd >= 0.01 ? 2 : usd >= 0.001 ? 3 : 4;
  return `US$ ${usd.toFixed(digits).replace('.', ',')}`;
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}
