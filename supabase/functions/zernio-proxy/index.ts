// zernio-proxy — única função que fala com a API Zernio (publicação real, Eixo 1
// de docs/10-plano-integracoes.md). A key sai do Vault (ZERNIO_API_KEY) e JAMAIS
// chega ao browser; o frontend só conversa com esta função.
//
// POST { action, ... } — actions:
//   connect-url     {platform, redirect_url?}          [admin] → { url }
//   list-accounts   {}                                          → { accounts: [...] } (status ok|reconnect|over_limit;
//                    perfil: o /in/<nome> da conta do LinkedIn, quando o Zernio diz)
//   disconnect-account {account_id}                      [admin] → { ok, canceled }
//   setup-webhook   {}                                  [admin] → { ok, webhook_id }
//   publish         {piece_id, mode:'now'|'schedule', account_id?, platform?, documento_path?,
//                    instagram_destino?}                        → { published_post: {...} }
//                    instagram_destino: 'principal' (Feed, padrão) | 'story' | 'ambos' — só
//                    no Instagram; no Story cada slide vira um story (_shared/instagram-destinos.ts).
//                    O formato Stories sai sempre como stories, uma tela por story.
//                    platform: a rede da conta (o carrossel sai no Instagram e, como
//                    documento PDF, no LinkedIn); documento_path: o PDF que o navegador
//                    guardou em renders/<peça>/linkedin-documento-<ms>.pdf
//   get-status      {piece_id}                                  → { published_post: {...} | null }
//   retry           {published_post_id}                         → { published_post: {...} }
//   update-schedule {published_post_id, scheduled_for}          → { published_post: {...} }
//   cancel          {published_post_id}                         → { published_post: {...} }
//   analytics       {report, params?}                           → passthrough (allowlist); cota própria
//                    'zernio-analytics' (600 por hora, padrão gravado pelo código)
//                    report 'linkedin-aggregate' {accountId, aggregation?, fromDate?, toDate?}
//                    → perfil pessoal do LinkedIn inteiro; recusa vira { blocked: reconnect|plan|unsupported, motivo }
//   publish-director {job_id, caption?, platform?, version?, account_id?, scheduled_for?,
//                    instagram_destino?} [admin]                 (destino: 'principal' = Reel | 'story' | 'ambos')
//                                                               → { instagram|tiktok|linkedin: {...} }
//                    platform 'instagram' (padrão) | 'tiktok' (D8) | 'linkedin';
//                    version 'edited' | 'original' = a da tela (D7);
//                    scheduled_for (ISO) agenda no Zernio em vez de publicar agora
//   director-status  {job_id, platform?}                        → { instagram|tiktok|linkedin: {...} | null }
//   director-retry   {job_id}                           [admin] → { instagram: {...} }
//                    Reel e Story com um destino recusado: o Zernio manda de novo só o que falhou
//
// Decisões (docs/10 Eixo 1):
// - Agendamento delegado ao Zernio (scheduledFor); sem pg_cron publisher.
// - Mídia sempre via /v1/media/presign (bucket renders é privado).
// - Idempotência: x-request-id = published_posts.request_id (estável por linha);
//   409 duplicate_content adota details.existingPostId quando é da MESMA peça.
// - Status assíncrono chega pelo zernio-webhook + Realtime; get-status é só
//   reconciliação on-demand (1 chamada ao abrir a peça, nunca polling).

