// invite-user/conta.ts — o que o convite faz com a conta que encontra (sem rede, testável).
//
// Desde 30/11/2026 o convite cria a conta já ativa (e-mail confirmado) e manda o
// link para a pessoa criar a senha. Antes a conta nascia esperando o aceite, e,
// com a confirmação de e-mail desligada no Auth da instância, um cadastro com o
// e-mail do convidado ativava essa conta e entregava a sessão a quem pediu, sem
// senha nenhuma (signup do GoTrue com autoconfirm). Conta ativa recusa esse
// cadastro como "já cadastrado".

import { estaBanida } from './acesso.ts';

/** O que o convite lê da conta do Auth. */
export interface ContaDoAuth {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
  last_sign_in_at?: string | null;
  banned_until?: string | null;
  user_metadata?: Record<string, unknown> | null;
}

export type DestinoDaConta =
  /** sem conta: cria já ativa e manda o link */
  | { acao: 'criar' }
  /** acesso removido antes: devolve; manda o link se a pessoa ainda não criou a senha */
  | { acao: 'devolver'; link: boolean }
  /** convidada que ainda não criou a senha: manda o link de novo */
  | { acao: 'reenviar' }
  /** conta em uso: o papel muda na lista de usuários */
  | { acao: 'ja_existe' };

/**
 * Ainda não criou a senha: nunca entrou, ou abriu o link (que já cria a sessão,
 * e um antivírus de e-mail pode abrir antes da pessoa) e saiu sem salvar. A marca
 * `convite` só sai quando a senha é criada em /nova-senha. A pessoa pode editar a
 * marca, mas o máximo que consegue é um e-mail de senha para ela mesma.
 */
export function aguardaSenha(conta: ContaDoAuth): boolean {
  return !conta.last_sign_in_at || conta.user_metadata?.convite === true;
}

export function destinoDaConta(conta: ContaDoAuth | null, agora = Date.now()): DestinoDaConta {
  if (!conta) return { acao: 'criar' };
  const semSenha = aguardaSenha(conta);
  if (estaBanida(conta.banned_until, agora)) return { acao: 'devolver', link: semSenha };
  return semSenha ? { acao: 'reenviar' } : { acao: 'ja_existe' };
}

/**
 * Conta de convite antigo, ainda sem confirmar: fica ativa antes de o link sair,
 * para que um cadastro com o e-mail dela não a tome.
 */
export function precisaAtivar(conta: ContaDoAuth): boolean {
  return !conta.email_confirmed_at;
}

/**
 * Senha que ninguém conhece, gravada quando o admin ativa uma conta de convite
 * antigo: a conta só entra pelo link. Sem isso, uma senha posta por outra pessoa
 * antes da confirmação passaria a valer (o link de recuperação apagava essa senha;
 * a ativação pelo admin não apaga). Leva minúscula, maiúscula, número e símbolo
 * para passar em qualquer exigência de senha do Auth.
 */
export function senhaAleatoria(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(36));
  const corpo = btoa(String.fromCharCode(...bytes)).replace(/[^A-Za-z0-9]/g, '');
  return `${corpo}aA1!`;
}
