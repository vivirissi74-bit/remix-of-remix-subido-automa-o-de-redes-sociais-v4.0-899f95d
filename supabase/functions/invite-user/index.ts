// invite-user — convite de usuário via auth admin API. ADMIN ONLY.
// Contrato: docs/07-contratos-backend.md §3.7; trigger handle_new_user em
// docs/04-modelo-de-dados.md §5.
//
// Deploy config: verify_jwt = true
//   (supabase/config.toml → [functions.invite-user] verify_jwt = true;
//    deploy via Lovable MCP — 07-contratos-backend.md §9)
//
// POST { email, role: 'admin' | 'user' } → 200 { invited: true, email, reativado?, reenviado?, sem_senha? }
//   sem_senha: a conta existe, mas o e-mail com o link não saiu (convidar de novo reenvia)
//
// Signup aberto existe apenas até o primeiro usuário (que vira admin pelo
// trigger). Depois, entrada SÓ por convite: o papel pretendido viaja no
// pending_invites (só o service_role alcança) e o trigger handle_new_user lê
// dali para popular user_roles. Esta função só escreve em user_roles para
// remover o acesso e para devolvê-lo a quem foi removido.
//
// Desde 30/11/2026 o convite cria a conta JÁ ATIVA (e-mail confirmado, sem
// senha) e manda o link de criar a senha pelo e-mail de recuperação do Auth.
// A conta que nascia esperando o aceite (inviteUserByEmail) podia ser tomada:
// com a confirmação de e-mail desligada, o signup com o e-mail do convidado a
// ativava e devolvia a sessão dela a quem pediu (regras em conta.ts).
// O link abre <app>/nova-senha, que mostra "Crie sua senha" pela marca
// `convite` no user_metadata: o endereço precisa estar nas URLs de retorno
// permitidas do Auth da instância, como o da recuperação de senha já está.
//
// Promover/rebaixar usuário existente é update em user_roles pela tela
// /config/usuarios (RLS de admin) — não passa por aqui.
//
// POST { action: 'remove', user_id } → 200 { removed: true }
//   "Remover acesso" (Ajustes › Usuários): apaga os papéis e bane a conta no Auth
//   (regras em acesso.ts). Nunca a si mesmo nem o último admin.
// Convidar um e-mail cuja conta foi removida devolve o acesso (tira o ban e grava
// o papel), em vez de recusar com "já existe".