import { slidesComMovimento } from '../_shared/versoes-da-peca.ts';
import {
  destinoDoEnvio,
  lerDestinoInstagram,
  type DestinoInstagram,
} from '../_shared/instagram-destinos.ts';
import { buildPostBody, corpoDoVideo } from './corpo-do-post.ts';
import { REDES_ATIVAS } from '../_shared/canais.ts';
import { handlePreflight, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { restringirOrigem } from '../_shared/cors-restrito.ts';
import { createServiceClient, createUserClient, getUser } from '../_shared/supabase.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { garantirTetoPadrao } from '../_shared/teto-padrao.ts';
import { perfilDoLinkedinDaConta } from '../_shared/linkedin-perfil.ts';
import { BlockedUrlError, safeFetch } from '../_shared/link-reader.ts';
import { FotoGrandeError, LOGO_MAX_BYTES, lerAteOTeto, tipoPelosBytes } from '../_shared/logo-do-perfil.ts';
import { publishableVideo } from '../_shared/publishable-video.ts';
import { mensagemVerificarPendente, ondeTemVerificar } from '../_shared/verificar-no-ar.ts';
import { conferirConta } from '../_shared/conta-pedida.ts';
import { accountIdOf, accountRows, mergeAccounts, reconnectMap, statusOf } from '../_shared/zernio-accounts.ts';
import {
  configSemContaAntiga,
  contasVisiveisEstrito,
  formatosSemContaAntiga,
  guardadoFoiRecusado,
  registrarWebhook,
} from '../_shared/zernio-webhook-registro.ts';
import {
  ZernioError,
  zernioFetch,
  uploadMedia,
  CHANNEL_TO_PLATFORM,
  LINKEDIN_DOCUMENTO_MAX_BYTES,
  caminhoDoDocumento,
  pareceUmPdf,
  redeDoEnvio,
  saiComoDocumento,
  toPublishStatus,
  extractPlatformResult,
  DIRECTOR_PLATFORMS,
  directorScheduleFrom,
  directorStatusFromPost,
  mergeDirectorPublish,
  pieceAttemptReusable,
  pieceCancelBlocked,
  publishInFlight,
  reuseRequestId,
  envioReaproveitado,
  syncMayOverwrite,
  tiktokCannotPost,
  tiktokSettingsFrom,
  type DirectorPlatform,
  type DirectorPublishState,
} from '../_shared/zernio.ts';

type Json = Record<string, unknown>;
type ServiceClient = ReturnType<typeof createServiceClient>;

// TikTok conecta e publica pelo Zernio como o Instagram (D8, 07/11/2026). Só as redes do
// app (23/11/2026): X, Threads e Facebook não conectam mais (a peça antiga ainda publica).
const CONNECT_PLATFORMS = REDES_ATIVAS;

/** Eventos post.* que o setup-webhook assina (post.recycled fora — não usamos). */
const WEBHOOK_EVENTS = [
  'post.scheduled',
  'post.published',
  'post.failed',
  'post.partial',
  'post.cancelled',
  'post.platform.published',
  'post.platform.failed',
];

/** Allowlist de relatórios de analytics → rota GET da API (docs/10 Eixo 1 bônus). */
const ANALYTICS_ROUTES: Record<string, string> = {
  overview: '/v1/analytics',
  'daily-metrics': '/v1/analytics/daily-metrics',
  'follower-stats': '/v1/accounts/follower-stats',
  'best-time': '/v1/analytics/best-time',
  'post-timeline': '/v1/analytics/post-timeline',
  'posting-frequency': '/v1/analytics/posting-frequency',
  'content-decay': '/v1/analytics/content-decay',
  'ig-insights': '/v1/analytics/instagram/account-insights',
  'ig-follower-history': '/v1/analytics/instagram/follower-history',
  demographics: '/v1/analytics/instagram/demographics',
  'tiktok-insights': '/v1/analytics/tiktok/account-insights',
  'youtube-insights': '/v1/analytics/youtube/account-insights',
};

import { baixarArquivo } from '../_shared/arquivos.ts';
import { LINKEDIN_AGGREGATE_REPORT, atenderPerfilDoLinkedin } from './linkedin-aggregate.ts';
import { queryDosParametros } from './parametros.ts';
import { COTA_DO_DESEMPENHO, TETO_DO_DESEMPENHO, cotaDaLeitura } from './cotas.ts';

// O site publicado (app_settings.public_app) também lê a resposta; lido uma vez
// por instância da função, porque muda raramente.
let sitePublicado: Promise<string | null> | null = null;
function lerSitePublicado(): Promise<string | null> {
  sitePublicado ??= (async () => {
    try {
      const { data } = await createServiceClient()
        .from('app_settings').select('value').eq('key', 'public_app').maybeSingle();
      const url = (data?.value as { url?: unknown } | null)?.url;
      return typeof url === 'string' ? url : null;
    } catch {
      return null;
    }
  })();
  return sitePublicado;
}

// Só o app lê as respostas desta função (CORS restrito, pendência da auditoria).
Deno.serve(async (req: Request) => restringirOrigem(req, await atender(req), await lerSitePublicado()));

async function atender(req: Request): Promise<Response> {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  try {
    const user = await getUser(req);
    if (!user) return errorResponse(401, 'unauthorized', 'Sessão inválida ou ausente.');

    if (req.method !== 'POST') {
      return errorResponse(405, 'invalid_input', 'Use POST { action, ... }.');
    }

    let body: Json;
    try {
      body = (await req.json()) as Json;
    } catch (_err) {
      return errorResponse(400, 'invalid_input', 'Body JSON inválido.');
    }
    const action = body.action;

    const service = createServiceClient();
    const apiKey = await getZernioKey(service);
    if (!apiKey) {
      return errorResponse(
        400,
        'zernio_not_configured',
        'ZERNIO_API_KEY não configurada. Grave a key em Config → Integrações.',
      );
    }

    // Cota: 'publish' tem teto próprio (caro/irreversível); as demais chamadas
    // que batem na API Zernio contam numa cota de leitura — sem isso qualquer
    // usuário autenticado queimaria a cota da key da instância em loop.
    const cota = cotaDaLeitura(action);
    if (cota) {
      if (cota === COTA_DO_DESEMPENHO) await garantirTetoDoDesempenho(service);
      const readLimited = await enforceRateLimit(user.id, cota);
      if (readLimited) return readLimited;
    }

    switch (action) {
      case 'connect-url':
        return await requireAdmin(service, user.id) ?? await handleConnectUrl(service, apiKey, body);
      case 'list-accounts':
        return await handleListAccounts(service, apiKey);
      // mexe no Brand kit (identidade da marca): só admin, como o envio de logo
      case 'avatar-para-logo':
        return await requireAdmin(service, user.id) ?? await handleAvatarParaLogo(service, apiKey, body);
      case 'disconnect-account':
        return await requireAdmin(service, user.id) ?? await handleDisconnectAccount(service, apiKey, body);
      case 'setup-webhook':
        return await requireAdmin(service, user.id) ?? await handleSetupWebhook(service, apiKey, req);
      // Publicar, repetir, reagendar e cancelar são do admin: aprovar e publicar
      // ficam com quem administra a instância; o usuário comum cria e revisa.
      case 'publish': {
        const forbidden = await requireAdmin(service, user.id);
        if (forbidden) return forbidden;
        const limited = await enforceRateLimit(user.id, 'zernio-publish');
        if (limited) return limited;
        return await handlePublish(service, apiKey, body, user.id);
      }
      case 'get-status':
        return await handleGetStatus(service, apiKey, body);
      case 'retry':
        return await requireAdmin(service, user.id) ?? await handleRetry(service, apiKey, body);
      case 'update-schedule':
        return await requireAdmin(service, user.id) ?? await handleUpdateSchedule(service, apiKey, body);
      case 'cancel':
        return await requireAdmin(service, user.id) ?? await handleCancel(service, apiKey, body);
      case 'analytics':
        return await handleAnalytics(apiKey, body);
      case 'publish-director': {
        const forbidden = await requireAdmin(service, user.id);
        if (forbidden) return forbidden;
        const limited = await enforceRateLimit(user.id, 'zernio-publish');
        if (limited) return limited;
        return await handlePublishDirector(service, apiKey, body);
      }
      case 'director-status':
        return await handleDirectorStatus(service, apiKey, body);
      case 'director-retry':
        return await requireAdmin(service, user.id) ?? await handleDirectorRetry(service, apiKey, body);
      default:
        return errorResponse(400, 'invalid_input', `Action desconhecida: ${String(action)}.`);
    }
  } catch (err) {
    if (err instanceof ZernioError) {
      // Erro da API Zernio não tratado pela action — repassa sem vazar headers.
      return errorResponse(err.status >= 500 ? 502 : err.status, `zernio_${err.code}`, err.message);
    }
    console.error('[zernio-proxy] erro inesperado:', err instanceof Error ? err.message : err);
    return errorResponse(500, 'internal_error', 'Falha inesperada.');
  }
}

// ── Cotas de leitura ─────────────────────────────────────────────────────────

/** O teto padrão da cota do Desempenho gravado em app_settings.rate_limits (cotas.ts). */
function garantirTetoDoDesempenho(service: ServiceClient): Promise<void> {
  return garantirTetoPadrao(
    {
      ler: async () => {
        const { data, error } = await service
          .from('app_settings').select('value').eq('key', 'rate_limits').maybeSingle();
        if (error) throw new Error(error.message);
        return data?.value ?? null;
      },
      gravar: async (valor) => {
        const { error } = await service
          .from('app_settings').upsert({ key: 'rate_limits', value: valor }, { onConflict: 'key' });
        if (error) throw new Error(error.message);
      },
    },
    COTA_DO_DESEMPENHO,
    TETO_DO_DESEMPENHO,
  );
}

// ── Helpers de auth/config ───────────────────────────────────────────────────

/** Retorna a resposta 403 quando o usuário NÃO é admin; null quando é. */
async function requireAdmin(service: ServiceClient, userId: string): Promise<Response | null> {
  const { data: isAdmin, error } = await service.rpc('has_role', {
    _user_id: userId,
    _role: 'admin',
  });
  if (error) {
    return errorResponse(500, 'internal_error', `Falha ao verificar papel: ${error.message}`);
  }
  return isAdmin === true
    ? null
    : errorResponse(403, 'forbidden', 'Apenas administradores podem executar esta ação.');
}

async function getZernioKey(service: ServiceClient): Promise<string | null> {
  const { data, error } = await service.rpc('get_vault_secret', { _name: 'ZERNIO_API_KEY' });
  if (error) return null;
  const value = data as string | null;
  return value && value.length > 0 ? value : null;
}

/** Lê app_settings.zernio ({profile_id, webhook_id, timezone}). */
async function getZernioSettings(service: ServiceClient): Promise<Json> {
  const { data } = await service
    .from('app_settings')
    .select('value')
    .eq('key', 'zernio')
    .maybeSingle();
  return ((data?.value ?? {}) as Json);
}

async function patchZernioSettings(service: ServiceClient, patch: Json): Promise<void> {
  const current = await getZernioSettings(service);
  const { error } = await service
    .from('app_settings')
    .upsert({ key: 'zernio', value: { ...current, ...patch } }, { onConflict: 'key' });
  if (error) throw new Error(`Falha ao gravar app_settings.zernio: ${error.message}`);
}

/** Nome do perfil e do webhook que a pessoa vê no painel do Zernio. */
const NOME_NO_ZERNIO = 'Automação de Redes Sociais';
/** Instâncias antigas criaram o perfil como "Content Engine": ainda é adotado. */
const NOMES_DO_PERFIL = [NOME_NO_ZERNIO, 'Content Engine'];

/**
 * Garante o profile Zernio da instância (single-tenant = 1 profile).
 * `fresh`: o profile guardado não vale mais (chave trocada ou profile apagado no
 * Zernio) — adota o único profile da chave.
 * Sem profile guardado (ou `fresh`): adota o perfil com o nome do app, o atual
 * antes do antigo ("Content Engine"), ou cria um. Assim a conta que já tem o
 * perfil antigo não ganha um segundo perfil com o nome novo.
 * 409 profile_name_conflict → adota details.existingProfileId (spec /v1/profiles).
 */
async function ensureProfile(service: ServiceClient, apiKey: string, fresh = false): Promise<string> {
  const settings = await getZernioSettings(service);
  if (!fresh && typeof settings.profile_id === 'string' && settings.profile_id) {
    return settings.profile_id;
  }

  let profileId: string | null = null;
  const listed = await zernioFetch(apiKey, '/v1/profiles').catch(() => ({}) as Json);
  const profiles = (Array.isArray(listed.profiles) ? listed.profiles : Array.isArray(listed) ? listed : []) as Json[];
  const pick = fresh && profiles.length === 1
    ? profiles[0]
    : NOMES_DO_PERFIL.map((nome) => profiles.find((p) => p.name === nome)).find(Boolean);
  profileId = pick ? ((pick._id ?? pick.id) as string | null) ?? null : null;
  if (profileId) {
    await patchZernioSettings(service, { profile_id: profileId });
    return profileId;
  }
  try {
    const created = await zernioFetch(apiKey, '/v1/profiles', {
      method: 'POST',
      body: { name: NOME_NO_ZERNIO },
    });
    const profile = (created.profile ?? created) as Json;
    profileId = (profile._id ?? profile.id) as string | null;
  } catch (err) {
    if (err instanceof ZernioError && err.status === 409) {
      const details = (err.details ?? {}) as Json;
      profileId = (details.existingProfileId as string | undefined) ?? null;
    }
    if (!profileId) throw err;
  }

  if (!profileId) {
    throw new ZernioError(502, 'profile_create_failed', 'Zernio não devolveu o id do profile.');
  }
  await patchZernioSettings(service, { profile_id: profileId });
  return profileId;
}

// ── Actions: contas e webhook ────────────────────────────────────────────────

async function handleConnectUrl(
  service: ServiceClient,
  apiKey: string,
  body: Json,
): Promise<Response> {
  const platform = body.platform;
  if (typeof platform !== 'string' || !(CONNECT_PLATFORMS as readonly string[]).includes(platform)) {
    return errorResponse(
      400,
      'invalid_input',
      `Plataforma inválida. Aceitas: ${CONNECT_PLATFORMS.join(', ')}.`,
    );
  }

  const connect = async (profileId: string) => {
    const query: Record<string, string> = { profileId };
    if (typeof body.redirect_url === 'string' && body.redirect_url) {
      query.redirect_url = body.redirect_url;
    }
    return await zernioFetch(apiKey, `/v1/connect/${platform}`, { query });
  };
  let result: Json;
  try {
    result = await connect(await ensureProfile(service, apiKey));
  } catch (err) {
    // profile guardado sumiu do Zernio (404 "Profile not found or access denied"):
    // sem isto, conectar rede ficava quebrado para sempre depois de trocar a chave
    if (!(err instanceof ZernioError && err.status === 404 && /profile/i.test(`${err.code} ${err.message}`))) throw err;
    result = await connect(await ensureProfile(service, apiKey, true));
  }
  const url = (result.authUrl ?? result.url) as string | undefined;
  if (!url) {
    return errorResponse(502, 'zernio_invalid_response', 'Zernio não devolveu a URL de conexão.');
  }
  return jsonResponse({ url });
}

interface ContaZernio {
  accountId: string;
  platform: string;
  name: string;
  username: string | null;
  avatar: string | null;
  status: string;
  /** perfil pessoal do LinkedIn ("maria-s"); null em outra rede ou quando o Zernio não diz */
  perfil: string | null;
}

async function handleListAccounts(service: ServiceClient, apiKey: string): Promise<Response> {
  return jsonResponse({ accounts: await listarContas(service, apiKey) });
}

async function listarContas(service: ServiceClient, apiKey: string): Promise<ContaZernio[]> {
  // dentro do plano (padrão do Zernio) e todas (includeOverLimit): a diferença
  // é a conta acima do limite, que antes sumia da tela sem aviso
  const settings = await getZernioSettings(service);
  const profileId = typeof settings.profile_id === 'string' && settings.profile_id ? settings.profile_id : null;
  const list = (query: Record<string, string>) =>
    zernioFetch(apiKey, '/v1/accounts', { query }).then(accountRows).catch(() => [] as Json[]);
  // a lista sem filtro precisa responder: é ela que mostra o erro de chave
  const within = accountRows(await zernioFetch(apiKey, '/v1/accounts'));
  // o Zernio lista por profile: as redes conectadas pelo "Conectar" ficam no
  // profile da instância e podem não vir na lista sem filtro
  const [withinProfile, all, allProfile, health] = await Promise.all([
    profileId ? list({ profileId }) : Promise.resolve([] as Json[]),
    list({ includeOverLimit: 'true' }),
    profileId ? list({ profileId, includeOverLimit: 'true' }) : Promise.resolve([] as Json[]),
    // saúde é melhor esforço: sem ela, ninguém aparece como "Reconectar"
    zernioFetch(apiKey, '/v1/accounts/health').then(reconnectMap).catch(() => new Map<string, boolean>()),
  ]);

  const accounts = mergeAccounts([...within, ...withinProfile], [...all, ...allProfile])
    .map(({ row: a, overLimit }) => {
      const accountId = accountIdOf(a);
      return {
        accountId,
        platform: String(a.platform ?? ''),
        name: String(a.name ?? a.username ?? a.displayName ?? ''),
        username: typeof a.username === 'string' ? a.username : null,
        avatar: typeof a.avatar === 'string' ? a.avatar : (typeof a.profilePicture === 'string' ? a.profilePicture : null),
        status: statusOf(overLimit, health.get(accountId)),
        // "Ler meus posts" no Desempenho lê este perfil sem perguntar o endereço
        perfil: String(a.platform ?? '').toLowerCase() === 'linkedin' ? perfilDoLinkedinDaConta(a) : null,
      };
    })
    .filter((a) => a.accountId && a.platform);

  return accounts as ContaZernio[];
}

async function handleAvatarParaLogo(service: ServiceClient, apiKey: string, body: Json): Promise<Response> {
  const accountId = typeof body.account_id === 'string' ? body.account_id.trim() : '';
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(accountId)) {
    return errorResponse(400, 'invalid_input', 'Conta inválida.');
  }
  const conta = (await listarContas(service, apiKey)).find((a) => a.accountId === accountId);
  if (!conta) return errorResponse(404, 'not_found', 'Essa conta não está mais conectada. Confira em Contas.');
  // só o Instagram conectado e em dia, como a tela oferece
  if (conta.platform !== 'instagram' || conta.status !== 'ok') {
    return errorResponse(409, 'conta_indisponivel', 'Use um Instagram conectado e em dia (confira em Contas).');
  }
  if (!conta.avatar) {
    return errorResponse(404, 'sem_foto', 'Essa conta não tem foto de perfil para usar como logo.');
  }
  const indisponivel = () =>
    errorResponse(502, 'foto_indisponivel', 'Não deu para baixar a foto do perfil agora. Tente de novo.');
  let bytes: Uint8Array;
  try {
    // safeFetch: só https e só endereço público, conferido em cada redirecionamento
    const { response } = await safeFetch(conta.avatar, { httpsOnly: true, maxRedirects: 3, timeoutMs: 10_000 });
    if (!response.ok) {
      await response.body?.cancel();
      return indisponivel();
    }
    bytes = await lerAteOTeto(response, LOGO_MAX_BYTES);
  } catch (err) {
    if (err instanceof FotoGrandeError) return errorResponse(413, 'foto_grande', err.message);
    if (!(err instanceof BlockedUrlError)) console.warn('[zernio-proxy] foto do perfil não baixada:', err);
    return indisponivel();
  }
  // o tipo vem dos bytes, não do cabeçalho do servidor
  const imagem = tipoPelosBytes(bytes);
  if (!imagem) return indisponivel();
  const { tipo, extensao } = imagem;
  // o id da conta no nome: a tela sabe que o logo atual já é esta foto
  const path = `logo/instagram-${accountId}-${Date.now()}.${extensao}`;
  const { error } = await service.storage.from('brand-assets').upload(path, bytes, { contentType: tipo });
  if (error) {
    console.error('[zernio-proxy] logo do perfil não gravado:', error.message);
    return errorResponse(500, 'internal_error', 'Não deu para guardar a foto como logo. Tente de novo.');
  }
  return jsonResponse({ path, conta: { name: conta.name, username: conta.username } });
}

