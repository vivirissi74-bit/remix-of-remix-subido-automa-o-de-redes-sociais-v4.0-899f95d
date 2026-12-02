// O redesenho do slide de modelo depois de uma edição (23/11/2026).
//
// O slide de modelo aparece pelo desenho em camadas (adapted_content.camadas). Quando a
// edição mexe no desenho ou na foto, o edit-slide refaz as camadas com o pedido em segundo
// plano (`redesenho: true` na resposta). A tela espera o desenho novo para conferir o
// pedido no slide que a pessoa vai ver, em vez de dizer "atualizado" com o desenho de antes.

import { CAMADAS_PARADAS_MS } from "@/lib/camadas";

export type EstadoDoRedesenho = "desenhando" | "pronto" | "falhou";

interface Adapted {
  camadas_job?: {
    status?: string;
    falhas?: number[];
    started_at?: string;
    atualizado_em?: string;
  } | null;
  camadas?: Record<string, { gerado_em?: string } | undefined> | null;
  camadas_pendentes?: Record<string, string> | null;
}

/** Quando o desenho deste slide foi feito (null = sem desenho). */
export function desenhoDoSlideEm(adapted: unknown, index: number): string | null {
  const a = (adapted ?? null) as Adapted | null;
  return a?.camadas?.[String(index)]?.gerado_em ?? null;
}

/**
 * Onde está o redesenho de um slide, pelo que a peça tem agora. `desde` é o
 * `gerado_em` do desenho antes do pedido.
 * - "pronto": nenhum desenho rodando nem pendente e o desenho do slide é outro;
 * - "falhou": terminou sem desenho novo (o slide fica com a planta, que já tem o
 *   pedido), ou o desenho "rodando" passou do prazo (a função do servidor caiu e
 *   nunca vai terminar: o mesmo prazo do servidor, CAMADAS_PARADAS_MS);
 * - "desenhando": ainda não terminou.
 */
export function estadoDoRedesenho(
  adapted: unknown,
  index: number,
  desde: string | null,
  agora: number = Date.now(),
): EstadoDoRedesenho {
  const a = (adapted ?? null) as Adapted | null;
  const job = a?.camadas_job;
  // a última notícia do trabalho (rodadas longas renovam o carimbo); sem ela, o começo
  const noticia = job?.atualizado_em ?? job?.started_at;
  const inicio = noticia ? Date.parse(noticia) : NaN;
  const parado =
    job?.status === "running" && Number.isFinite(inicio) && agora - inicio > CAMADAS_PARADAS_MS;
  if (job?.status === "running" && !parado) return "desenhando";
  // pendência de um trabalho que caiu não anda sozinha
  if (!parado && a?.camadas_pendentes && String(index) in a.camadas_pendentes) return "desenhando";
  const desenho = desenhoDoSlideEm(a, index);
  if (desenho && desenho !== desde) return "pronto";
  // terminou sem desenho novo: falhou neste slide (ou o desenho foi tirado); parou no meio também
  if (parado || job?.falhas?.includes(index) || !desenho) return "falhou";
  // job terminado mas o desenho ainda é o de antes: o pedido ainda vai começar
  return "desenhando";
}

/**
 * Quanto a tela espera o desenho novo por trás (com a peça aberta) antes de dizer
 * que ele não saiu: passa do prazo em que o servidor dá o trabalho por morto, então
 * "ainda desenhando" depois disso é trabalho que caiu sem gravar o fim.
 */
export const ESPERA_DO_REDESENHO_POR_TRAS_MS = 2 * CAMADAS_PARADAS_MS;

/** O aviso quando o desenho novo passa do prazo de tela. */
export const REDESENHO_DEMORA =
  "O desenho novo deste slide ainda está saindo. Ele aparece aqui sozinho; confira quando chegar.";

/** O desenho com o pedido não saiu: o slide fica na versão simples, que já tem o pedido. */
export const REDESENHO_FALHOU =
  "O desenho no estilo do modelo não saiu desta vez: o slide mostra a versão simples, já com o seu pedido. Para tentar de novo, use “Desenhar de novo”.";

/**
 * O desenho com o pedido nem começou e o prazo passou (sem trabalho parado, a tela
 * não mostra "Desenhar de novo"): o próximo passo é desfazer e pedir de novo (pedir por
 * cima aplicaria o pedido duas vezes).
 */
export const REDESENHO_NAO_COMECOU =
  "O desenho no estilo do modelo não saiu desta vez: o slide mostra a versão simples, já com o seu pedido. Para tentar de novo, use “Desfazer” no slide e peça outra vez.";

/** O próximo passo depois que o ajuste à mão de imagens e grafismos saiu. */
export const AJUSTE_PERDIDO_PROXIMO =
  "Ajuste de novo à mão, ou use “Desfazer” no slide: ele volta o slide e o desenho como estavam antes do pedido.";

/** O desenho novo não levou o ajuste à mão de imagens e grafismos (slide fora da tela). */
export const AJUSTE_PERDIDO = `As fotos e os grafismos que você tinha ajustado à mão voltaram ao lugar do desenho. ${AJUSTE_PERDIDO_PROXIMO}`;
