// Chave nova = talvez conta nova. Vozes e apresentadores salvos no app foram criados
// numa conta; se a chave trocou de conta, eles somem lá e o app seguia mostrando
// "pronto" até o vídeo falhar (teste de 10/11/2026: 6 de 9 falhas vieram disso).
//
// Ao gravar ELEVEN_API_KEY ou HEYGEN_API_KEY, confere cada voz e cada apresentador na
// conta da chave nova. O que não existe é marcado (a tela já mostra o erro e o
// "Tentar de novo"); o que voltou a existir (a pessoa voltou para a conta antiga) é
// desmarcado. Só desmarca o que esta conferência marcou: a frase é o marcador.

import { getLook, heygenStatus } from '../_shared/heygen.ts';

export const VOZ_EM_OUTRA_CONTA =
  'Esta voz não está na conta da ElevenLabs conectada agora. Crie de novo ou escolha outra.';
export const APRESENTADOR_EM_OUTRA_CONTA =
  'Este apresentador foi preparado em outra conta da HeyGen: prepare de novo nesta conta.';
/** Frases que esta conferência já gravou (a primeira versão citava um botão que nem toda tela tem). */
export const MARCAS_DE_APRESENTADOR = [
  APRESENTADOR_EM_OUTRA_CONTA,
  'Este apresentador foi preparado em outra conta da HeyGen. Clique em "Tentar de novo" para preparar nesta conta.',
];

/** O que conferir: o id no provedor e como aparece para a pessoa. */
export interface Item {
  id: string;
  nome: string;
  /** id no provedor (voz da ElevenLabs ou look da HeyGen) */
  ref: string;
  /** já marcado por esta conferência numa troca anterior */
  marcado: boolean;
}

export type Existe = (ref: string) => Promise<boolean | null>;

/**
 * Separa o que sumiu do que voltou. `existe` devolve null quando não dá para saber
 * (rede, chave recusada): esse item fica como está, nunca é marcado por dúvida.
 */
export async function conferir(itens: Item[], existe: Existe): Promise<{ sumiram: Item[]; voltaram: Item[] }> {
  const sumiram: Item[] = [];
  const voltaram: Item[] = [];
  const cache = new Map<string, boolean | null>();
  for (const item of itens) {
    if (!cache.has(item.ref)) cache.set(item.ref, await existe(item.ref));
    const ok = cache.get(item.ref);
    if (ok === false) sumiram.push(item);
    else if (ok === true && item.marcado) voltaram.push(item);
  }
  return { sumiram, voltaram };
}

/** Frase do aviso: até 3 nomes, depois "e mais N". null quando nada sumiu. */
export function avisoDaConta(provedor: 'ElevenLabs' | 'HeyGen', o_que: string, nomes: string[]): string | null {
  const unicos = [...new Set(nomes)];
  if (!unicos.length) return null;
  const lista = unicos.length <= 3
    ? unicos.join(', ')
    : `${unicos.slice(0, 3).join(', ')} e mais ${unicos.length - 3}`;
  return `Chave salva, mas não estão nesta conta da ${provedor}: ${lista}. ${o_que}`;
}

// ── consultas aos provedores ────────────────────────────────────────────────

export function elevenExiste(key: string): Existe {
  return async (voiceId) => {
    try {
      const r = await fetch(`https://api.elevenlabs.io/v1/voices/${encodeURIComponent(voiceId)}`, {
        headers: { 'xi-api-key': key },
        signal: AbortSignal.timeout(8_000),
      });
      await r.body?.cancel();
      if (r.ok) return true;
      return r.status === 404 || r.status === 400 ? false : null;
    } catch {
      return null;
    }
  };
}

export function heygenExiste(key: string): Existe {
  return async (lookId) => {
    try {
      await getLook(key, lookId);
      return true;
    } catch (err) {
      return heygenStatus(err) === 404 ? false : null;
    }
  };
}