/**
 * Desconecta uma conta (admin). Antes, cancela os agendamentos dela (o Zernio
 * não publicaria numa conta que saiu) e tira a conta do mapa de formatos.
 * As peças já publicadas seguem na rede; o histórico do Desempenho fica no banco.
 */
async function handleDisconnectAccount(service: ServiceClient, apiKey: string, body: Json): Promise<Response> {
  const accountId = typeof body.account_id === 'string' ? body.account_id.trim() : '';
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(accountId)) {
    return errorResponse(400, 'invalid_input', 'Conta inválida.');
  }
  const { data: pending } = await service
    .from('published_posts')
    .select('id, zernio_post_id')
    .eq('account_id', accountId)
    .in('status', ['scheduled', 'pending']);
  let canceled = 0;
  for (const row of (pending ?? []) as { id: string; zernio_post_id: string | null }[]) {
    if (row.zernio_post_id) {
      try {
        await zernioFetch(apiKey, `/v1/posts/${row.zernio_post_id}`, { method: 'DELETE' });
      } catch (err) {
        if (!(err instanceof ZernioError && err.status === 404)) throw err;
      }
    }
    const { error } = await service.from('published_posts').update({ status: 'cancelled' }).eq('id', row.id);
    if (!error) canceled++;
  }

  try {
    await zernioFetch(apiKey, `/v1/accounts/${accountId}`, { method: 'DELETE' });
  } catch (err) {
    // 404 = já não existe lá: desconectar é o resultado desejado
    if (!(err instanceof ZernioError && err.status === 404)) throw err;
  }

  const { data: formats } = await service
    .from('app_settings')
    .select('value')
    .eq('key', 'zernio_account_formats')
    .maybeSingle();
  const map = { ...((formats?.value ?? {}) as Json) };
  if (accountId in map) {
    delete map[accountId];
    await service.from('app_settings').upsert({ key: 'zernio_account_formats', value: map }, { onConflict: 'key' });
  }

  return jsonResponse({ ok: true, canceled });
}

/**
 * Gera o secret do webhook, grava no Vault (via client AUTENTICADO do admin —
 * store_vault_secret revalida admin por auth.uid()) e registra/atualiza a
 * subscription no Zernio apontando para a zernio-webhook pública.
 */
async function handleSetupWebhook(
  service: ServiceClient,
  apiKey: string,
  req: Request,
): Promise<Response> {
  const secretBytes = new Uint8Array(32);
  crypto.getRandomValues(secretBytes);
  const secret = Array.from(secretBytes, (b) => b.toString(16).padStart(2, '0')).join('');

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const webhookUrl = `${supabaseUrl}/functions/v1/zernio-webhook`;
  const settings = await getZernioSettings(service);

  const payload = {
    name: NOME_NO_ZERNIO,
    url: webhookUrl,
    secret,
    events: WEBHOOK_EVENTS,
  };

  // ORDEM IMPORTA: registra no Zernio PRIMEIRO; o Vault só muda com 2xx.
  // A ordem inversa deixava o Vault com secret novo e o Zernio assinando com o
  // antigo quando o registro falhava — todos os webhooks passariam a dar 401.
  // Chave trocada pela de OUTRA conta: o id guardado é da conta antiga e o
  // Zernio recusa o PUT (400, visto na instância de teste; 403/404 idem). Aí o
  // registro é refeito nesta conta e o id novo substitui o guardado.
  const guardado = typeof settings.webhook_id === 'string' && settings.webhook_id ? settings.webhook_id : null;
  let webhookId: string;
  let trocouDeRegistro: boolean;
  try {
    ({ webhookId, trocouDeRegistro } = await registrarWebhook(
      (path, options) => zernioFetch(apiKey, path, options),
      guardado,
      payload,
    ));
  } catch (err) {
    // O id guardado não é desta conta e não deu para refazer: ele sai, para a
    // tela oferecer "Ativar" de novo em vez de dar o aviso por ligado.
    if (guardadoFoiRecusado(err)) {
      await patchZernioSettings(service, { webhook_id: null }).catch(() => undefined);
    }
    throw err;
  }

  const userClient = createUserClient(req);
  const { error: storeError } = await userClient.rpc('store_vault_secret', {
    _name: 'ZERNIO_WEBHOOK_SECRET',
    _value: secret,
  });
  if (storeError) {
    // Zernio já assina com o secret novo — sem ele no Vault o webhook nega
    // tudo. Refazer é idempotente (PUT no mesmo registro). O detalhe fica no
    // log; a tela recebe o que houve e o próximo passo, sem bastidor.
    console.error('[zernio-proxy] secret do aviso não gravado:', storeError.message);
    return errorResponse(
      500,
      'internal_error',
      'O aviso de publicação não terminou de ativar. Clique em "Tentar de novo".',
    );
  }

  await patchZernioSettings(service, { webhook_id: webhookId });
  if (trocouDeRegistro) await limparContaAntiga(service, apiKey);
  return jsonResponse({ ok: true, webhook_id: webhookId });
}

/**
 * Depois de trocar de conta, sobra o que era da chave antiga:
 * - `profile_id`: conectar rede usaria um profile que a conta nova não tem;
 * - `zernio_account_formats` e `channels.config.zernio_account_id`: publicar sem
 *   conta escolhida lê os dois (`resolveAccountId`) — a conta antiga era eleita
 *   (o Zernio recusa) ou empatava com a nova ("escolha a conta", com uma só na tela).
 * Sai só o que a chave atual não enxerga, e só com listagem estrita: qualquer
 * lista que falhe cancela a limpeza. Melhor esforço, nunca derruba o aviso já ativado.
 */
