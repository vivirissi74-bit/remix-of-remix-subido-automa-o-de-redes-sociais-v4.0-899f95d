// _shared/canais.ts — canais que geram peça e redes do app.
//
// O Reel saiu do produto (13/11/2026): vídeo se cria em Vídeos. O tipo
// `instagram_reel` continua no enum do banco (peças antigas e a publicação do
// vídeo pronto no Instagram), mas nenhum caminho de geração pode oferecer,
// pedir, escolher ou ligar esse canal: o conector, a leitura da marca e a saga
// usam esta lista.
//
// Redes do app (23/11/2026, decisão do Samuel): Instagram, LinkedIn e TikTok.
// X, Threads e Facebook saíram: nada gera, oferece ou conecta essas redes, mas o
// tipo segue no enum, nos adaptadores e no publicar, para a peça antiga abrir e
// sair. Espelho de src/hooks/use-channels.ts (REDES_ATIVAS, CANAIS_OCULTOS).

import { CHANNEL_TYPES, type ChannelType } from './types.ts';

export const CANAL_REEL: ChannelType = 'instagram_reel';

/** Redes (plataformas do Zernio) que o app oferece para conectar e publicar. */
export const REDES_ATIVAS = ['instagram', 'linkedin', 'tiktok'] as const;

/** Canais das redes que saíram (só a peça antiga usa). */
export const CANAIS_OCULTOS: readonly ChannelType[] = ['x_post', 'threads_post', 'facebook_post'];

export const canalOculto = (canal: string): boolean => (CANAIS_OCULTOS as readonly string[]).includes(canal);

/** Canais em que o produto gera peça: todos menos o Reel e os das redes que saíram. */
export const CANAIS_DE_PECA: readonly ChannelType[] = CHANNEL_TYPES.filter(
  (t) => t !== CANAL_REEL && !canalOculto(t),
);

/** Só os canais em que o produto gera peça, na ordem pedida (tira Reel e os ocultos). */
export function soCanaisDePeca<T extends string>(canais: readonly T[]): T[] {
  return canais.filter((c) => (CANAIS_DE_PECA as readonly string[]).includes(c));
}

/** O que dizer na tela a quem pede Reel no Criar: onde o vídeo se cria (e de onde sai para o Instagram). */
export const AVISO_REEL = 'Vídeo não sai do Criar: crie em Vídeos, que publica no Instagram.';

/** Tira o Reel de uma lista de canais pedidos. */
export function semReel<T extends string>(canais: readonly T[]): T[] {
  return canais.filter((c) => c !== CANAL_REEL);
}

/** O pedido era só de Reel (nada sobra depois de tirar o Reel)? */
export function pediuSoReel(canais: readonly string[] | undefined): boolean {
  return Boolean(canais?.length) && semReel(canais ?? []).length === 0;
}
