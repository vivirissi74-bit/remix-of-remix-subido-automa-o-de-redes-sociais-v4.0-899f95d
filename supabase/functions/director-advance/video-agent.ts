// director-advance/video-agent.ts — consulta da sessão paga do Video Agent da HeyGen.
//
// A falha do trabalho (sessão `failed`, pediu decisão, vídeo `failed`) descarta a sessão
// e falha o job com a frase. Antes ela saía como Error comum de dentro do try, o catch a
// lia como queda passageira (heygenTransient), o passo voltava calado e o tick seguinte
// criava OUTRA sessão paga com chave nova, sem fim. Agora sai como `FalhaDoAgente`, que
// nunca é passageira. O "Retomar" cria a tentativa nova, só por clique da pessoa.
//
// Puro: a rede e o banco entram pelas ferramentas.

import { HeygenError, heygenStatus, videoResult, type AgentSession, type HeygenVideo } from '../_shared/heygen.ts';
import { NotConnectedError } from '../_shared/not-connected.ts';

/** Falha do próprio trabalho na HeyGen (não da consulta): o job falha com a frase. */
export class FalhaDoAgente extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FalhaDoAgente';
  }
}

/**
 * Erro de rede, 409, 429 ou 5xx na consulta da HeyGen: o trabalho segue lá, tenta no
 * próximo tick. Falha do trabalho (`FalhaDoAgente`), HeygenError sem status e chave
 * ausente não são passageiras.
 */
export function heygenTransient(err: unknown): boolean {
  if (err instanceof FalhaDoAgente) return false;
  const status = heygenStatus(err);
  // 409: request_in_progress / resource_not_ready — a HeyGen pede para esperar
  if (status != null) return status === 409 || status === 429 || status >= 500;
  return !(err instanceof HeygenError) && !(err instanceof NotConnectedError);
}

/** O pedaço de `artifacts.agent` que a consulta lê e muda. */
export interface SessaoDoAgente {
  session_id?: string | null;
  session_status?: string;
  progress?: number;
  video_id?: string | null;
  attempt?: number;
}

export interface FerramentasDoAgente {
  sessao(sessionId: string): Promise<Pick<AgentSession, 'status' | 'progress' | 'video_id' | 'error'>>;
  video(videoId: string): Promise<HeygenVideo>;
  /**
   * Grava os artifacts do job. Com `falha`, grava no MESMO update o job como falhou,
   * com a frase: se a sessão saísse e o job ficasse em andamento (o update de falha
   * do motor engole erro), o tick seguinte criaria outra sessão paga.
   */
  gravar(falha: string): Promise<void>;
}

export const AGENTE_PEDIU_DECISAO =
  'O Video Agent pediu uma decisão que este fluxo não oferece. Reescreva a ideia com mais detalhes e gere de novo.';

/**
 * Uma consulta da sessão já paga. `null` = ainda rodando; `{ video, url }` = pronto
 * para baixar. Falha do trabalho: descarta a sessão (o Retomar cria outra, com chave
 * nova), grava e lança `FalhaDoAgente`. Erro da consulta (rede, status, chave) sobe
 * como veio, para quem chama decidir com `heygenTransient`.
 */
export async function consultarAgente(
  st: SessaoDoAgente, f: FerramentasDoAgente,
): Promise<{ video: HeygenVideo; url: string } | null> {
  const descartar = async (message: string): Promise<never> => {
    st.session_id = null;
    st.video_id = null;
    st.attempt = (st.attempt ?? 0) + 1;
    await f.gravar(message);
    throw new FalhaDoAgente(message);
  };
  if (!st.video_id) {
    const s = await f.sessao(st.session_id as string);
    st.session_status = s.status;
    st.progress = s.progress;
    if (s.status === 'failed') {
      return await descartar(`O Video Agent não conseguiu gerar o vídeo: ${s.error ?? 'sem motivo informado'}.`);
    }
    if (s.status === 'waiting_for_input') return await descartar(AGENTE_PEDIU_DECISAO);
    if (s.video_id) st.video_id = s.video_id;
  }
  if (!st.video_id) return null;
  const v = await f.video(st.video_id);
  let url: string | null;
  try {
    url = videoResult(v, 'o vídeo do Video Agent');
  } catch (err) {
    return await descartar((err as Error).message);
  }
  return url ? { video: v, url } : null;
}