async function limparContaAntiga(service: ServiceClient, apiKey: string): Promise<void> {
  const call = (path: string, options?: Parameters<typeof zernioFetch>[2]) => zernioFetch(apiKey, path, options);
  try {
    const settings = await getZernioSettings(service);
    let profileId = typeof settings.profile_id === 'string' && settings.profile_id ? settings.profile_id : null;
    if (profileId) {
      const listed = await call('/v1/profiles');
      const profiles = (Array.isArray(listed.profiles) ? listed.profiles : Array.isArray(listed) ? listed : []) as Json[];
      if (!profiles.some((p) => (p?._id ?? p?.id) === profileId)) {
        // sem criar nada na conta nova aqui: o próximo "Conectar" resolve o profile
        await patchZernioSettings(service, { profile_id: null });
        profileId = null;
      }
    }

    const visiveis = await contasVisiveisEstrito(call, profileId);

    const { data } = await service
      .from('app_settings')
      .select('value')
      .eq('key', 'zernio_account_formats')
      .maybeSingle();
    const formatos = formatosSemContaAntiga((data?.value ?? {}) as Json, visiveis);
    if (formatos) {
      await service.from('app_settings').upsert({ key: 'zernio_account_formats', value: formatos }, { onConflict: 'key' });
    }

    const { data: channels } = await service.from('channels').select('id, config');
    for (const channel of (channels ?? []) as { id: string; config: unknown }[]) {
      const config = configSemContaAntiga(channel.config, visiveis);
      if (config) await service.from('channels').update({ config }).eq('id', channel.id);
    }
  } catch (err) {
    console.warn('[zernio-proxy] dados da conta antiga não limpos:', err instanceof Error ? err.message : err);
  }
}

// ── Action: publish ──────────────────────────────────────────────────────────

type PieceRow = {
  id: string;
  channel_type: string;
  status: string;
  scheduled_at: string | null;
  render_path: string | null;
  adapted_content: Json;
};

/** Sentinela: mais de uma conta aceita o formato e ninguém escolheu. */
const AMBIGUOUS = '__ambiguous__';

/**
 * F7 e F10 (docs/plano-multicontas.md): a conta pedida é conferida antes de publicar,
 * a peça e o vídeo pela mesma regra (`conferirConta`). Recusa conta que não está
 * conectada (lista do perfil e da chave), de outra rede ou parada (fora do plano ou
 * pedindo reconexão). Se a lista do Zernio falhar, deixa passar como antes (o Zernio
 * recusa conta inválida) em vez de travar o publicar.
 */
async function conferirContaPedida(
  service: ServiceClient,
  apiKey: string,
  rede: string | undefined,
  accountId: string,
  doQue: 'da peça' | 'do vídeo',
): Promise<Response | null> {
  const contas = await listarContas(service, apiKey).catch(() => null);
  if (!contas) return null;
  const conferencia = conferirConta(contas, rede, accountId);
  if (conferencia === 'nao_listada') {
    // a lista do perfil pode ter falhado em silêncio: confirma na leitura estrita
    // (que falha se alguma lista falhar) antes de recusar; na dúvida, deixa passar
    const settings = await getZernioSettings(service);
    const profileId = typeof settings.profile_id === 'string' && settings.profile_id ? settings.profile_id : null;
    const visiveis = await contasVisiveisEstrito(
      (path, options) => zernioFetch(apiKey, path, options),
      profileId,
    ).catch(() => null);
    if (!visiveis || visiveis.has(accountId)) return null;
    return errorResponse(409, 'account_not_connected', 'Esta conta não está mais conectada. Escolha outra conta ao publicar.');
  }
  if (conferencia === 'outra_rede') {
    return errorResponse(409, 'account_wrong_network', `Esta conta é de outra rede. Escolha uma conta da rede ${doQue}.`);
  }
  if (conferencia === 'fora_do_plano') {
    return errorResponse(409, 'account_over_limit', 'Esta conta está fora do plano do Zernio e não publica. Escolha outra conta.');
  }
  if (conferencia === 'reconectar') {
    return errorResponse(409, 'account_reconnect', 'Esta conta precisa ser reconectada antes de publicar. Escolha outra conta.');
  }
  return null;
}

/**
 * Conta de destino do formato.
 *
 * O modelo era FORMATO → uma conta (`channels.config.zernio_account_id`), que
 * prendia "Reel" a um único perfil. Agora é a CONTA que declara os formatos que
 * aceita (`app_settings.zernio_account_formats`): qualquer conta conectada pode
 * receber Reel, desde que o suporte esteja marcado.
 *
 * Precedência: conta pedida explicitamente → contas que declaram o formato →
 * mapeamento antigo por canal (compatibilidade com o que já está configurado).
 */
async function resolveAccountId(
  service: ServiceClient,
  apiKey: string,
  channelType: string,
  requested: unknown,
  /** a rede do envio: o carrossel marcado numa conta do LinkedIn não serve ao Instagram */
  rede?: string,
): Promise<string | null> {
  if (typeof requested === 'string' && requested) return requested;

  const { data: setting } = await service
    .from('app_settings')
    .select('value')
    .eq('key', 'zernio_account_formats')
    .maybeSingle();
  const mapa = (setting?.value ?? {}) as Record<string, { formats?: string[] }>;
  let aceitam = Object.entries(mapa)
    .filter(([, v]) => Array.isArray(v?.formats) && v.formats.includes(channelType))
    .map(([id]) => id);
  // F6b (docs/plano-multicontas.md): o mapa pode guardar id de conta que saiu (reautorizar
  // troca o id) ou que está parada. Só vale conta conectada agora, que publica. Se a
  // lista do Zernio falhar, segue o mapa como antes (o Zernio recusa conta inválida).
  // o envio vai a outra rede que não a de origem do formato (o carrossel no LinkedIn):
  // só vale conta conferida dessa rede, nem o mapa sem conferência nem o legado por canal
  const outraRede = Boolean(rede) && rede !== CHANNEL_TO_PLATFORM[channelType];
  if (aceitam.length > 0) {
    const contas = await listarContas(service, apiKey).catch(() => null);
    if (contas) {
      const publicam = new Set(
        contas.filter((c) => c.status === 'ok' && (!rede || c.platform === rede)).map((c) => c.accountId),
      );
      aceitam = aceitam.filter((id) => publicam.has(id));
    } else if (outraRede) {
      aceitam = [];
    }
  }
  if (aceitam.length === 1) return aceitam[0];
  if (aceitam.length > 1) return AMBIGUOUS;
  if (outraRede) return null;

  const { data: channel } = await service
    .from('channels')
    .select('config')
    .eq('type', channelType)
    .maybeSingle();
  const legado = ((channel?.config ?? {}) as Record<string, unknown>).zernio_account_id;
  return typeof legado === 'string' && legado ? legado : null;
}

