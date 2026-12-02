// _shared/papel.ts: quem pode o quê nas edges que gravam com a chave de serviço.
//
// A chave de serviço passa por fora dos gatilhos do banco (auth.uid() é nulo),
// então a regra do gatilho `content_pieces_guarda_papel` precisa ser repetida
// aqui, ANTES de gastar com IA: peça aprovada ou publicada só muda com admin.
// E conta sem papel na instância (cadastro que não passou por convite) não gera.

type Cliente = {
  rpc(nome: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error?: unknown }>;
  // deno-lint-ignore no-explicit-any
  from(tabela: string): any;
};

/** Status em que a peça só muda com um administrador (igual ao gatilho do banco). */
export const STATUS_SO_ADMIN: readonly string[] = ['approved', 'published'];

export function pecaSoAdmin(status: string | null | undefined): boolean {
  return typeof status === 'string' && STATUS_SO_ADMIN.includes(status);
}

export const MSG_PECA_SO_ADMIN =
  'Esta peça já foi aprovada. Só um administrador altera peça aprovada ou publicada.';
export const MSG_SEM_PAPEL =
  'Sua conta ainda não tem acesso a esta instância. Peça um convite a um administrador.';

export async function ehAdmin(service: Cliente, userId: string): Promise<boolean> {
  const { data } = await service.rpc('has_role', { _user_id: userId, _role: 'admin' });
  return data === true;
}

/**
 * A conta tem algum papel na instância? Falha de leitura NÃO conta como "sem
 * papel": lança, e a função responde 500 "tente de novo" em vez de mandar quem
 * tem acesso pedir convite.
 */
export async function temPapel(service: Cliente, userId: string): Promise<boolean> {
  const { data, error } = await service.from('user_roles').select('role').eq('user_id', userId).limit(1);
  if (error) throw new Error('Não deu para conferir o seu acesso agora. Tente de novo em instantes.');
  return Array.isArray(data) && data.length > 0;
}

/**
 * Peça aprovada ou publicada: devolve a mensagem de recusa quando quem pede não
 * é admin; null quando pode seguir.
 */
export async function recusaPecaAprovada(
  service: Cliente,
  userId: string,
  status: string | null | undefined,
): Promise<string | null> {
  if (!pecaSoAdmin(status)) return null;
  return (await ehAdmin(service, userId)) ? null : MSG_PECA_SO_ADMIN;
}
