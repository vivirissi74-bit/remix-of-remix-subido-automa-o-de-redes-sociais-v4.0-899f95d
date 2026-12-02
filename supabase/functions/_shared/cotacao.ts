// _shared/cotacao.ts — o dólar do dia para mostrar custo em real (19/11/2026).
//
// Fonte: PTAX de venda do Banco Central, pela API pública do BCB (Olinda,
// CotacaoDolarPeriodo). A PTAX do dia sai por volta das 13h; antes disso, e em
// fim de semana e feriado, vale a do último dia útil. Guardada em
// app_settings `cotacao_dolar` ({ valor, data, buscado_em, fonte }) e relida no
// servidor só quando venceu (ver `cotacaoVencida`): o app é o relógio, a tela
// pede a ação `cotacao` da provider-credits e o servidor decide se busca.
// Puro, menos `buscarPtax` (que recebe o fetch para o teste).

export const CHAVE_COTACAO = 'cotacao_dolar';
export const FONTE_PTAX = 'PTAX do Banco Central';

export interface Cotacao {
  /** reais por dólar (PTAX de venda) */
  valor: number;
  /** dia da PTAX, AAAA-MM-DD */
  data: string;
  /** quando o servidor buscou, ISO */
  buscado_em: string;
  fonte: string;
  /** última tentativa que falhou, ISO (evita bater no BCB a cada tela enquanto ele está fora) */
  tentado_em?: string;
}

/** Releitura mínima enquanto a PTAX do dia não saiu. */
const RELER_A_CADA_MS = 6 * 60 * 60 * 1000;
/** Janela para achar o último dia útil (feriado prolongado incluso). */
const DIAS_PARA_TRAS = 10;

/** O dia de hoje em Brasília (AAAA-MM-DD): a PTAX é do calendário brasileiro. */
export function hojeEmBrasilia(agora: Date = new Date()): string {
  // Brasília é UTC-3 o ano todo desde 2019 (sem horário de verão).
  return new Date(agora.getTime() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function mmddaaaa(iso: string): string {
  const [a, m, d] = iso.split('-');
  return `${m}-${d}-${a}`;
}

/** Endereço da consulta da PTAX dos últimos dias até hoje. */
export function urlPtax(agora: Date = new Date()): string {
  const fim = hojeEmBrasilia(agora);
  const inicio = hojeEmBrasilia(new Date(agora.getTime() - DIAS_PARA_TRAS * 24 * 60 * 60 * 1000));
  return (
    'https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/' +
    'CotacaoDolarPeriodo(dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)' +
    `?@dataInicial='${mmddaaaa(inicio)}'&@dataFinalCotacao='${mmddaaaa(fim)}'` +
    '&$format=json&$select=cotacaoVenda,dataHoraCotacao'
  );
}

/** A última PTAX de venda da resposta do BCB; null se a resposta não serve. */
export function lerPtax(json: unknown): { valor: number; data: string } | null {
  const linhas = (json as { value?: unknown })?.value;
  if (!Array.isArray(linhas)) return null;
  let melhor: { valor: number; data: string; quando: string } | null = null;
  for (const linha of linhas) {
    const l = linha as { cotacaoVenda?: unknown; dataHoraCotacao?: unknown };
    const valor = Number(l.cotacaoVenda);
    const quando = typeof l.dataHoraCotacao === 'string' ? l.dataHoraCotacao : '';
    // faixa de sanidade: um dólar fora disso é resposta quebrada, não cotação
    if (!Number.isFinite(valor) || valor < 1 || valor > 30) continue;
    if (!/^\d{4}-\d{2}-\d{2}/.test(quando)) continue;
    if (!melhor || quando > melhor.quando) melhor = { valor, data: quando.slice(0, 10), quando };
  }
  return melhor ? { valor: melhor.valor, data: melhor.data } : null;
}

/** A cotação guardada, se tiver o formato certo. */
export function cotacaoValida(v: unknown): Cotacao | null {
  const c = v as Partial<Cotacao> | null;
  if (!c || typeof c !== 'object') return null;
  const valor = Number(c.valor);
  if (!Number.isFinite(valor) || valor < 1 || valor > 30) return null;
  if (typeof c.data !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(c.data)) return null;
  if (typeof c.buscado_em !== 'string' || Number.isNaN(Date.parse(c.buscado_em))) return null;
  const tentado = typeof c.tentado_em === 'string' && !Number.isNaN(Date.parse(c.tentado_em)) ? c.tentado_em : undefined;
  return {
    valor,
    data: c.data,
    buscado_em: c.buscado_em,
    fonte: typeof c.fonte === 'string' ? c.fonte : FONTE_PTAX,
    ...(tentado ? { tentado_em: tentado } : {}),
  };
}

/**
 * Precisa buscar de novo? Sem cotação, sim. Com a PTAX de hoje, não. Sem a de
 * hoje (antes das 13h, fim de semana, feriado), só depois de 6 h da última busca.
 */
export function cotacaoVencida(c: Cotacao | null, agora: Date = new Date()): boolean {
  if (!c) return true;
  if (c.data >= hojeEmBrasilia(agora)) return false;
  const ultima = Math.max(Date.parse(c.buscado_em), c.tentado_em ? Date.parse(c.tentado_em) : 0);
  return agora.getTime() - ultima >= RELER_A_CADA_MS;
}

/** Busca a PTAX no BCB. Erro de rede ou resposta estranha: null (a tela mostra em dólar). */
export async function buscarPtax(
  agora: Date = new Date(),
  fetchFn: typeof fetch = fetch,
): Promise<Cotacao | null> {
  try {
    const res = await fetchFn(urlPtax(agora), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const lida = lerPtax(await res.json());
    return lida ? { ...lida, buscado_em: agora.toISOString(), fonte: FONTE_PTAX } : null;
  } catch {
    return null;
  }
}