async function handlePublish(
  service: ServiceClient,
  apiKey: string,
  body: Json,
  userId: string,
): Promise<Response> {
  const pieceId = body.piece_id;
  const mode = body.mode === 'schedule' ? 'schedule' : 'now';
  if (typeof pieceId !== 'string' || !pieceId) {
    return errorResponse(400, 'invalid_input', 'piece_id é obrigatório.');
  }

  // 1. Peça aprovada + canal mapeado ─────────────────────────────────────────
  const { data: piece, error: pieceError } = await service
    .from('content_pieces')
    .select('id, channel_type, status, scheduled_at, render_path, adapted_content')
    .eq('id', pieceId)
    .maybeSingle<PieceRow>();
  if (pieceError || !piece) {
    return errorResponse(404, 'not_found', 'Peça não encontrada.');
  }
  if (piece.status !== 'approved') {
    return errorResponse(409, 'piece_not_approved', 'Só peças aprovadas podem ser publicadas.');
  }
  // [VERIFICAR: …] no que vai ao ar sairia literal no post (IA2, revisão de 23/11/2026)
  const verificar = ondeTemVerificar(piece.channel_type, piece.adapted_content);
  if (verificar) {
    return errorResponse(409, 'verificar_pendente', mensagemVerificarPendente(verificar, mode));
  }
  if (mode === 'schedule') {
    if (!piece.scheduled_at) {
      return errorResponse(400, 'not_scheduled', 'Defina a data/hora no calendário antes de agendar.');
    }
    if (new Date(piece.scheduled_at).getTime() <= Date.now()) {
      return errorResponse(400, 'schedule_in_past', 'O horário agendado já passou — atualize o agendamento.');
    }
  }

  // a rede do envio: a da conta escolhida (o carrossel sai no Instagram e no LinkedIn) ou a do formato
  const platform = redeDoEnvio(piece.channel_type, body.platform);
  if (!platform) {
    return errorResponse(
      400,
      'channel_unsupported',
      CHANNEL_TO_PLATFORM[piece.channel_type]
        ? 'Este formato não sai nessa rede. Escolha uma conta da rede da peça.'
        : `Canal ${piece.channel_type} não publica via Zernio.`,
    );
  }
  // Instagram: Feed, Story ou os dois (30/11/2026). O formato Stories sai sempre em stories.
  const destinoPedido = lerDestinoInstagram(body.instagram_destino);
  if (!destinoPedido) {
    return errorResponse(400, 'invalid_input', "instagram_destino deve ser 'principal', 'story' ou 'ambos'.");
  }
  if (platform !== 'instagram' && destinoPedido !== 'principal') {
    return errorResponse(400, 'invalid_input', 'O Story só sai no Instagram.');
  }
  // o destino final sai depois da tentativa: a reaproveitada usa o dela (destinoDoEnvio)
  let destino: DestinoInstagram = piece.channel_type === 'instagram_stories' ? 'story' : destinoPedido;
  // carrossel no LinkedIn: um documento PDF (uma página por slide) que o navegador montou
  const comoDocumento = saiComoDocumento(piece.channel_type, platform);
  const documentoPath = comoDocumento ? caminhoDoDocumento(piece.id, body.documento_path) : null;
  if (comoDocumento && !documentoPath) {
    return errorResponse(
      400,
      'documento_missing',
      'O documento do carrossel para o LinkedIn não chegou. Clique em Publicar de novo na peça.',
    );
  }

  if (typeof body.account_id === 'string' && body.account_id) {
    const recusa = await conferirContaPedida(service, apiKey, platform, body.account_id, 'da peça');
    if (recusa) return recusa;
  }
  const accountId = await resolveAccountId(service, apiKey, piece.channel_type, body.account_id, platform);
  if (accountId === AMBIGUOUS) {
    return errorResponse(
      400,
      'account_ambiguous',
      'Mais de uma conta aceita este formato — escolha a conta ao publicar.',
    );
  }
  if (typeof accountId !== 'string' || !accountId) {
    return errorResponse(
      400,
      'channel_not_mapped',
      'Nenhuma conta conectada publica este formato. Marque o formato na conta, em Contas.',
    );
  }

  // 2. Resolve a mídia ANTES de criar a linha (validação barata primeiro) ─────
  let mediaPaths: string[];
  try {
    // no LinkedIn o carrossel vai inteiro no PDF (só fotos: o slide animado é do Instagram)
    mediaPaths = documentoPath ? [documentoPath] : resolveMediaPaths(piece, slideAnimadoDoCorpo(body.slide_animado));
  } catch (err) {
    const code = piece.channel_type === 'instagram_reel' ? 'reel_without_video' : 'media_missing';
    return errorResponse(400, code, err instanceof Error ? err.message : String(err));
  }
  // Reel (D6): o mp4 montado pelo pipeline de vídeo; as demais, PNG das artes
  const isVideo = piece.channel_type === 'instagram_reel';

  // 3. Linha de published_posts (claim single-flight via unique parcial) ─────
  //    Linha 'failed' sem zernio_post_id é reaproveitada (retry pré-Zernio
  //    mantém o request_id → idempotência de 5 min do Zernio ainda vale).
  //    Linha 'pending' vencida sem post (a função caiu no envio da mídia) também:
  //    se o post chegou a nascer, o 409 de conteúdo duplicado abaixo o adota.
  const { data: latest } = await service
    .from('published_posts')
    .select('*')
    .eq('piece_id', piece.id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  let row: Json;
  const reaproveita = Boolean(latest && pieceAttemptReusable(latest));
  // Tentativa reaproveitada (mesmo request_id) sai com o destino gravado nela, não com o
  // da tela (que recarregada volta ao Feed): senão um envio confirmado como Story sairia
  // no Feed, ou o Zernio devolveria o post antigo com outro destino.
  if (platform === 'instagram' && piece.channel_type !== 'instagram_stories') {
    destino = destinoDoEnvio(reaproveita && latest?.platform === 'instagram', latest?.raw, destino);
  }
  // marca da tentativa: o destino fica na linha até o post nascer (raw vira o post depois)
  const marca = platform === 'instagram' ? { instagram_destino: destino } : {};
  if (latest && reaproveita) {
    // O filtro por status e updated_at fecha a corrida do duplo clique neste ramo:
    // a segunda requisição encontra a linha já renovada e sai com 409.
    const { data: reused, error: reuseError } = await service
      .from('published_posts')
      .update({
        status: 'pending',
        error: null,
        platform,
        account_id: accountId,
        scheduled_for: mode === 'schedule' ? piece.scheduled_at : null,
        raw: marca,
      })
      .eq('id', latest.id)
      .eq('status', latest.status)
      .eq('updated_at', latest.updated_at)
      .is('zernio_post_id', null)
      .select()
      .maybeSingle();
    if (reuseError) {
      return errorResponse(500, 'internal_error', `Falha ao reusar tentativa: ${reuseError.message}`);
    }
    if (!reused) {
      return errorResponse(
        409,
        'publish_in_flight',
        'Esta peça já tem uma publicação em andamento ou agendada.',
      );
    }
    row = reused as Json;
  } else {
    const { data: inserted, error: insertError } = await service
      .from('published_posts')
      .insert({
        piece_id: piece.id,
        platform,
        account_id: accountId,
        status: 'pending',
        scheduled_for: mode === 'schedule' ? piece.scheduled_at : null,
        created_by: userId,
        raw: marca,
      })
      .select()
      .single();
    if (insertError) {
      // 23505 no índice parcial = já existe tentativa ativa desta peça
      if (insertError.code === '23505') {
        return errorResponse(
          409,
          'publish_in_flight',
          'Esta peça já tem uma publicação em andamento ou agendada.',
        );
      }
      return errorResponse(500, 'internal_error', `Falha ao registrar publicação: ${insertError.message}`);
    }
    row = inserted as Json;
  }

  // 4. Upload da mídia (bucket privado → presign público estável do Zernio) ──
  try {
    // Em paralelo, mantendo a ordem dos slides: um carrossel de 8 imagens enviado
    // uma a uma passou de 150 s no teste de 11/11/2026 e a tela ficou sem resposta.
    const startedAt = Date.now();
    const mediaUrls: string[] = await Promise.all(
      mediaPaths.map(async (path) => {
        const blob = await baixarArquivo(service, 'renders', path);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const filename = path.split('/').pop() ?? (isVideo ? 'reel.mp4' : 'render.png');
        if (path === documentoPath) {
          if (!pareceUmPdf(bytes)) {
            throw new Error('O documento do carrossel não é um PDF válido. Clique em Publicar de novo na peça.');
          }
          if (bytes.byteLength > LINKEDIN_DOCUMENTO_MAX_BYTES) {
            throw new Error('O documento do carrossel passou de 100 MB, o limite do LinkedIn. Tire alguns slides e publique de novo.');
          }
          return uploadMedia(apiKey, { filename, contentType: 'application/pdf', bytes });
        }
        // o slide com movimento (motion design do Claude) vai como vídeo no meio das fotos
        const ehMp4 = isVideo || path.endsWith('.mp4');
        return uploadMedia(apiKey, {
          filename,
          contentType: ehMp4 ? 'video/mp4' : 'image/png',
          bytes,
        });
      }),
    );
    console.log(`[publish] ${mediaUrls.length} arquivo(s) enviados em ${Date.now() - startedAt} ms`);

    // 5. Monta e envia o post ────────────────────────────────────────────────
    const settings = await getZernioSettings(service);
    const timezone = typeof settings.timezone === 'string' ? settings.timezone : 'America/Sao_Paulo';
    const postBody = buildPostBody(piece, platform, accountId, mediaUrls, {
      comoDocumento,
      mediaTypes: mediaPaths.map((path) => (path.endsWith('.mp4') ? 'video' : 'image')),
      mode,
      scheduledAt: piece.scheduled_at,
      timezone,
      publishedPostId: row.id as string,
      destino,
    });

    let created: Json;
    const postStartedAt = Date.now();
    try {
      created = await zernioFetch(apiKey, '/v1/posts', {
        method: 'POST',
        body: postBody,
        headers: { 'x-request-id': row.request_id as string },
      });
    } catch (err) {
      // Dedup por hash de conteúdo (24h). Só adotamos o post existente quando
      // há PROVA de que ele é desta peça — adotar post alheio deixaria cancel/
      // update-schedule mexerem num agendamento que não é nosso.
      if (err instanceof ZernioError && err.status === 409) {
        const details = (err.details ?? {}) as Json;
        const existingPostId = details.existingPostId as string | undefined;
        if (!existingPostId) throw err;

        const duplicateError = new ZernioError(
          409,
          'duplicate_content',
          'O Zernio bloqueou: conteúdo idêntico publicado nas últimas 24h. Varie a legenda ou a mídia para republicar de propósito.',
        );

        const { data: owner } = await service
          .from('published_posts')
          .select('*')
          .eq('zernio_post_id', existingPostId)
          .maybeSingle();

        if (owner && owner.piece_id === piece.id) {
          // O post já pertence a OUTRA linha desta peça (retry após linha nova
          // criada). Adotar aqui violaria o unique de zernio_post_id — devolve
          // a linha dona sincronizada e descarta a linha recém-criada.
          if (owner.id !== (row.id as string)) {
            await service.from('published_posts').delete().eq('id', row.id as string);
            const synced = await syncFromZernio(service, apiKey, owner as Json);
            return jsonResponse({ published_post: synced });
          }
          created = { post: { id: existingPostId, status: mode === 'schedule' ? 'scheduled' : 'publishing' } };
        } else if (owner) {
          // Post de outra peça — erro real de conteúdo duplicado.
          throw duplicateError;
        } else {
          // Sem linha dona: pode ser um post NOSSO órfão (update pós-create
          // falhou) ou um post criado fora do Content Engine. A metadata que
          // enviamos no createPost é a prova de posse.
          let adopt = false;
          try {
            const found = await zernioFetch(apiKey, `/v1/posts/${existingPostId}`);
            const foundPost = (found.post ?? found) as Json;
            const metadata = (foundPost.metadata ?? {}) as Json;
            adopt = metadata.piece_id === piece.id;
          } catch (_lookupErr) {
            adopt = false;
          }
          if (!adopt) throw duplicateError;
          created = { post: { id: existingPostId, status: mode === 'schedule' ? 'scheduled' : 'publishing' } };
        }
      } else {
        throw err;
      }
    }

    console.log(`[publish] post criado no Zernio em ${Date.now() - postStartedAt} ms`);
    // Retry idempotente ≤5min devolve 200 com existingPost no corpo.
    const post = (created.existingPost ?? created.post ?? created) as Json;
    const zernioPostId = (post.id ?? post._id) as string | undefined;
    if (!zernioPostId) {
      throw new Error('Zernio não devolveu o id do post criado.');
    }

    const { publishedUrl } = extractPlatformResult(post);
    const status = mode === 'schedule'
      ? 'scheduled'
      : toPublishStatus(post.status as string | undefined) === 'published'
        ? 'published'
        : 'publishing';

    const patch: Json = {
      zernio_post_id: zernioPostId,
      status,
      raw: post,
      error: null,
    };
    if (publishedUrl) patch.public_url = publishedUrl;
    if (status === 'published') patch.published_at = new Date().toISOString();

    // Guarda de corrida: o webhook pode ter confirmado 'published' ANTES deste
    // update (post.published chega em milissegundos no publishNow). Só a linha
    // ainda em 'pending' aceita o patch completo; senão preenche apenas os
    // campos que o webhook não conhece, sem rebaixar o status.
    const { data: updated, error: updateError } = await service
      .from('published_posts')
      .update(patch)
      .eq('id', row.id as string)
      .eq('status', 'pending')
      .select()
      .maybeSingle();
    if (updateError) {
      throw new Error(`Post criado no Zernio (${zernioPostId}) mas falhou ao gravar: ${updateError.message}`);
    }

    let finalRow = updated as Json | null;
    if (!finalRow) {
      const { data: filled } = await service
        .from('published_posts')
        .update({ zernio_post_id: zernioPostId })
        .eq('id', row.id as string)
        .is('zernio_post_id', null)
        .select()
        .maybeSingle();
      if (!filled) {
        const { data: current } = await service
          .from('published_posts')
          .select('*')
          .eq('id', row.id as string)
          .single();
        finalRow = current as Json;
      } else {
        finalRow = filled as Json;
      }
    }

    if ((finalRow?.status as string) === 'published') {
      // Nunca ressuscitar peça arquivada/rejeitada — só a aprovada promove.
      const { error: pieceError } = await service
        .from('content_pieces')
        .update({ status: 'published' })
        .eq('id', piece.id)
        .in('status', ['approved', 'published']);
      if (pieceError) {
        // uma tentativa a mais: o post já saiu, e sem isto a peça seguia "aprovada"
        console.error(`[publish] peça ${piece.id} não promovida a publicada: ${pieceError.message}`);
        const { error: retryError } = await service
          .from('content_pieces')
          .update({ status: 'published' })
          .eq('id', piece.id)
          .in('status', ['approved', 'published']);
        if (retryError) console.error(`[publish] peça ${piece.id}: segunda tentativa falhou: ${retryError.message}`);
      }
    }

    return jsonResponse({ published_post: finalRow });
  } catch (err) {
    // Falha em qualquer etapa pós-claim: marca a linha e devolve o erro.
    const message = err instanceof ZernioError
      ? `${err.message}`
      : err instanceof Error
        ? err.message
        : String(err);
    await service
      .from('published_posts')
      .update({ status: 'failed', error: message })
      .eq('id', row.id as string);
    const status = err instanceof ZernioError ? (err.status >= 500 ? 502 : err.status) : 500;
    const code = err instanceof ZernioError ? `zernio_${err.code}` : 'publish_failed';
    return errorResponse(status, code, message);
  }
}

// ── Vídeo pronto (Vídeos) → Reel no Instagram ou vídeo no TikTok ─────────────
// Um vídeo único no Instagram vira Reel sozinho (docs.zernio.com/platforms/
// instagram/fields: contentType só existe para 'story'). O TikTok (D8) sai pelo
// mesmo envio, com os campos de docs.zernio.com/platforms/tiktok/fields. Estado
// em director_jobs.artifacts.<rede>; o zernio-webhook acha o job do Instagram
// pela metadata.director_job_id. O do TikTok vai em director_tiktok_job_id, que
// o webhook ainda não lê: o status dele vem do "Atualizar" (director-status).

const PLATFORM_LABEL: Record<DirectorPlatform, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  linkedin: 'LinkedIn',
};

