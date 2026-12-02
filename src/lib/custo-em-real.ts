// ---------------------------------------------------------------------------
// Custo em real (19/11/2026): todo preço do app é guardado em dólar (é como os
// provedores cobram) e a tela mostra em real pela PTAX do dia, que o servidor
// busca no Banco Central (supabase/functions/_shared/cotacao.ts, ação `cotacao`
// da provider-credits). Sem cotação usável, a tela mostra em dólar e avisa.
//
// A cotação fica num store do módulo: as funções puras que montam frases de
// custo (portão de geração, catálogo de vídeo) chamam `formatCusto` sem receber
// a cotação por parâmetro; o componente que mostra custo assina com
// `useCotacao()` para redesenhar quando ela chega. Quem carrega é o layout da
// área logada (`useCarregarCotacao`).
// ---------------------------------------------------------------------------

import { useSyncExternalStore } from "react";

import { formatUsd, formatUsdRate } from "@/lib/format-usd";

export interface CotacaoDolar {
  /** reais por dólar (PTAX de venda) */
  valor: number;
  /** dia da PTAX, AAAA-MM-DD */
  data: string;
}

/** Cotação mais velha que isso não é mais "a do dia": a tela volta ao dólar. */
const VALIDADE_DIAS = 7;
const CHAVE_LOCAL = "cotacao-dolar";

/** A cotação serve para converter? Formato certo e PTAX de até 7 dias. */
export function cotacaoUsavel(c: unknown, agora: Date = new Date()): CotacaoDolar | null {
  const v = c as Partial<CotacaoDolar> | null;
  if (!v || typeof v !== "object") return null;
  const valor = Number(v.valor);
  if (!Number.isFinite(valor) || valor < 1 || valor > 30) return null;
  if (typeof v.data !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v.data)) return null;
  const dia = Date.parse(`${v.data}T12:00:00-03:00`);
  if (Number.isNaN(dia) || agora.getTime() - dia > VALIDADE_DIAS * 24 * 60 * 60 * 1000) return null;
  return { valor, data: v.data };
}

// --- store -----------------------------------------------------------------

let atual: CotacaoDolar | null = lerLocal();
const ouvintes = new Set<() => void>();

function lerLocal(): CotacaoDolar | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(CHAVE_LOCAL);
    return raw ? cotacaoUsavel(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** Troca a cotação do app (o layout chama ao ler do servidor). */
export function definirCotacao(c: unknown): void {
  const nova = cotacaoUsavel(c);
  if (nova?.valor === atual?.valor && nova?.data === atual?.data) return;
  atual = nova;
  try {
    if (typeof window !== "undefined") {
      if (nova) window.localStorage.setItem(CHAVE_LOCAL, JSON.stringify(nova));
      else window.localStorage.removeItem(CHAVE_LOCAL);
    }
  } catch {
    // sem armazenamento (aba anônima): só não lembra entre visitas
  }
  ouvintes.forEach((fn) => fn());
}

export function cotacaoAtual(): CotacaoDolar | null {
  return atual;
}

/** A cotação de agora, redesenhando o componente quando ela muda. */
export function useCotacao(): CotacaoDolar | null {
  return useSyncExternalStore(
    (fn) => {
      ouvintes.add(fn);
      return () => ouvintes.delete(fn);
    },
    () => atual,
    () => null,
  );
}

// --- formatação ------------------------------------------------------------

const BRL = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Reais: "R$ 6,05", "R$ 1.084,00"; abaixo de um centavo, 3 casas ("R$ 0,005",
 * a leitura de um post), para o valor não virar zero nem "menos de".
 */
export function formatBrl(value: number | null | undefined): string {
  const v = Number(value ?? 0);
  if (!Number.isFinite(v) || v === 0) return "R$ 0,00";
  // saldo devedor de uma conta aparece com o sinal (não some da tela)
  if (v < 0) return `-${formatBrl(-v)}`;
  if (v < 0.01) return `R$ ${Math.max(v, 0.001).toFixed(3).replace(".", ",")}`;
  return `R$ ${BRL.format(v)}`;
}

/**
 * Um custo guardado em dólar, em real pela cotação. Sem cotação: em dólar, pelo
 * formato de quem chama (`emDolar`; a leitura de redes usa 3 casas).
 */
export function formatCusto(
  usd: number | null | undefined,
  cotacao: CotacaoDolar | null = atual,
  emDolar: (usd: number) => string = formatUsd,
): string {
  if (!cotacao) return emDolar(Number(usd ?? 0));
  return formatBrl(Number(usd ?? 0) * cotacao.valor);
}

/** Preço por segundo do catálogo: "R$ 0,20/s" (sem cotação: "US$ 0,036/s"). */
export function formatCustoRate(perSecond: number, cotacao: CotacaoDolar | null = atual): string {
  if (!cotacao) return formatUsdRate(perSecond);
  if (!Number.isFinite(perSecond)) return "R$ 0,00/s";
  const v = perSecond * cotacao.valor;
  const digits = v > 0 && v < 0.01 ? 4 : v < 1 ? 3 : 2;
  return `R$ ${v.toFixed(digits).replace(".", ",")}/s`;
}

/** "19/11" a partir de "2026-11-19". */
function diaMes(data: string): string {
  const [, m, d] = data.split("-");
  return `${d}/${m}`;
}

/** De quando é a conversão: "cotação de 19/11"; sem cotação, o aviso de que está em dólar. */
export function notaDaCotacao(cotacao: CotacaoDolar | null = atual): string {
  return cotacao
    ? `cotação de ${diaMes(cotacao.data)}`
    : "sem a cotação do dólar de hoje, valor em dólar";
}

/** A linha completa da cotação: "Dólar a R$ 5,42, cotação do Banco Central de 19/11". */
export function linhaDaCotacao(cotacao: CotacaoDolar | null = atual): string {
  return cotacao
    ? `Dólar a ${formatBrl(cotacao.valor)}, cotação do Banco Central de ${diaMes(cotacao.data)}`
    : "Sem a cotação do dólar de hoje: os valores estão em dólar.";
}

/**
 * Preço escrito em dólar dentro de um texto fixo ("US$ 0,157/s em 720p",
 * "cerca de US$ 0,003 do seu saldo"), em real pela cotação. Sem cotação, o
 * texto volta igual.
 */
export function textoEmReal(texto: string, cotacao: CotacaoDolar | null = atual): string {
  if (!cotacao) return texto;
  return texto.replace(
    /US\$\s?(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?)(\/s\b)?/g,
    (_, num: string, porSeg?: string) => {
      const usd = Number(num.replace(/\./g, "").replace(",", "."));
      if (!Number.isFinite(usd)) return _;
      return porSeg ? formatCustoRate(usd, cotacao) : formatBrl(usd * cotacao.valor);
    },
  );
}
