// invite-user/acesso.ts — regras de "Remover acesso" sem rede (testáveis).
//
// Remover = apagar os papéis e banir a conta no Auth. Banir e não excluir: a
// exclusão apagaria em cascata o histórico de gasto da pessoa (usage_events) e
// deixaria sem dono os vídeos, peças e itens do Contexto que ela criou. O ban
// recusa entrar e renovar a sessão; o acesso em aberto acaba quando o token
// atual vence. Convidar o mesmo e-mail de novo devolve o acesso.

/** Ban sem prazo prático (100 anos), no formato que o Auth aceita. */
export const BAN_SEM_PRAZO = '876000h';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type MotivoRecusa = 'id_invalido' | 'a_si_mesmo' | 'ultimo_admin' | 'nao_encontrado';

/**
 * Pode remover? `papeisDoAlvo` são os papéis atuais da pessoa; `admins` é quantas
 * contas têm papel admin na instância (o gatilho user_roles_keep_one_admin também
 * barra, isto só dá a mensagem certa antes).
 */
export function recusaRemover(
  quemPede: string,
  alvo: unknown,
  papeisDoAlvo: string[],
  admins: number,
  existe: boolean,
): MotivoRecusa | null {
  if (typeof alvo !== 'string' || !UUID.test(alvo)) return 'id_invalido';
  if (alvo === quemPede) return 'a_si_mesmo';
  if (!existe) return 'nao_encontrado';
  if (papeisDoAlvo.includes('admin') && admins <= 1) return 'ultimo_admin';
  return null;
}

export const MENSAGEM_RECUSA: Record<MotivoRecusa, string> = {
  id_invalido: 'Pessoa inválida.',
  a_si_mesmo: 'Você não pode remover o seu próprio acesso. Peça a outro administrador.',
  ultimo_admin: 'A instância precisa de ao menos um administrador. Torne outra pessoa administradora antes.',
  nao_encontrado: 'Esta pessoa não está mais na instância.',
};

/** A conta está banida agora (acesso removido)? */
export function estaBanida(bannedUntil: string | null | undefined, agora = Date.now()): boolean {
  if (!bannedUntil) return false;
  const fim = Date.parse(bannedUntil);
  return Number.isFinite(fim) && fim > agora;
}