function directorPlatform(value: unknown): DirectorPlatform | null {
  if (value === undefined || value === null || value === '') return 'instagram';
  return (DIRECTOR_PLATFORMS as readonly unknown[]).includes(value) ? (value as DirectorPlatform) : null;
}

/**
 * Conta do TikTok ou do LinkedIn: a pedida (já conferida por `conferirContaPedida`,
 * F10, na lista do perfil e da chave) ou a única conectada. Essas redes não têm
 * formato marcado em Contas: toda conta delas aceita vídeo.
 */
async function resolvePlatformAccount(
  apiKey: string,
  platform: 'tiktok' | 'linkedin',
  requested: unknown,
): Promise<string | Response> {
  if (typeof requested === 'string' && requested) return requested;
  const label = PLATFORM_LABEL[platform];
  const rows = accountRows(await zernioFetch(apiKey, '/v1/accounts'))
    .filter((a) => String(a.platform ?? '') === platform)
    .map(accountIdOf)
    .filter(Boolean);
  if (rows.length === 1) return rows[0];
  if (rows.length > 1) {
    return errorResponse(400, 'account_ambiguous', `Mais de uma conta do ${label} conectada: escolha a conta ao publicar.`);
  }
  return errorResponse(400, 'channel_not_mapped', `Nenhuma conta do ${label} conectada. Conecte em Contas.`);
}

async function handlePublishDirector(
  service: ServiceClient,
  apiKey: string,
  body: Json,
): Promise<Response> {
  const jobId = body.job_id;
  if (typeof jobId !== 'string' || !jobId) {
    return errorResponse(400, 'invalid_input', 'job_id é obrigatório.');
  }
  const platform = directorPlatform(body.platform);
  if (!platform) {
    return errorResponse(400, 'invalid_input', 'Rede inválida. Aceitas: instagram, tiktok, linkedin.');
  }
  if (body.version !== undefined && body.version !== 'edited' && body.version !== 'original') {
    return errorResponse(400, 'invalid_input', "version deve ser 'edited' ou 'original'.");
  }
  const label = PLATFORM_LABEL[platform];
  // Instagram: Reel, Story ou os dois (30/11/2026); as outras redes não têm Story
  const destinoPedido = lerDestinoInstagram(body.instagram_destino);
  if (!destinoPedido) {
    return errorResponse(400, 'invalid_input', "instagram_destino deve ser 'principal', 'story' ou 'ambos'.");
  }
  if (platform !== 'instagram' && destinoPedido !== 'principal') {
    return errorResponse(400, 'invalid_input', 'O Story só sai no Instagram.');
  }
  let destino: DestinoInstagram = destinoPedido;
  const caption = typeof body.caption === 'string' ? body.caption.trim().slice(0, 2200) : '';
  // com horário, o Zernio publica na hora marcada (agendamento delegado a ele)
  const schedule = directorScheduleFrom(body.scheduled_for);
  if ('error' in schedule) return errorResponse(400, 'invalid_input', schedule.error);

  const { data: job } = await service
    .from('director_jobs')
    .select('id, status, artifacts, updated_at')
    .eq('id', jobId)
    .maybeSingle();
  if (!job) return errorResponse(404, 'not_found', 'Vídeo não encontrado.');
  if (job.status !== 'done') {
    return errorResponse(409, 'job_not_done', 'Só vídeos concluídos podem ser publicados.');
  }
  const artifacts = (job.artifacts ?? {}) as Json;
  // D7: vai a versão do seletor ("Editada · Original"), não sempre a editada
  const chosen = publishableVideo(artifacts, body.version);
  if ('error' in chosen) {
    return errorResponse(400, 'media_missing', chosen.error);
  }
  const current = artifacts[platform] as Partial<DirectorPublishState> | undefined;
  if (publishInFlight(current, job.updated_at)) {
    return errorResponse(
      409,
      'publish_in_flight',
      current?.status === 'published'
        ? `Este vídeo já foi publicado no ${label}.`
        : current?.status === 'scheduled'
          ? `Este vídeo já está agendado no ${label}.`
          : `Este vídeo já está sendo publicado no ${label}.`,
    );
  }

  // F10: uma conta por vez, escolhida pela pessoa, conferida como a da peça (F7): conectada,
  // desta rede e publicando. No Instagram, conta sem o Reel marcado também vale; sem conta
  // pedida, vale a marcada para Reel (o filtro do Reel continua só como padrão).
  if (typeof body.account_id === 'string' && body.account_id) {
    const recusa = await conferirContaPedida(service, apiKey, platform, body.account_id, 'do vídeo');
    if (recusa) return recusa;
  }

  let accountId: string;
  if (platform === 'tiktok' || platform === 'linkedin') {
    const resolved = await resolvePlatformAccount(apiKey, platform, body.account_id);
    if (resolved instanceof Response) return resolved;
    accountId = resolved;
  } else {
    const resolved = await resolveAccountId(service, apiKey, 'instagram_reel', body.account_id);
    if (resolved === AMBIGUOUS) {
      return errorResponse(
        400,
        'account_ambiguous',
        'Mais de uma conta aceita Reels — deixe o formato Instagram Reel marcado em só uma conta (Contas).',
      );
    }
    if (typeof resolved !== 'string' || !resolved) {
      return errorResponse(
        400,
        'channel_not_mapped',
        'Nenhuma conta conectada publica Reels. Marque "Reel" na conta, em Contas.',
      );
    }
    accountId = resolved;
  }

  // TikTok: privacidade e interações vêm do que a conta permite (creator-info).
  // Melhor esforço: sem resposta, vai público com tudo ligado.
  let tiktokSettings: Json | null = null;
  if (platform === 'tiktok') {
    const info = await zernioFetch(apiKey, `/v1/accounts/${encodeURIComponent(accountId)}/tiktok/creator-info`, {
      query: { mediaType: 'video' },
    }).catch(() => null);
    if (info && tiktokCannotPost(info)) {
      return errorResponse(
        409,
        'tiktok_limit',
        'O TikTok não aceita mais posts desta conta agora (limite diário). Tente de novo mais tarde.',
      );
    }
    tiktokSettings = tiktokSettingsFrom(info);
  }

  // Claim single-flight: só quem ainda vê o mesmo updated_at grava 'pending'.
  // Falha sem post criado reaproveita o request_id (idempotência do Zernio).
  // 'pending' vencido (a função caiu no meio) também reaproveita: o post pode ter nascido
  const requestId = reuseRequestId(current);
  // tentativa reaproveitada (mesmo request_id) sai com o destino dela, não com o da tela
  if (platform === 'instagram') {
    destino = destinoDoEnvio(envioReaproveitado(current), { instagram_destino: current?.destino }, destino);
  }
  const pending: DirectorPublishState = {
    status: 'pending',
    request_id: requestId,
    account_id: accountId,
    error: null,
    started_at: Date.now(),
    version: chosen.version,
    ...(platform === 'instagram' ? { destino, destinos: null } : {}),
  };
  const { data: claimed } = await service
    .from('director_jobs')
    .update({ artifacts: { ...artifacts, [platform]: pending } })
    .eq('id', jobId)
    .eq('updated_at', job.updated_at)
    .select('id')
    .maybeSingle();
  if (!claimed) {
    return errorResponse(409, 'publish_in_flight', 'O vídeo mudou agora há pouco — atualize a página.');
  }

  try {
    const blob = await baixarArquivo(service, 'renders', chosen.path);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const videoUrl = await uploadMedia(apiKey, { filename: `${jobId}.mp4`, contentType: 'video/mp4', bytes });

    let timezone = 'America/Sao_Paulo';
    if (schedule.at) {
      const settings = await getZernioSettings(service);
      if (typeof settings.timezone === 'string') timezone = settings.timezone;
    }
    const postBody = corpoDoVideo({
      platform,
      accountId,
      jobId,
      caption,
      videoUrl,
      destino,
      scheduledFor: schedule.at,
      timezone,
      tiktokSettings,
    });

    const created = await zernioFetch(apiKey, '/v1/posts', {
      method: 'POST',
      body: postBody,
      headers: { 'x-request-id': requestId },
    });

    const post = (created.existingPost ?? created.post ?? created) as Json;
    const zernioPostId = (post.id ?? post._id) as string | undefined;
    if (!zernioPostId) throw new Error('Zernio não devolveu o id do post criado.');
    // o status que o Zernio já diz (inclusive 'partial' com Reel e Story), com os destinos;
    // sem notícia, agendado ou publicando. Não rebaixa o que o webhook gravou antes.
    const retrato = directorStatusFromPost(post, { scheduled_for: schedule.at });
    if (retrato.status === 'publishing' && schedule.at) {
      retrato.status = 'scheduled';
      retrato.scheduled_for = schedule.at;
    }
    const state = await mergeDirectorPublish(
      service,
      jobId,
      platform,
      { ...retrato, zernio_post_id: zernioPostId, scheduled_for: retrato.scheduled_for ?? schedule.at },
      { semRebaixar: true },
    );
    return jsonResponse({ [platform]: state });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await mergeDirectorPublish(service, jobId, platform, { status: 'failed', error: message });
    const status = err instanceof ZernioError ? (err.status >= 500 ? 502 : err.status) : 500;
    const code = err instanceof ZernioError ? `zernio_${err.code}` : 'publish_failed';
    return errorResponse(status, code, message);
  }
}

