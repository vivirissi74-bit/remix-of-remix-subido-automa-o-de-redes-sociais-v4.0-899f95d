// _shared/assistant-tools.ts — ferramentas de LEITURA compartilhadas entre o
// assistente do app (assistant-chat) e o conector MCP (mcp-server).
//
// Tudo aqui é somente leitura. O cliente passado decide o alcance: o
// assistente usa o client DO USUÁRIO (RLS vale), o MCP usa service role.
// Nenhuma ferramenta aprova, agenda ou publica — isso continua na interface.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { hybridSearch } from './retrieval.ts';
import { zernioFetch } from './zernio.ts';
import { accountIdOf, accountRows } from './zernio-accounts.ts';
import { lerFormatosDasContas } from './formatos-das-contas.ts';

export type Client = SupabaseClient;

// ── marca_ler ────────────────────────────────────────────────────────────────

/**
 * App neutro (F1 de docs/plano-multicontas.md, 22/11/2026): o app não usa marca. A
 * ferramenta fica (o Claude da pessoa e o assistente ainda podem chamá-la) e responde
 * sempre a mesma frase, sem ler persona, bandeira, regras nem identidade visual.
 */
export const MARCA_NEUTRA =
  'Este app não usa marca: escreva pelo pedido da pessoa e pelo modelo de referência escolhido. ' +
  'Fatos e números vêm do pedido ou de fonte citada. Valem as regras do produto: ' +
  'não inventar número, fonte nem citação; hashtags só no campo próprio, até 3; emoji só se o pedido pedir.';

export function lerMarca(_client?: Client): Promise<Record<string, unknown>> {
  return Promise.resolve({ marca: null, aviso: MARCA_NEUTRA });
}

// ── contas conectadas (Zernio) ───────────────────────────────────────────────

export interface ContaConectada {
  rede: string;
  nome: string;
  usuario: string | null;
}

/**
 * As contas conectadas no Zernio (rede, nome e @), para o conector e o assistente.
 * Melhor esforço: sem chave ou com o Zernio fora, lista vazia. `service` lê o Vault.
 */
const CONTAS_PRAZO_MS = 4_000;

export async function contasConectadas(service: Client): Promise<ContaConectada[]> {
  // o Zernio travado não pode prender o conector nem o assistente
  let prazo: ReturnType<typeof setTimeout> | undefined;
  const estourou = new Promise<ContaConectada[]>((resolve) => {
    prazo = setTimeout(() => resolve([]), CONTAS_PRAZO_MS);
  });
  try {
    return await Promise.race([lerContas(service), estourou]);
  } finally {
    clearTimeout(prazo);
  }
}

async function lerContas(service: Client): Promise<ContaConectada[]> {
  try {
    const { data: chave } = await service.rpc('get_vault_secret', { _name: 'ZERNIO_API_KEY' });
    if (typeof chave !== 'string' || !chave) return [];
    const { data: ajustes } = await service.from('app_settings').select('value').eq('key', 'zernio').maybeSingle();
    const profileId = (ajustes as { value?: { profile_id?: unknown } } | null)?.value?.profile_id;
    const listas = await Promise.all([
      zernioFetch(chave, '/v1/accounts').then(accountRows),
      typeof profileId === 'string' && profileId
        ? zernioFetch(chave, '/v1/accounts', { query: { profileId } }).then(accountRows).catch(() => [])
        : Promise.resolve([]),
    ]);
    const vistas = new Set<string>();
    const contas: ContaConectada[] = [];
    for (const a of listas.flat()) {
      const id = accountIdOf(a);
      const rede = String(a.platform ?? '');
      if (!id || !rede || vistas.has(id)) continue;
      vistas.add(id);
      const usuario = typeof a.username === 'string' && a.username ? a.username : null;
      contas.push({ rede, nome: String(a.name ?? a.displayName ?? usuario ?? ''), usuario });
    }
    return contas;
  } catch {
    return [];
  }
}

