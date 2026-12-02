import { useSyncExternalStore } from "react";

/**
 * "A tela já abriu?" (lentidão L5): o que não é conteúdo da tela (sino, cotação
 * do dólar, estado do assistente, primeira batida do motor) espera o navegador
 * ficar ocioso depois da primeira tela, para não disputar a rede e a CPU do
 * backend com o que a pessoa veio ver. Vale uma vez por aba: depois de aberto,
 * fica aberto.
 */
export const ESPERA_MAX_MS = 2500;

let aberto = false;
let agendado = false;
const ouvintes = new Set<() => void>();

function abrir() {
  if (aberto) return;
  aberto = true;
  for (const o of ouvintes) o();
}

function agendar() {
  if (agendado || typeof window === "undefined") return;
  agendado = true;
  const ocioso =
    window.requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, ESPERA_MAX_MS));
  // ocioso, mas no máximo ESPERA_MAX_MS depois da primeira tela
  window.setTimeout(() => ocioso(abrir, { timeout: ESPERA_MAX_MS }), 300);
}

function assinar(ouvinte: () => void) {
  ouvintes.add(ouvinte);
  agendar();
  return () => {
    ouvintes.delete(ouvinte);
  };
}

export function telaJaAbriu(): boolean {
  agendar();
  return aberto;
}

export function useDepoisDeAbrir(): boolean {
  return useSyncExternalStore(assinar, telaJaAbriu, () => false);
}
