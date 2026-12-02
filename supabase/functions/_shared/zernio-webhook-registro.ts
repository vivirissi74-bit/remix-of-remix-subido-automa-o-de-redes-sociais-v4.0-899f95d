// Registro do aviso de publicação (webhook) no Zernio, separado do zernio-proxy
// para ter teste: é a parte que quebra quando a chave é trocada pela de OUTRA
// conta. O id guardado em app_settings.zernio é da conta antiga; a nova não o
// enxerga.

import { ZernioError } from './zernio.ts';
import { accountIdOf, accountRows } from './zernio-accounts.ts';

type Json = Record<string, unknown>;

/** Mesmo formato do zernioFetch, já com a chave aplicada. */
export type ZernioCall = (
  path: string,
  options?: { method?: 'GET' | 'POST' | 'PUT'; body?: unknown; query?: Record<string, string> },
) => Promise<Json>;

export interface WebhookPayload {
  name: string;
  url: string;
  secret: string;
  events: readonly string[];
}

const PATH = '/v1/webhooks/settings';

/**
 * O PUT no id guardado falhou porque o registro não é desta conta (ou sumiu)?
 *
 * Visto na instância de teste (13/11/2026): com a chave de outra conta o Zernio
 * responde 400, não 404. 403 e 404 entram pelo mesmo motivo (registro alheio ou
 * apagado no painel). Um 400 de dado inválido cai aqui também, e não faz mal: o
 * POST seguinte leva o mesmo dado, falha igual e o erro chega à tela. 401, 402,
 * 429 e 5xx NÃO entram: são da chave, do plano ou do Zernio, e criar outro
 * registro não resolveria.
 */
export function registroNaoEDestaConta(err: unknown): boolean {
  return err instanceof ZernioError && [400, 403, 404].includes(err.status);
}

function idDe(row: Json | null | undefined): string | null {
  const id = row?._id ?? row?.id;
  return typeof id === 'string' && id ? id : null;
}

/**
 * Registros que esta conta já tem apontando para o nosso endereço (melhor
 * esforço). Evita empilhar registros repetidos quando a pessoa volta para uma
 * conta que já usou. Qualquer falha ou formato inesperado → lista vazia.
 */
async function registrosDoEndereco(call: ZernioCall, url: string): Promise<string[]> {
  try {
    const listed = (await call(PATH)) as unknown;
    const o = (listed ?? {}) as Json;
    const rows = (Array.isArray(listed)
      ? listed
      : Array.isArray(o.webhooks)
        ? o.webhooks
        : Array.isArray(o.data)
          ? o.data
          : []) as (Json | null)[];
    const ids = rows.filter((w) => w && w.url === url).map((w) => idDe(w)).filter((id): id is string => !!id);
    return [...new Set(ids)];
  } catch (_err) {
    return [];
  }
}

export interface RegistroWebhook {
  webhookId: string;
  /** O id guardado foi recusado: a chave é de outra conta (ou o registro sumiu). */
  trocouDeRegistro: boolean;
}

// Erros que saíram DEPOIS de o id guardado ser recusado: quem chama zera o id
// guardado, para a tela voltar a oferecer "Ativar" em vez de dar o aviso por ligado.
const aposRecusa = new WeakSet<object>();

/** O id guardado foi recusado como "não é desta conta" e o resto também falhou? */
export function guardadoFoiRecusado(err: unknown): boolean {
  return typeof err === 'object' && err !== null && aposRecusa.has(err);
}

/**
 * Atualiza o registro guardado; se ele não é desta conta, reaproveita o que a
 * conta já tem para o nosso endereço ou cria um novo. Todo registro da conta com
 * o nosso endereço recebe o mesmo segredo: um repetido com segredo velho mandaria
 * avisos que o app recusa. Lança o erro do Zernio quando nada deu 2xx — quem
 * chama só mexe no Vault depois do retorno.
 */
export async function registrarWebhook(
  call: ZernioCall,
  guardado: string | null,
  payload: WebhookPayload,
): Promise<RegistroWebhook> {
  let trocouDeRegistro = false;
  let webhookId: string | null = null;
  if (guardado) {
    try {
      await call(PATH, { method: 'PUT', body: { id: guardado, ...payload } });
      webhookId = guardado;
    } catch (err) {
      if (!registroNaoEDestaConta(err)) throw err;
      trocouDeRegistro = true;
    }
  }

  try {
    // os demais registros da conta com o nosso endereço: todos atualizados
    for (const id of await registrosDoEndereco(call, payload.url)) {
      if (id === guardado) continue;
      try {
        await call(PATH, { method: 'PUT', body: { id, ...payload } });
        webhookId ??= id;
      } catch (err) {
        // já há um registro bom: o repetido que não atualizou não derruba o aviso
        if (webhookId || registroNaoEDestaConta(err)) continue;
        throw err;
      }
    }
    if (webhookId) return { webhookId, trocouDeRegistro };

    const created = ((await call(PATH, { method: 'POST', body: payload })) ?? {}) as Json;
    const criado = idDe((created.webhook ?? created) as Json)
      // 2xx sem id na resposta: vale se a lista já mostra o registro
      ?? (await registrosDoEndereco(call, payload.url))[0]
      ?? null;
    if (!criado) {
      throw new ZernioError(
        502,
        'webhook_sem_id',
        'O Zernio não confirmou o aviso de publicação. Tente de novo em instantes.',
      );
    }
    return { webhookId: criado, trocouDeRegistro };
  } catch (err) {
    if (trocouDeRegistro && typeof err === 'object' && err !== null) aposRecusa.add(err);
    throw err;
  }
}

// ── Limpeza do que ficou preso à conta antiga ────────────────────────────────

/**
 * Ids de conta que a chave atual enxerga, em listagem ESTRITA: qualquer lista
 * que falhe lança, e quem chama desiste da limpeza. (A lista da tela engole
 * erro nas sublistas; usada aqui, uma falha passageira apagaria mapeamento bom.)
 */
export async function contasVisiveisEstrito(call: ZernioCall, profileId: string | null): Promise<Set<string>> {
  const queries: Record<string, string>[] = [{}, { includeOverLimit: 'true' }];
  if (profileId) queries.push({ profileId }, { profileId, includeOverLimit: 'true' });
  const listas = await Promise.all(queries.map((query) => call('/v1/accounts', { query })));
  const ids = listas.flatMap((l) => accountRows(l)).map((a) => accountIdOf(a)).filter(Boolean);
  return new Set(ids);
}

/** `zernio_account_formats` só com as contas visíveis; null = nada a mudar. */
export function formatosSemContaAntiga(mapa: Json, visiveis: Set<string>): Json | null {
  const entries = Object.entries(mapa);
  const ficam = entries.filter(([id]) => visiveis.has(id));
  return ficam.length === entries.length ? null : Object.fromEntries(ficam);
}

/** `channels.config` sem o `zernio_account_id` de conta que sumiu; null = nada a mudar. */
export function configSemContaAntiga(config: unknown, visiveis: Set<string>): Json | null {
  const c = (config ?? {}) as Json;
  const id = c.zernio_account_id;
  if (typeof id !== 'string' || !id || visiveis.has(id)) return null;
  const { zernio_account_id: _fora, ...resto } = c;
  return resto;
}