import { handlePreflight, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { createServiceClient, getUser } from '../_shared/supabase.ts';
import { destinoDoConvite } from './destino.ts';
import { BAN_SEM_PRAZO, estaBanida, MENSAGEM_RECUSA, recusaRemover } from './acesso.ts';
import { type ContaDoAuth, destinoDaConta, precisaAtivar, senhaAleatoria } from './conta.ts';

const ROLES = ['admin', 'user'] as const;
type AppRole = (typeof ROLES)[number];

/** Validação pragmática de e-mail (o GoTrue revalida do lado dele). */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface InviteUserRequest {
  action?: unknown;
  user_id?: unknown;
  email?: unknown;
  role?: unknown;
}

type Service = ReturnType<typeof createServiceClient>;

async function removerAcesso(service: Service, quemPede: string, alvo: unknown): Promise<Response> {
  const id = typeof alvo === 'string' ? alvo : '';
  const [{ data: papeis, error: e1 }, { count: admins, error: e2 }] = await Promise.all([
    service.from('user_roles').select('role').eq('user_id', id),
    service.from('user_roles').select('user_id', { count: 'exact', head: true }).eq('role', 'admin'),
  ]);
  if (e1 || e2) {
    console.error(`[invite-user] remover: leitura de papéis falhou (por ${quemPede})`);
    return errorResponse(500, 'internal_error', 'Não foi possível conferir o papel da pessoa. Tente de novo.');
  }
  let existe = false;
  let jaBanida = false;
  if (/^[0-9a-f-]{36}$/i.test(id)) {
    const { data: conta } = await service.auth.admin.getUserById(id);
    existe = Boolean(conta?.user);
    jaBanida = estaBanida((conta?.user as { banned_until?: string | null } | undefined)?.banned_until);
  }
  const recusa = recusaRemover(quemPede, alvo, (papeis ?? []).map((r) => String(r.role)), admins ?? 0, existe);
  if (recusa) {
    const status = recusa === 'nao_encontrado' ? 404 : recusa === 'id_invalido' ? 400 : 409;
    return errorResponse(status, recusa === 'id_invalido' ? 'invalid_input' : 'invalid_state', MENSAGEM_RECUSA[recusa]);
  }

  // ban primeiro: se ele falhar, nada mudou e a pessoa segue na lista com o botão
  // (papel sem ban deixaria uma conta "Sem acesso" que ainda entra e lê tudo)
  const { error: banErr } = await service.auth.admin.updateUserById(id, { ban_duration: BAN_SEM_PRAZO });
  if (banErr) {
    console.error(`[invite-user] remover: ban falhou (por ${quemPede}): ${banErr.message}`);
    return errorResponse(502, 'provider_error', 'Não foi possível remover o acesso agora. Tente de novo em instantes.');
  }
  // depois o papel; o gatilho user_roles_keep_one_admin ainda barra o último admin
  const { error: semPapel } = await service.from('user_roles').delete().eq('user_id', id);
  if (semPapel) {
    console.error(`[invite-user] remover: papel não saiu (por ${quemPede}): ${semPapel.message}`);
    // desfaz o ban: a pessoa continua como estava
    if (!jaBanida) await service.auth.admin.updateUserById(id, { ban_duration: 'none' });
    const ultimo = /ao menos um administrador/i.test(semPapel.message);
    return errorResponse(409, 'invalid_state', ultimo ? MENSAGEM_RECUSA.ultimo_admin : 'Não foi possível remover o acesso. Tente de novo.');
  }
  // convite pendente com o e-mail dela não devolve o papel pelo ensure_profile
  const { data: removida } = await service.auth.admin.getUserById(id);
  const emailRemovido = removida?.user?.email?.toLowerCase();
  if (emailRemovido) await service.from('pending_invites').delete().eq('email', emailRemovido);
  console.info(`[invite-user] acesso removido de ${id} por ${quemPede}`);
  return jsonResponse({ removed: true });
}

/** Conta do Auth com este e-mail, null se não há, 'erro' se a leitura falhou. */
async function contaPorEmail(service: Service, email: string): Promise<ContaDoAuth | null | 'erro'> {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return 'erro';
    const conta = data.users.find((u) => (u.email ?? '').toLowerCase() === email);
    if (conta) return conta as ContaDoAuth;
    if (data.users.length < 1000) break;
  }
  return null;
}

/** Conta removida antes (ban): tira o ban e grava o papel. */
async function devolverAcesso(
  service: Service,
  conta: ContaDoAuth,
  email: string,
  role: string,
  quemPede: string,
): Promise<boolean> {
  const { error: papelErr } = await service.from('user_roles')
    .upsert({ user_id: conta.id, role }, { onConflict: 'user_id,role' });
  if (papelErr) return false;
  const { error: banErr } = await service.auth.admin.updateUserById(conta.id, { ban_duration: 'none' });
  if (banErr) return false;
  // o papel já foi gravado aqui: convite pendente antigo não fica de reserva
  await service.from('pending_invites').delete().eq('email', email);
  console.info(`[invite-user] acesso devolvido a ${conta.id} (role ${role}) por ${quemPede}`);
  return true;
}

/** Endereço da tela "Crie sua senha" do app (ou null quando não dá para saber). */
async function destinoDoLink(service: Service, req: Request): Promise<string | null> {
  const { data: app } = await service.from('app_settings').select('value').eq('key', 'public_app').maybeSingle();
  const url = (app?.value as { url?: unknown } | null)?.url;
  return destinoDoConvite(req.headers.get('origin'), typeof url === 'string' ? url : null);
}

/**
 * Conta de convite antigo, ainda sem confirmar: fica ativa, com uma senha que
 * ninguém conhece, ANTES de qualquer outra mudança. Sem confirmar, com a
 * confirmação de e-mail desligada, um cadastro com o e-mail dela a tomaria.
 */