/** Reconciliação on-demand (botão "Atualizar") — cobre webhook não configurado. */
async function handleDirectorStatus(
  service: ServiceClient,
  apiKey: string,
  body: Json,
): Promise<Response> {
  const jobId = body.job_id;
  if (typeof jobId !== 'string' || !jobId) {
    return errorResponse(400, 'invalid_input', 'job_id é obrigatório.');
  }
  const platform = directorPlatform(body.platform);
  if (!platform) {
    return errorResponse(400, 'invalid_input', 'Rede inválida. Aceitas: instagram, tiktok, linkedin.');
  }
  const { data: job } = await service
    .from('director_jobs')
    .select('artifacts')
    .eq('id', jobId)
    .maybeSingle();
  const current = ((job?.artifacts ?? {}) as Json)[platform] as DirectorPublishState | undefined;
  if (!current?.zernio_post_id || current.status === 'published' || current.status === 'cancelled') {
    return jsonResponse({ [platform]: current ?? null });
  }
  let post: Json | null;
  try {
    const found = await zernioFetch(apiKey, `/v1/posts/${current.zernio_post_id}`);
    post = (found.post ?? found) as Json;
  } catch (err) {
    // post apagado no Zernio: o agendamento não existe mais e a rede fica livre
    if (!(err instanceof ZernioError && err.status === 404)) throw err;
    post = null;
  }
  const patch = directorStatusFromPost(post, current);
  if (patch.status === 'failed' && !patch.error) {
    patch.error = `Publicação falhou no ${PLATFORM_LABEL[platform]} (sem detalhe do Zernio).`;
  }
  const state = await mergeDirectorPublish(service, jobId, platform, patch);
  return jsonResponse({ [platform]: state });
}

/**
 * Reel e Story no mesmo envio, um no ar e o outro recusado ('partial'): o Zernio manda de
 * novo só o destino que falhou (POST /v1/posts/{id}/retry, o mesmo do "Tentar de novo"
 * da peça). Um envio novo duplicaria o destino que já saiu.
 */
async function handleDirectorRetry(
  service: ServiceClient,
  apiKey: string,
  body: Json,
): Promise<Response> {
  const jobId = body.job_id;
  if (typeof jobId !== 'string' || !jobId) {
    return errorResponse(400, 'invalid_input', 'job_id é obrigatório.');
  }
  const { data: job } = await service
    .from('director_jobs')
    .select('artifacts, updated_at')
    .eq('id', jobId)
    .maybeSingle();
  const artifacts = (job?.artifacts ?? {}) as Json;
  const current = artifacts.instagram as DirectorPublishState | undefined;
  if (!job || !current?.zernio_post_id || current.status !== 'partial') {
    return errorResponse(409, 'not_retryable', 'Só o envio que saiu em parte pode ser tentado de novo por aqui.');
  }
  // Reserva a vez como o publish: só quem ainda vê o mesmo updated_at passa para
  // 'publishing'. Duplo clique ou dois admins: o segundo sai com 409, sem chamar o retry.
  const { data: claimed } = await service
    .from('director_jobs')
    .update({ artifacts: { ...artifacts, instagram: { ...current, status: 'publishing', error: null } } })
    .eq('id', jobId)
    .eq('updated_at', job.updated_at)
    // a condição também no próprio estado: vale mesmo sem gatilho de updated_at
    .eq('artifacts->instagram->>status', 'partial')
    .select('id')
    .maybeSingle();
  if (!claimed) {
    return errorResponse(409, 'publish_in_flight', 'O envio já está sendo tentado de novo. Atualize a página.');
  }
  try {
    await zernioFetch(apiKey, `/v1/posts/${current.zernio_post_id}/retry`, { method: 'POST' });
  } catch (err) {
    // o retry não saiu: volta ao "em parte" para a pessoa poder tentar de novo
    const message = err instanceof Error ? err.message : String(err);
    await mergeDirectorPublish(service, jobId, 'instagram', { status: 'partial', error: message });
    throw err;
  }
  const { data: depois } = await service.from('director_jobs').select('artifacts').eq('id', jobId).maybeSingle();
  return jsonResponse({ instagram: ((depois?.artifacts ?? {}) as Json).instagram ?? null });
}

/**
 * Resolve os paths (bucket renders) da mídia por canal. Lança com mensagem
 * acionável quando a arte obrigatória ainda não foi exportada/persistida.
 */
/** O slide animado escolhido para o Instagram (o carrossel aceita 1 vídeo por post). */
function slideAnimadoDoCorpo(valor: unknown): number | null {
  const n = Number(valor);
  return valor !== null && valor !== undefined && Number.isInteger(n) && n >= 0 ? n : null;
}

function resolveMediaPaths(piece: PieceRow, slideAnimado: number | null = null): string[] {
  const adapted = piece.adapted_content ?? {};

  switch (piece.channel_type) {
    case 'instagram_post': {
      // Arte única do tweet-card: persistida em render_path pelo "Exportar PNG".
      if (!piece.render_path) {
        throw new Error('A arte desta peça ainda não foi gerada. Abra a peça na Biblioteca e publique por lá.');
      }
      return [piece.render_path];
    }
    case 'instagram_reel': {
      // Vídeo montado pelo pipeline do Reel (adapted_content.video, D6).
      const video = (adapted.video ?? null) as { path?: unknown } | null;
      if (typeof video?.path !== 'string' || !video.path) {
        throw new Error('Esta peça é do fluxo antigo de vídeo. Crie o vídeo em Vídeos e publique por lá.');
      }
      return [video.path];
    }
    case 'instagram_carousel':
    case 'instagram_stories': {
      // Artes por unidade: persistidas em adapted_content.slide_renders pelo export ZIP.
      const renders = Array.isArray(adapted.slide_renders)
        ? (adapted.slide_renders as Array<{ index: number; path: string }>)
        : [];
      if (renders.length === 0) {
        throw new Error(
          'As artes desta peça ainda não foram geradas. Abra a peça na Biblioteca e publique por lá.',
        );
      }
      // movimento (motion design do Claude): só o slide escolhido vai como vídeo
      const animado = slideAnimado === null
        ? null
        : slidesComMovimento(adapted as Record<string, unknown>).find((s) => s.index === slideAnimado) ?? null;
      return [...renders].sort((a, b) => a.index - b.index).map((r) => (animado && r.index === animado.index ? animado.path : r.path));
    }
    default:
      // Canais de texto publicam sem mídia no MVP.
      return [];
  }
}

