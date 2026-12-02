// Para onde o link do convite leva: a tela "Crie sua senha" (/nova-senha) do
// próprio app. Sem isto o convidado entrava logado e nunca definia senha;
// quando a sessão caía, não tinha como voltar.
//
// O endereço do app vem de quem convidou (a origem do pedido, conferida contra
// os endereços do app) ou do site publicado gravado em app_settings.public_app.
// Endereço local só vale quando não há outro: convite mandado do servidor de
// desenvolvimento não pode levar o convidado para 127.0.0.1 se existe um site.

import { origemPermitida } from '../_shared/cors-restrito.ts';

const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

function origemHttps(valor: string | null | undefined): string | null {
  if (!valor) return null;
  try {
    const url = new URL(valor);
    return url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}

/** Endereço da tela de senha do convite, ou null quando não dá para saber o app. */
export function destinoDoConvite(origem: string | null, publicado: string | null): string | null {
  const site = origemHttps(publicado);
  const pedido = origem && origemPermitida(origem, site) ? origem : null;
  const escolhido = pedido && !LOCAL.test(pedido) ? pedido : site ?? pedido;
  return escolhido ? `${escolhido}/nova-senha` : null;
}