async function ativarConta(service: Service, conta: ContaDoAuth, quemPede: string): Promise<boolean> {
  const { error } = await service.auth.admin.updateUserById(conta.id, {
    email_confirm: true,
    password: senhaAleatoria(),
    user_metadata: { convite: true },
  });
  if (error) {
    console.error(`[invite-user] conta do convite não ficou ativa (por ${quemPede}): ${error.message}`);
    return false;
  }
  return true;
}

/**
 * Manda o link de criar a senha: o e-mail de recuperação do Auth, que abre
 * /nova-senha com a sessão da pessoa. Devolve se o e-mail saiu.
 */
async function mandarLink(service: Service, email: string, redirectTo: string | null, quemPede: string): Promise<boolean> {
  const { error } = await service.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : {});
  if (error) {
    // o e-mail do convidado não vai para o log (scan de segurança, 21/11/2026)
    console.error(`[invite-user] link de senha não saiu (por ${quemPede}): ${error.message}`);
    return false;
  }
  return true;
}

/**
 * "E-mail já cadastrado" no GoTrue não tem uma mensagem única entre versões:
 * checa status 422 e os códigos/mensagens conhecidos. Qualquer outro erro da
 * admin API vira 502 provider_error (07 §3.7).
 */
function isAlreadyRegistered(error: { status?: number; code?: string; message?: string }): boolean {
  if (error.status === 422) return true;
  const haystack = `${error.code ?? ''} ${error.message ?? ''}`.toLowerCase();
  return (
    haystack.includes('email_exists') ||
    haystack.includes('user_already_exists') ||
    haystack.includes('already been registered') ||
    haystack.includes('already registered') ||
    haystack.includes('already exists')
  );
}

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return errorResponse(405, 'invalid_input', 'Use POST.');
  }

  try {
    const user = await getUser(req);
    if (!user) {
      return errorResponse(401, 'unauthorized', 'Sessão inválida ou ausente.');
    }

    // Checagem de admin dentro da função (verify_jwt só garante "autenticado").
    const service = createServiceClient();
    const { data: isAdmin, error: roleError } = await service.rpc('has_role', {
      _user_id: user.id,
      _role: 'admin',
    });
    if (roleError) {
      return errorResponse(500, 'internal_error', `Falha ao verificar papel: ${roleError.message}`);
    }
    if (isAdmin !== true) {
      return errorResponse(403, 'forbidden', 'Apenas administradores podem convidar usuários.');
    }

    let body: InviteUserRequest;
    try {
      body = (await req.json()) as InviteUserRequest;
    } catch (_err) {
      return errorResponse(400, 'invalid_input', 'Body JSON inválido.');
    }

    if (body.action === 'remove') {
      return await removerAcesso(service, user.id, body.user_id);
    }
    if (body.action !== undefined && body.action !== 'invite') {
      return errorResponse(400, 'invalid_input', 'Ação desconhecida.');
    }

    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!email) {
      return errorResponse(400, 'invalid_input', 'Campo email é obrigatório.');
    }
    if (!EMAIL_RE.test(email)) {
      return errorResponse(400, 'invalid_input', `E-mail inválido: "${email}".`);
    }

    const role = body.role;
    if (typeof role !== 'string' || !(ROLES as readonly string[]).includes(role)) {
      return errorResponse(
        400,
        'invalid_input',
        `Papel inválido. Valores aceitos: ${ROLES.join(', ')}.`,
      );
    }

    const jaExiste = `Já existe um usuário com o e-mail ${email}. Para mudar o papel dele, abra Ajustes › Usuários.`;
    const conta = await contaPorEmail(service, email);
    if (conta === 'erro') {
      return errorResponse(502, 'provider_error', 'Não foi possível conferir se esta pessoa já tem conta. Tente de novo.');
    }
    const destino = destinoDaConta(conta);
    if (destino.acao === 'ja_existe') {
      return errorResponse(409, 'invalid_state', jaExiste);
    }
    const redirectTo = await destinoDoLink(service, req);

    // Conta removida antes (ban): convidar de novo devolve o acesso. Quem ainda
    // não criou a senha recebe o link de novo. A conta fica ativa ANTES de o ban
    // sair: desbanida e sem confirmar, ela poderia ser tomada pelo cadastro.
    if (destino.acao === 'devolver' && conta) {
      const ativa = !precisaAtivar(conta) || (await ativarConta(service, conta, user.id));
      if (!ativa || !(await devolverAcesso(service, conta, email, role, user.id))) {
        return errorResponse(502, 'provider_error', 'Não foi possível devolver o acesso desta pessoa. Tente de novo.');
      }
      if (!destino.link) return jsonResponse({ invited: true, email, reativado: true });
      const saiu = await mandarLink(service, email, redirectTo, user.id);
      return jsonResponse({ invited: true, email, reativado: true, reenviado: saiu, sem_senha: !saiu });
    }

    // Convidada que ainda não criou a senha: o link vai de novo. O papel é o do
    // primeiro convite (trocar é na lista de usuários), salvo se a conta ainda não
    // tem papel: instância sem o gatilho de cadastro, em que o ensure_profile lê
    // pending_invites no primeiro acesso.
    if (destino.acao === 'reenviar' && conta) {
      if (precisaAtivar(conta) && !(await ativarConta(service, conta, user.id))) {
        return jsonResponse({ invited: true, email, sem_senha: true });
      }
      const { count: papeis } = await service
        .from('user_roles').select('user_id', { count: 'exact', head: true }).eq('user_id', conta.id);
      if (!papeis) {
        await service.from('pending_invites')
          .upsert({ email, role: role as AppRole, invited_by: user.id }, { onConflict: 'email' });
      }
      const saiu = await mandarLink(service, email, redirectTo, user.id);
      return jsonResponse({ invited: true, email, reenviado: saiu, sem_senha: !saiu });
    }

    // O papel do convidado é gravado ANTES da conta, em pending_invites — tabela
    // que só o service_role alcança (RLS sem política). O trigger handle_new_user lê
    // dali, NUNCA do metadata do signup: metadata é controlado pelo cliente e permitia
    // escalonamento para admin (ver migration 202607300012).
    const { error: inviteRowError } = await service
      .from('pending_invites')
      .upsert(
        { email, role: role as AppRole, invited_by: user.id },
        { onConflict: 'email' },
      );
    if (inviteRowError) {
      console.error(`[invite-user] falha ao registrar convite (por ${user.id}): ${inviteRowError.message}`);
      return errorResponse(500, 'internal_error', 'Falha ao registrar o convite.');
    }

    // A conta nasce ativa e sem senha: o cadastro com este e-mail passa a ser
    // recusado, e quem entra é quem abre o link na caixa de entrada. A marca
    // `convite` faz /nova-senha mostrar "Crie sua senha" (não dá acesso a nada).
    const { data: criada, error: criarErr } = await service.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { convite: true },
    });

    if (criarErr || !criada?.user) {
      // Conta não nasceu: não deixa a linha órfã autorizando um signup futuro.
      await service.from('pending_invites').delete().eq('email', email);
      if (criarErr && isAlreadyRegistered(criarErr)) {
        return errorResponse(409, 'invalid_state', jaExiste);
      }
      console.error(`[invite-user] falha da auth admin API (convite de ${user.id}): ${criarErr?.message ?? 'sem conta'}`);
      // o texto do provedor fica no log; a tela recebe o que fazer
      const limite = criarErr?.status === 429 || /rate limit|too many/i.test(criarErr?.message ?? '');
      return errorResponse(
        limite ? 429 : 502,
        'provider_error',
        limite
          ? 'Muitos convites em pouco tempo. Espere alguns minutos e envie de novo.'
          : 'O convite não foi enviado. Confira o e-mail e tente de novo em instantes.',
      );
    }

    const saiu = await mandarLink(service, email, redirectTo, user.id);
    // o e-mail do convidado não vai para o log (scan de segurança, 21/11/2026)
    console.info(`[invite-user] conta criada (role ${role}) por ${user.id}; link ${saiu ? 'enviado' : 'não saiu'}`);
    return jsonResponse({ invited: true, email, ...(saiu ? {} : { sem_senha: true }) });
  } catch (err) {
    console.error('[invite-user] erro inesperado:', err);
    return errorResponse(500, 'internal_error', 'Falha inesperada ao convidar o usuário.');
  }
});