/**
 * O acervo (Contexto) saiu (decisão do Samuel, 23/11/2026). `acervo_buscar` e
 * `acervo_adicionar` ficam no conector e no assistente só para um Claude com a lista
 * antiga não quebrar: respondem esta frase, sem ler nem gravar nada.
 */
export const ACERVO_SAIU =
  'O acervo (Contexto) saiu do app: o contexto vem do pedido da pessoa e do modelo de referência. Para fatos e números, pesquise e cite a fonte.';

// ── acervo_buscar (legado) ────────────────────────────────────────────────────────────

export interface AchadoAcervo {
  id: string;
  titulo: string;
  tipo: string;
  trecho: string;
}

/** Busca híbrida no Contexto da marca (a mesma retrieval da geração). */
export async function buscarAcervo(consulta: string, limite = 8): Promise<AchadoAcervo[]> {
  const q = consulta.trim();
  if (!q) return [];
  const n = Math.min(Math.max(Number(limite) || 8, 1), 20);
  const achados = await hybridSearch(q, undefined, n, { excludeTags: ['pesquisa-web'] });
  return achados.map((a) => ({
    id: a.item_id,
    titulo: a.title,
    tipo: a.kind,
    trecho: a.content.slice(0, 900),
  }));
}

// ── pecas_listar ─────────────────────────────────────────────────────────────

export const PIECE_STATUSES = ['draft', 'approved', 'published', 'rejected', 'archived'] as const;
export type PieceStatus = (typeof PIECE_STATUSES)[number];

export interface PecaResumo {
  id: string;
  canal: string;
  status: string;
  criada_em: string;
  agendada_para: string | null;
  ideia: string | null;
}

export async function listarPecas(
  client: Client,
  opts: { status?: string; limite?: number } = {},
): Promise<PecaResumo[]> {
  const status = (PIECE_STATUSES as readonly string[]).includes(String(opts.status))
    ? (opts.status as PieceStatus)
    : 'draft';
  const limite = Math.min(Math.max(Number(opts.limite) || 10, 1), 50);
  const { data } = await client
    .from('content_pieces')
    .select('id, channel_type, status, created_at, scheduled_at, core_content')
    .eq('status', status)
    .order('created_at', { ascending: false })
    .limit(limite);
  const pecas = (data ?? []) as Array<{
    id: string;
    channel_type: string;
    status: string;
    created_at: string;
    scheduled_at: string | null;
    core_content: { hook?: { written?: string }; idea?: string } | null;
  }>;
  return pecas.map((p) => ({
    id: p.id,
    canal: p.channel_type,
    status: p.status,
    criada_em: p.created_at,
    agendada_para: p.scheduled_at,
    ideia: p.core_content?.hook?.written ?? p.core_content?.idea ?? null,
  }));
}

// ── estado_conta ─────────────────────────────────────────────────────────────

/**
 * Nomes que `store-secret status` consulta — a mesma lista, só para leitura de
 * presença. Tavily e Firecrawl saíram da tela em 24/11/2026: o assistente não os
 * cita como integração, mesmo com a chave antiga ainda salva.
 */
const SECRET_NAMES = [
  'OPENAI_API_KEY',
  'ZERNIO_API_KEY',
  'REPLICATE_API_TOKEN',
  'ELEVEN_API_KEY',
] as const;

/** Nome visível de cada integração, como aparece em Config → Integrações. */
const INTEGRACAO_POR_SEGREDO: Record<(typeof SECRET_NAMES)[number], string> = {
  OPENAI_API_KEY: 'OpenAI',
  ZERNIO_API_KEY: 'Zernio',
  REPLICATE_API_TOKEN: 'Replicate',
  ELEVEN_API_KEY: 'ElevenLabs',
};