// ── Actions: status/retry/reagendar/cancelar ─────────────────────────────────

async function loadPublishedPost(
  service: ServiceClient,
  id: unknown,
): Promise<{ row: Json | null; response: Response | null }> {
  if (typeof id !== 'string' || !id) {
    return { row: null, response: errorResponse(400, 'invalid_input', 'published_post_id é obrigatório.') };
  }
  const { data } = await service.from('published_posts').select('*').eq('id', id).maybeSingle();
  if (!data) {
    return { row: null, response: errorResponse(404, 'not_found', 'Registro de publicação não encontrado.') };
  }
  return { row: data as Json, response: null };
}

/** Sincroniza a linha com o estado real do post no Zernio (reconciliação on-demand). */
async function syncFromZernio(
  service: ServiceClient,
  apiKey: string,
  row: Json,
): Promise<Json> {
  if (!row.zernio_post_id) return row;

  let result: Json;
  try {
    result = await zernioFetch(apiKey, `/v1/posts/${row.zernio_post_id}`);
  } catch (err) {
    // Post apagado do lado do Zernio (painel/expurgo): sem isto a linha ativa
    // ficaria presa para sempre em scheduled/publishing.
    if (err instanceof ZernioError && err.status === 404) {
      const { data: gone } = await service
        .from('published_posts')
        .update({
          status: 'cancelled',
          error: 'Post não existe mais no Zernio (apagado fora da Automação de Redes Sociais).',
        })
        .eq('id', row.id as string)
        .select()
        .single();
      return (gone ?? row) as Json;
    }
    throw err;
  }
  const post = (result.post ?? result) as Json;
  const status = toPublishStatus(post.status as string | undefined);
  const { publishedUrl, error } = extractPlatformResult(post);
  // Linha cancelada ou publicada não regride pela conferência.
  if (!syncMayOverwrite(row.status, status)) return row;

  const patch: Json = { status, raw: post };
  if (publishedUrl) patch.public_url = publishedUrl;
  if (error) patch.error = error;
  if (status === 'published') {
    patch.published_at = (post.publishedAt as string | undefined) ?? new Date().toISOString();
  }

  // O filtro repete a regra no banco: um cancelamento entre a leitura e o update vence.
  let update = service
    .from('published_posts')
    .update(patch)
    .eq('id', row.id as string)
    .neq('status', 'cancelled');
  if (status !== 'published') update = update.neq('status', 'published');
  const { data: updated } = await update.select().maybeSingle();

  if (updated && status === 'published') {
    // Nunca ressuscitar peça arquivada/rejeitada — só a aprovada promove (como o webhook).
    await service
      .from('content_pieces')
      .update({ status: 'published' })
      .eq('id', row.piece_id as string)
      .in('status', ['approved', 'published']);
  }
  return (updated ?? row) as Json;
}

async function handleGetStatus(
  service: ServiceClient,
  apiKey: string,
  body: Json,
): Promise<Response> {
  const pieceId = body.piece_id;
  if (typeof pieceId !== 'string' || !pieceId) {
    return errorResponse(400, 'invalid_input', 'piece_id é obrigatório.');
  }
  const { data: latest } = await service
    .from('published_posts')
    .select('*')
    .eq('piece_id', pieceId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!latest) return jsonResponse({ published_post: null });

  // Estados terminais não precisam de chamada; não-terminais reconciliam 1x.
  const terminal = ['published', 'cancelled'];
  const row = latest as Json;
  if (terminal.includes(row.status as string) || !row.zernio_post_id) {
    return jsonResponse({ published_post: row });
  }
  return jsonResponse({ published_post: await syncFromZernio(service, apiKey, row) });
}

async function handleRetry(
  service: ServiceClient,
  apiKey: string,
  body: Json,
): Promise<Response> {
  const { row, response } = await loadPublishedPost(service, body.published_post_id);
  if (response) return response;
  const r = row as Json;

  if (r.status !== 'failed' && r.status !== 'partial') {
    return errorResponse(409, 'not_retryable', 'Só publicações com falha podem ser retentadas.');
  }
  if (!r.zernio_post_id) {
    return errorResponse(
      409,
      'retry_via_publish',
      'Esta tentativa falhou antes de chegar ao Zernio — use "Publicar" de novo na peça.',
    );
  }

  await zernioFetch(apiKey, `/v1/posts/${r.zernio_post_id}/retry`, { method: 'POST' });
  const { data: updated } = await service
    .from('published_posts')
    .update({ status: 'publishing', error: null })
    .eq('id', r.id as string)
    .select()
    .single();
  return jsonResponse({ published_post: updated ?? r });
}

async function handleUpdateSchedule(
  service: ServiceClient,
  apiKey: string,
  body: Json,
): Promise<Response> {
  const { row, response } = await loadPublishedPost(service, body.published_post_id);
  if (response) return response;
  const r = row as Json;

  const scheduledFor = body.scheduled_for;
  if (typeof scheduledFor !== 'string' || Number.isNaN(Date.parse(scheduledFor))) {
    return errorResponse(400, 'invalid_input', 'scheduled_for inválido (ISO 8601).');
  }
  if (Date.parse(scheduledFor) <= Date.now()) {
    return errorResponse(400, 'schedule_in_past', 'O horário agendado já passou — atualize o agendamento.');
  }
  if (r.status !== 'scheduled') {
    return errorResponse(409, 'not_scheduled', 'Só publicações agendadas podem ser reagendadas.');
  }

  const settings = await getZernioSettings(service);
  const timezone = typeof settings.timezone === 'string' ? settings.timezone : 'America/Sao_Paulo';

  // Zernio primeiro; só então o espelho local (mutation tudo-ou-nada — docs/10).
  await zernioFetch(apiKey, `/v1/posts/${r.zernio_post_id}`, {
    method: 'PUT',
    body: { scheduledFor, timezone },
  });

  const { data: updated } = await service
    .from('published_posts')
    .update({ scheduled_for: scheduledFor })
    .eq('id', r.id as string)
    .select()
    .single();
  return jsonResponse({ published_post: updated ?? r });
}

async function handleCancel(
  service: ServiceClient,
  apiKey: string,
  body: Json,
): Promise<Response> {
  const { row, response } = await loadPublishedPost(service, body.published_post_id);
  if (response) return response;
  const r = row as Json;

  if (r.status !== 'scheduled' && r.status !== 'pending') {
    return errorResponse(409, 'not_cancellable', 'Só agendamentos pendentes podem ser cancelados.');
  }
  // 'pending' sem post e recente: o publish ainda envia as artes e criaria o post
  // no Zernio com a linha já 'cancelled'. Só a linha vencida (função caiu) cancela.
  if (pieceCancelBlocked(r)) {
    return errorResponse(409, 'publish_in_flight', 'O envio ainda está em andamento. Espere terminar para cancelar.');
  }

  if (r.zernio_post_id) {
    // DELETE remove o post agendado do Zernio (spec /v1/posts/{postId}).
    // 404 = já não existe lá → cancelar localmente é o resultado desejado.
    try {
      await zernioFetch(apiKey, `/v1/posts/${r.zernio_post_id}`, { method: 'DELETE' });
    } catch (err) {
      if (!(err instanceof ZernioError && err.status === 404)) throw err;
    }
  }

  let cancel = service
    .from('published_posts')
    .update({ status: 'cancelled' })
    .eq('id', r.id as string);
  if (r.zernio_post_id) {
    // o post já saiu do Zernio: cancela mesmo que um webhook tenha mudado o status no meio
    // (só não regride uma linha que chegou a publicar)
    cancel = cancel.neq('status', 'published');
  } else {
    cancel = cancel.eq('status', r.status as string);
    // Linha vencida: se um novo envio a renovou ou ganhou post nesse meio-tempo, não cancela.
    cancel = cancel.is('zernio_post_id', null).eq('updated_at', r.updated_at as string);
  }
  const { data: updated } = await cancel.select().maybeSingle();
  if (!updated && !r.zernio_post_id) {
    return errorResponse(409, 'publish_in_flight', 'O envio ainda está em andamento. Espere terminar para cancelar.');
  }
  if (!updated) {
    return errorResponse(409, 'not_cancellable', 'Esta publicação já foi ao ar e não pode mais ser cancelada.');
  }
  return jsonResponse({ published_post: updated });
}

// ── Action: analytics (passthrough com allowlist) ────────────────────────────

async function handleAnalytics(apiKey: string, body: Json): Promise<Response> {
  const report = body.report;
  if (report === LINKEDIN_AGGREGATE_REPORT) return await handleLinkedinAggregate(apiKey, body);
  if (typeof report !== 'string' || !(report in ANALYTICS_ROUTES)) {
    return errorResponse(
      400,
      'invalid_input',
      `Relatório fora da allowlist. Aceitos: ${[...Object.keys(ANALYTICS_ROUTES), LINKEDIN_AGGREGATE_REPORT].join(', ')}.`,
    );
  }

  // Parâmetros aceitos e filtro em parametros.ts (metricType, breakdown, período…).
  const query = queryDosParametros(body.params);

  const result = await zernioFetch(apiKey, ANALYTICS_ROUTES[report], { query });
  return jsonResponse(result);
}

/**
 * Perfil pessoal do LinkedIn inteiro (linkedin-aggregate.ts). Falta de permissão, plano
 * ou pagamento e conta que não é perfil pessoal voltam 200 com `{ blocked, motivo }`: a
 * tela mostra o que falta (ou fica com a leitura de sempre), não um erro genérico. Os
 * outros erros seguem para o catch de atender().
 */
async function handleLinkedinAggregate(apiKey: string, body: Json): Promise<Response> {
  return await atenderPerfilDoLinkedin(apiKey, body.params);
}
