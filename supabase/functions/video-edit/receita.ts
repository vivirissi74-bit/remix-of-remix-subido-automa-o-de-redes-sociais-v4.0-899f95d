// A receita que o video_render entrega ao Claude da pessoa: a do render (Reels) ou a da
// montagem pelo plano, com o domínio da instância na frase do acesso à rede. A lista
// de acesso à rede da conta do Claude recusa o domínio do Supabase da instância até a
// pessoa liberar, e cada cliente tem o seu: a receita leva o endereço certo.
// Puro, sem rede (testado em receita_test.ts).

import { comDominio } from '../_shared/help-content.ts';
import { RECEITA_DA_MONTAGEM } from '../_shared/roteiro.ts';
import { REGRA_DA_FALHA, RENDER_RECIPE } from '../_shared/video-receita.ts';

/** A receita de montagem mais o que é técnico do envio (o resto da RENDER_RECIPE é de Reels 9:16). */
export const RECEITA_DA_MONTAGEM_RENDER = `${RECEITA_DA_MONTAGEM}

PREPARO E ENVIO
- video_render traz source_url (o vídeo do apresentador), anexos (as cenas ao vivo e gravações que a pessoa enviou), marca (cor, destaque, fonte, logo) e envio. Baixe tudo com curl -fL; link vencido, chame video_render de novo.
- video_ver traz a transcrição por palavra (índice, palavra, início e fim em segundos) e quadros: é por ela que você acha o tempo de cada passo.
- O formato final é o do plano (plano.formato). Entregue o MP4 por PUT em envio.url com content-type video/mp4 e chame video_entregar com fontes e ficou_de_fora.
- ${REGRA_DA_FALHA}`;

/** `supabaseUrl`: o SUPABASE_URL da função, de onde saem os links de download e de envio. */
export function receitaDoRender(montagem: boolean, supabaseUrl: string | null | undefined): string {
  return comDominio(montagem ? RECEITA_DA_MONTAGEM_RENDER : RENDER_RECIPE, supabaseUrl);
}
