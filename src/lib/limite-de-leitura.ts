// Cota de leituras das redes (429 `rate_limited` do zernio-proxy) no Desempenho.
//
// Relato do Samuel (30/11/2026): depois de algumas trocas de conta e de período a cota
// acabou e a tela inteira virou a mensagem do limite, sumindo com os números que já
// estavam ali. Regra: com dado em cache, a releitura que bate no limite mantém o que
// está na tela e diz de quando são os números e quando atualiza; sem dado nenhum, aí
// sim a mensagem com "Tentar de novo". Puro: testado em limite-de-leitura.test.ts.

/** A cota de leituras das redes acabou: a resposta 429 do zernio-proxy, com a espera. */
export class LimiteDeLeitura extends Error {
  /** segundos até liberar (o `retry_after_seconds` do servidor); null quando não veio */
  readonly esperaSegundos: number | null;

  constructor(mensagem: string, esperaSegundos: number | null) {
    super(mensagem);
    this.name = "LimiteDeLeitura";
    this.esperaSegundos = esperaSegundos;
  }
}

export const ehLimiteDeLeitura = (erro: unknown): erro is LimiteDeLeitura =>
  erro instanceof LimiteDeLeitura;

/** A espera do `details` do 429 (`{ retry_after_seconds }`); null quando não veio. */
export function esperaDoLimite(details: unknown): number | null {
  if (typeof details !== "object" || details === null) return null;
  const v = (details as { retry_after_seconds?: unknown }).retry_after_seconds;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.ceil(v) : null;
}

/** Sem a espera na resposta: tenta de novo depois de um minuto. */
const ESPERA_PADRAO_S = 60;

/** O que o aviso lê de uma consulta (o resultado do React Query serve como está). */
export interface LeituraNaTela {
  data: unknown;
  error: unknown;
  dataUpdatedAt: number;
  errorUpdatedAt: number;
}

export interface LimiteNaTela {
  /** a hora dos números na tela: a leitura mais antiga que não atualizou (null: nenhuma tinha) */
  numerosDe: number | null;
  /** alguma leitura bateu no limite sem dado nenhum na tela */
  faltaDado: boolean;
  /** quando a cota libera (ms): a tela lê de novo nessa hora */
  liberaEm: number;
}

/** As leituras da tela que bateram no limite; null quando nenhuma bateu. */
export function limiteNaTela(leituras: readonly LeituraNaTela[]): LimiteNaTela | null {
  let numerosDe: number | null = null;
  let faltaDado = false;
  let liberaEm = 0;
  let algum = false;
  for (const l of leituras) {
    if (!ehLimiteDeLeitura(l.error)) continue;
    algum = true;
    // sem leitura que deu certo (data ausente ou nunca atualizada): nada desta na tela
    if (l.data === undefined || l.dataUpdatedAt <= 0) faltaDado = true;
    else numerosDe = numerosDe === null ? l.dataUpdatedAt : Math.min(numerosDe, l.dataUpdatedAt);
    const espera = l.error.esperaSegundos ?? ESPERA_PADRAO_S;
    liberaEm = Math.max(liberaEm, l.errorUpdatedAt + espera * 1000);
  }
  return algum ? { numerosDe, faltaDado, liberaEm } : null;
}

/** Minutos inteiros até a hora (no mínimo 1: "em 0 min" não diz nada). */
export function minutosAte(ms: number, agora: number): number {
  return Math.max(1, Math.ceil((ms - agora) / 60_000));
}

/** "15:04" (hora local). */
export function horaCurta(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * O aviso discreto sobre os números que ficaram na tela:
 * "Os números são de 15:04; atualiza de novo em 8 min."
 */
export function avisoDoLimite(limite: LimiteNaTela, agora: number): string {
  const quando = `atualiza de novo em ${minutosAte(limite.liberaEm, agora)} min`;
  if (limite.faltaDado) {
    return `Parte dos números não chegou: muitas leituras das redes em pouco tempo. A tela ${quando}.`;
  }
  return limite.numerosDe !== null
    ? `Os números são de ${horaCurta(limite.numerosDe)}; ${quando}.`
    : `Muitas leituras das redes em pouco tempo; a tela ${quando}.`;
}

/** Sem dado nenhum para mostrar: o motivo e quando tentar (o botão "Tentar de novo" vem junto). */
export function mensagemDoLimite(
  erro: LimiteDeLeitura,
  errorUpdatedAt: number,
  agora: number,
): string {
  const libera = errorUpdatedAt + (erro.esperaSegundos ?? ESPERA_PADRAO_S) * 1000;
  return `Muitas leituras das redes em pouco tempo. Tente de novo em ${minutosAte(libera, agora)} min.`;
}