export interface EstadoConta {
  onboarding: {
    concluido: boolean;
    minimo_viavel: boolean;
    passo_atual: number | null;
    passos_concluidos: number[];
  } | null;
  /** Contas conectadas no Zernio (app neutro, F1: no lugar da marca). */
  contas_conectadas: ContaConectada[];
  pecas_em_revisao: number;
  pecas_aprovadas_sem_data: number;
  pecas_agendadas: number;
  geracoes_com_falha: Array<{ id: string; criada_em: string; erro: string | null }>;
  geracoes_em_andamento: number;
  /** F5: formatos das contas que publicam (o padrão sem formato marcado); sem conta, o carrossel. */
  voce_publica_em: string[];
  /** F3: criar não depende de canal ligado (o ligado só vale para o "o sistema escolhe"). */
  todo_formato_pode_ser_criado: true;
  integracoes_configuradas: string[];
}

// Builder do PostgREST sem o tipo exato: o client aqui é genérico (sem Database)
// e o encadeamento de filtros muda por chamada.
// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- cliente do Supabase sem tipos gerados no Deno
type Filtro = (q: any) => PromiseLike<{ count: number | null }>;

async function contar(client: Client, tabela: string, filtro: Filtro): Promise<number> {
  const base = client.from(tabela).select('id', { count: 'exact', head: true });
  const { count } = await filtro(base);
  return count ?? 0;
}

/**
 * Fotografia da conta para o assistente orientar o próximo passo.
 * `user` = client do usuário (RLS). `service` = só para a presença de segredos
 * no Vault (nomes, nunca valores) — o schema vault não é exposto ao usuário.
 */
export async function estadoConta(user: Client, service: Client): Promise<EstadoConta> {
  const { data: settings } = await user
    .from('app_settings')
    .select('key, value')
    .in('key', ['onboarding']);
  const porChave = new Map((settings ?? []).map((s: { key: string; value: unknown }) => [s.key, s.value]));

  const onb = porChave.get('onboarding') as Record<string, unknown> | undefined;
  const onboarding = onb
    ? {
        concluido: onb.completed === true,
        minimo_viavel: onb.minimum_viable === true,
        passo_atual: typeof onb.current_step === 'number' ? onb.current_step : null,
        passos_concluidos: Array.isArray(onb.completed_steps)
          ? (onb.completed_steps as unknown[]).filter((n): n is number => typeof n === 'number')
          : [],
      }
    : null;

  const [contas, emRevisao, aprovadasSemData, agendadas, emAndamento] = await Promise.all([
    contasConectadas(service),
    contar(user, 'content_pieces', (q) => q.eq('status', 'draft')),
    contar(user, 'content_pieces', (q) => q.eq('status', 'approved').is('scheduled_at', null)),
    contar(user, 'content_pieces', (q) => q.eq('status', 'approved').not('scheduled_at', 'is', null)),
    contar(user, 'generation_jobs', (q) =>
      q.not('status', 'in', '(done,failed,cancelled,awaiting_review)'),
    ),
  ]);

  const { data: falhas } = await user
    .from('generation_jobs')
    .select('id, created_at, error')
    .eq('status', 'failed')
    .order('created_at', { ascending: false })
    .limit(5);

  // F5: o padrão de formatos vem das contas que publicam (não mais dos canais ligados)
  const voceAqui = await lerFormatosDasContas(service);

  const integracoes: string[] = [];
  for (const name of SECRET_NAMES) {
    const { data, error } = await service.rpc('get_vault_secret', { _name: name });
    if (!error && typeof data === 'string' && data.length > 0) {
      integracoes.push(INTEGRACAO_POR_SEGREDO[name]);
    }
  }

  return {
    onboarding,
    contas_conectadas: contas,
    pecas_em_revisao: emRevisao,
    pecas_aprovadas_sem_data: aprovadasSemData,
    pecas_agendadas: agendadas,
    geracoes_com_falha: ((falhas ?? []) as Array<{ id: string; created_at: string; error: string | null }>).map(
      (f) => ({ id: f.id, criada_em: f.created_at, erro: f.error ? f.error.slice(0, 300) : null }),
    ),
    geracoes_em_andamento: emAndamento,
    // F3 (C5): todo formato pode ser criado; F5: o padrão são os formatos das contas
    voce_publica_em: voceAqui.length ? voceAqui : ['instagram_carousel'],
    todo_formato_pode_ser_criado: true,
    integracoes_configuradas: integracoes,
  };
}
