// _shared/formatos-das-contas.ts — o padrão de formatos vem das contas (F5 de
// docs/plano-multicontas.md e 6.5 de docs/multi-marcas.md, 22/11/2026).
//
// Quando a pessoa não marca formato, o sistema cria nos formatos que as contas
// publicam: a união de `app_settings.zernio_account_formats` das contas listadas
// AGORA no Zernio que publicam (status ok: nem acima do plano, nem pedindo
// reconexão). O mapa cru pode guardar id de conta removida: por isso o filtro.
// Conta nova sem chave no mapa conta com os formatos da rede dela (o mesmo padrão
// que a tela Contas grava). Sem conta (ou sem Zernio, como no remix do zero), o
// chamador usa o carrossel. É padrão, nunca permissão: todo formato se cria.

import { CHANNEL_TYPES, type ChannelType } from './types.ts';
import { soCanaisDePeca } from './canais.ts';
import { formatoSaiNaRede, zernioFetch } from './zernio.ts';
import { accountIdOf, accountRows, mergeAccounts, reconnectMap, statusOf, type AccountStatus } from './zernio-accounts.ts';

type Json = Record<string, unknown>;

// deno-lint-ignore no-explicit-any
type Service = { rpc: (fn: string, args: Record<string, unknown>) => any; from: (t: string) => any };

export interface ContaComEstado {
  accountId: string;
  platform: string;
  status: AccountStatus;
  username?: string | null;
}

/**
 * Tira a conta repetida (o Zernio devolve a mesma conta com ids diferentes quando ela
 * foi autorizada mais de uma vez). Mesma regra do front (`dedupeAccounts`,
 * src/hooks/use-zernio.ts): fica a primeira; sem @, o id distingue. Sem isso o id
 * escondido na tela entrava no padrão como conta nova, com todos os formatos da rede.
 */
export function semContaRepetida<T extends { accountId: string; platform: string; username?: string | null }>(
  contas: readonly T[],
): T[] {
  const vistas = new Set<string>();
  return contas.filter((conta) => {
    const chave = conta.username
      ? `${conta.platform}:${conta.username.toLowerCase()}`
      : `${conta.platform}:${conta.accountId}`;
    if (vistas.has(chave)) return false;
    vistas.add(chave);
    return true;
  });
}

export type MapaDeFormatos = Record<string, { formats?: unknown } | undefined>;

/**
 * Formatos de peça que a rede comporta (sem Reel: vídeo nasce em Vídeos; rede que saiu
 * do app, como X, Threads e Facebook, não tem formato de peça nova). O LinkedIn tem o
 * post e o carrossel, que sai lá como documento PDF (23/11/2026).
 */
export function formatosDaRede(platform: string): ChannelType[] {
  return soCanaisDePeca(CHANNEL_TYPES.filter((tipo) => formatoSaiNaRede(tipo, platform)));
}

/** A união dos formatos das contas que publicam, na ordem do catálogo. Puro. */
export function formatosDoPadrao(contas: readonly ContaComEstado[], mapa: MapaDeFormatos): ChannelType[] {
  const escolhidos = new Set<ChannelType>();
  for (const conta of contas) {
    if (conta.status !== 'ok') continue;
    const marcados = mapa[conta.accountId];
    const lista: unknown[] = marcados
      ? (Array.isArray(marcados.formats) ? marcados.formats : [])
      : formatosDaRede(conta.platform);
    for (const tipo of lista) {
      // só o formato que a rede da conta publica (mapa velho pode trazer lixo)
      if (CHANNEL_TYPES.includes(tipo as ChannelType) && formatoSaiNaRede(tipo as string, conta.platform)) {
        escolhidos.add(tipo as ChannelType);
      }
    }
  }
  // formato de rede que saiu (mapa antigo com x_post) não vira peça nova
  return soCanaisDePeca(CHANNEL_TYPES.filter((tipo) => escolhidos.has(tipo)));
}

const PRAZO_MS = 4_000;

async function listarContas(chave: string, profileId: string | null): Promise<ContaComEstado[]> {
  return semContaRepetida(await listarContasCruas(chave, profileId));
}

async function listarContasCruas(chave: string, profileId: string | null): Promise<ContaComEstado[]> {
  const lista = (query: Record<string, string>) =>
    zernioFetch(chave, '/v1/accounts', { query }).then(accountRows).catch(() => [] as Json[]);
  const dentro = accountRows(await zernioFetch(chave, '/v1/accounts'));
  const [dentroDoPerfil, todas, todasDoPerfil, saude] = await Promise.all([
    profileId ? lista({ profileId }) : Promise.resolve([] as Json[]),
    lista({ includeOverLimit: 'true' }),
    profileId ? lista({ profileId, includeOverLimit: 'true' }) : Promise.resolve([] as Json[]),
    zernioFetch(chave, '/v1/accounts/health').then(reconnectMap).catch(() => new Map<string, boolean>()),
  ]);
  return mergeAccounts([...dentro, ...dentroDoPerfil], [...todas, ...todasDoPerfil])
    .map(({ row, overLimit }) => {
      const accountId = accountIdOf(row);
      const username = typeof row.username === 'string' && row.username ? row.username.replace(/^@+/, '') : null;
      return { accountId, platform: String(row.platform ?? ''), status: statusOf(overLimit, saude.get(accountId)), username };
    })
    .filter((conta) => conta.accountId && conta.platform);
}

/**
 * Os formatos do padrão, lidos agora (Zernio + mapa). Melhor esforço: sem chave,
 * Zernio fora ou demorando mais que o prazo, lista vazia (o chamador usa o carrossel).
 */
export async function lerFormatosDasContas(service: Service): Promise<ChannelType[]> {
  const lido = await lerContasEMapa(service);
  return lido ? formatosDoPadrao(lido.contas, lido.mapa) : [];
}

/**
 * As contas do Zernio agora (sem repetidas, com status e @) e o mapa de formatos.
 * Melhor esforço com prazo: sem chave, Zernio fora ou lento, null.
 */
export async function lerContasEMapa(
  service: Service,
): Promise<{ contas: ContaComEstado[]; mapa: MapaDeFormatos } | null> {
  let prazo: ReturnType<typeof setTimeout> | undefined;
  const estourou = new Promise<null>((resolve) => {
    prazo = setTimeout(() => resolve(null), PRAZO_MS);
  });
  const ler = async () => {
    try {
      const { data: chave } = await service.rpc('get_vault_secret', { _name: 'ZERNIO_API_KEY' });
      if (typeof chave !== 'string' || !chave) return null;
      const { data: ajustes } = await service
        .from('app_settings').select('key, value').in('key', ['zernio', 'zernio_account_formats']);
      const porChave = new Map(((ajustes ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, r.value]));
      const profileId = (porChave.get('zernio') as { profile_id?: unknown } | undefined)?.profile_id;
      const contas = await listarContas(chave, typeof profileId === 'string' && profileId ? profileId : null);
      const mapa = (porChave.get('zernio_account_formats') ?? {}) as MapaDeFormatos;
      return { contas, mapa: mapa && typeof mapa === 'object' ? mapa : {} };
    } catch (err) {
      console.warn('[formatos-das-contas] contas não lidas; vale o carrossel:', err instanceof Error ? err.message : err);
      return null;
    }
  };
  try {
    return await Promise.race([ler(), estourou]);
  } finally {
    clearTimeout(prazo);
  }
}
