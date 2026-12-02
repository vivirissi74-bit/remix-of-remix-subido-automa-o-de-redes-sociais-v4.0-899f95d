// _shared/conta-pedida.ts — a conta pedida no publicar é conferida antes de sair
// (F7 para a peça e F10 para o vídeo, docs/plano-multicontas.md 2.9 e 2.12).
//
// Uma conferência só, para peça e vídeo não divergirem. Puro: quem chama lê a lista
// do Zernio (a do perfil e a da chave) e, se a conta não estiver nela, confirma na
// leitura estrita antes de recusar (a lista do perfil pode falhar em silêncio).

export type ConferenciaDaConta =
  | 'ok'
  /** fora da lista lida: quem chama confirma na leitura estrita antes de recusar */
  | 'nao_listada'
  | 'outra_rede'
  | 'fora_do_plano'
  | 'reconectar';

/**
 * A conta pedida pode receber o post nesta rede? `rede` é a do Zernio ('instagram',
 * 'tiktok', 'linkedin'…); sem rede conhecida, a rede não é conferida.
 */
export function conferirConta(
  contas: readonly { accountId: string; platform: string; status: string }[],
  rede: string | null | undefined,
  accountId: string,
): ConferenciaDaConta {
  const conta = contas.find((c) => c.accountId === accountId);
  if (!conta) return 'nao_listada';
  if (rede && conta.platform !== rede) return 'outra_rede';
  if (conta.status === 'over_limit') return 'fora_do_plano';
  if (conta.status === 'reconnect') return 'reconectar';
  return 'ok';
}
