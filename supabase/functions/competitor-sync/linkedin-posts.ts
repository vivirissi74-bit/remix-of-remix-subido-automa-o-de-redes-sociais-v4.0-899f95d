// competitor-sync › action 'linkedin-posts': lê todos os posts do perfil pessoal do
// LinkedIn pelo Treg do cliente e guarda em app_settings `linkedin_posts:<conta>`.
//
// Mora aqui (e não numa função nova: o Lovable recusa função nova desde 15/11) porque
// esta função já é a leitora de perfis pelo Treg, só de administrador, com o custo
// mostrado antes. Uma leitura por clique: a tela lê o que ficou guardado, sem pagar de
// novo a cada abertura.
//
// POST { action: 'linkedin-posts', account_id, perfil? }
//   perfil: o endereço ou o nome do perfil, só quando a pessoa digitou (a tela não pede
//   o que dá para saber). Sem ele, nesta ordem: o perfil da leitura anterior; o da conta
//   no Zernio (GET /v1/accounts/{id}: vanityName ou profileUrl, _shared/linkedin-perfil.ts).
//   → { leitura: PostsDoLinkedinGuardados }
// Erros com o motivo e o próximo passo: perfil_necessario, perfil_invalido,
// treg_not_configured, sem_posts, treg_<código do Treg>.

import { linkedinSlug } from '../_shared/linkedin-perfil.ts';
import {
  chaveDosPostsDoLinkedin,
  contaDoZernioValida,
  lerPostsGuardados,
  mensagemDoTreg,
  paraGuardar,
  readLinkedinPostsByTreg,
  type LeituraDoLinkedin,
  type PostsDoLinkedinGuardados,
} from '../_shared/treg-linkedin.ts';
import { TregError } from '../_shared/treg.ts';

export interface DepsDoLinkedin {
  token: () => Promise<string | null>;
  lerGuardado: (key: string) => Promise<unknown>;
  guardar: (key: string, value: PostsDoLinkedinGuardados) => Promise<void>;
  /**
   * O perfil da conta no Zernio ("maria-s"), sem perguntar à pessoa; null quando o
   * Zernio não tem (ou não respondeu). Só é chamado sem perfil pedido nem leitura anterior.
   */
  perfilDaConta?: (accountId: string) => Promise<string | null>;
  ler?: (token: string, slug: string) => Promise<LeituraDoLinkedin>;
  now?: () => Date;
}

export type RespostaDoLinkedin =
  | { ok: true; leitura: PostsDoLinkedinGuardados }
  | { ok: false; status: number; code: string; message: string };

const falha = (status: number, code: string, message: string): RespostaDoLinkedin => ({
  ok: false,
  status,
  code,
  message,
});

/** O perfil pela conta do Zernio; falha ou resposta estranha vira null (a tela pergunta). */
async function perfilDoZernio(deps: DepsDoLinkedin, accountId: string): Promise<string | null> {
  if (!deps.perfilDaConta) return null;
  try {
    const slug = await deps.perfilDaConta(accountId);
    return slug ? linkedinSlug(slug) : null;
  } catch (error) {
    console.warn(
      '[competitor-sync] perfil do LinkedIn pelo Zernio:',
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

export async function lerPostsDoLinkedin(
  deps: DepsDoLinkedin,
  body: Record<string, unknown>,
): Promise<RespostaDoLinkedin> {
  if (!contaDoZernioValida(body.account_id)) {
    return falha(400, 'invalid_input', 'Escolha a conta do LinkedIn no Desempenho e tente de novo.');
  }
  const key = chaveDosPostsDoLinkedin(body.account_id);
  const anterior = lerPostsGuardados(await deps.lerGuardado(key));

  const pedido = typeof body.perfil === 'string' && body.perfil.trim() ? body.perfil : null;
  if (pedido && !linkedinSlug(pedido)) {
    return falha(
      400,
      'perfil_invalido',
      'Esse endereço não é de um perfil pessoal do LinkedIn. Cole o endereço que começa com linkedin.com/in/.',
    );
  }
  const slug = pedido
    ? linkedinSlug(pedido)
    : (anterior?.perfil ?? (await perfilDoZernio(deps, body.account_id)));
  if (!slug) {
    // antes de gastar: a tela mostra o campo do endereço (uma vez; depois fica a leitura)
    return falha(
      400,
      'perfil_necessario',
      'Não achamos o endereço do seu perfil na conta conectada. Cole o endereço do perfil para ler.',
    );
  }

  const token = await deps.token();
  if (!token) {
    return falha(400, 'treg_not_configured', 'Conecte o Treg AI para ler os posts do seu perfil.');
  }

  let leitura: LeituraDoLinkedin;
  try {
    leitura = await (deps.ler ?? ((t, s) => readLinkedinPostsByTreg(t, s)))(token, slug);
  } catch (error) {
    if (error instanceof TregError) {
      // 401/403 do Treg não é a sessão da pessoa: não pode parecer "saia e entre de novo"
      const status = error.status === 401 || error.status === 403 ? 400 : error.status;
      return falha(status, `treg_${error.code}`, mensagemDoTreg(error));
    }
    throw error;
  }
  if (leitura.posts.length === 0) {
    // a leitura anterior fica: uma resposta vazia não apaga o que já estava na tela
    return falha(
      404,
      'sem_posts',
      'Não encontramos posts públicos neste perfil. Confira o endereço do perfil e tente de novo.',
    );
  }

  const guardado = paraGuardar(slug, leitura, deps.now?.() ?? new Date());
  await deps.guardar(key, guardado);
  return { ok: true, leitura: guardado };
}
