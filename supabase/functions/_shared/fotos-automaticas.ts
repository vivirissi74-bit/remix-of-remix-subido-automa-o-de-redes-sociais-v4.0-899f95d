// _shared/fotos-automaticas.ts — toda peça de card nasce pedindo as próprias fotos.
//
// Carrossel sai com as fotos que o texto pediu, stories com foto em toda tela e post com
// uma foto, sem botão. A chamada
// entra em generate-image como conector, então usa a IA inclusa e nunca chave de API.
// A falha aqui não derruba a peça: o botão Gerar fotos continua na tela para tentar de novo.

import { CONECTOR_USUARIO } from './conector-interno.ts';

interface Unidade {
  index: number;
  visual?: string;
  photo_promoted?: boolean;
  image_path?: string;
  /** peça de modelo de referência: só leva foto onde a planta tem bloco de foto */
  blocks?: Record<string, string>;
}

const CAMPO: Record<string, 'slides' | 'frames' | 'card'> = {
  instagram_carousel: 'slides',
  instagram_stories: 'frames',
  instagram_post: 'card',
};

export type AspectoDaFoto = '4:5' | '1:1' | '9:16' | '16:9' | '4:3';

/**
 * Formato em que a foto é exibida no layout editorial, para nunca sair cortada: o miolo
 * e o post têm caixa 16:9; a capa ocupa os 61% de cima do card.
 */
export function aspectoDaFoto(campo: 'slides' | 'frames' | 'card', indice: number): AspectoDaFoto {
  if (campo === 'card' || indice !== 0) return '16:9';
  return campo === 'slides' ? '4:3' : '1:1';
}

/** No carrossel, a capa e onde o texto pediu foto; no stories e no post, tudo que não é gráfico. */
export function unidadesSemFoto(canal: string, adapted: Record<string, unknown>): number[] {
  const campo = CAMPO[canal];
  if (!campo) return [];
  const valor = adapted[campo];
  const unidades = (campo === 'card' ? [valor] : valor) as Unidade[] | undefined;
  if (!Array.isArray(unidades)) return [];
  return unidades
    .filter((u) => u && !u.image_path && (
      campo === 'slides'
        ? u.blocks
          ? u.visual === 'photo'
          : u.index === 0 || u.visual === 'photo' || u.photo_promoted === true
        : u.visual !== 'chart'
    ))
    .map((u) => u.index);
}

/**
 * Lote de fotos que parou: ainda "running" depois do prazo em que o servidor deixa
 * outro lote assumir (claim_slide_images_batch, 10 minutos desde o começo). Acontece
 * quando a função cai no meio (limite de CPU com três lotes ao mesmo tempo, 15/11/2026)
 * e não grava falha: a tela ficava em "Criando fotos (4/6)" para sempre.
 */
export const LOTE_PARADO_MINUTOS = 10;
export const LOTE_PARADO_MS = LOTE_PARADO_MINUTOS * 60_000;

export function loteParado(job: { status?: string; started_at?: string } | null | undefined, agora: number): boolean {
  if (job?.status !== 'running' || !job.started_at) return false;
  const inicio = Date.parse(job.started_at);
  return Number.isFinite(inicio) && agora - inicio > LOTE_PARADO_MS;
}

/**
 * O que fazer com o lote parado (a função caiu sem gravar o fim):
 * - todos os alvos saíram (caiu depois da última foto, por exemplo na arte de fundo
 *   que roda junto): fecha como pronto;
 * - alvo que não saiu e o slide segue com foto (troca de foto, "regerar"): falhou; o
 *   editor do slide oferece pedir de novo, na chave da pessoa. Com alguma troca que
 *   falhou, nada é refeito sozinho (a pessoa vê o que faltou e decide);
 * - alvo que não saiu e o slide segue sem foto (primeira leva): é refeito pela IA
 *   inclusa, como a primeira leva.
 * Lote antigo, sem `alvos`: pela contagem (pronto se done >= total; refaz as que faltam
 * na peça só quando o número bate com o que o lote não fez; senão, falhou).
 */
export function retomadaDoLote(
  job: { alvos?: number[]; feitos?: number[]; done?: number; total?: number },
  semFoto: number[],
): { fim: 'pronto' | 'refazer' | 'falhou'; refazer: number[]; falharam: number[] } {
  const done = job.done ?? 0;
  const total = job.total ?? 0;
  if (!Array.isArray(job.alvos)) {
    if (total > 0 && done >= total) return { fim: 'pronto', refazer: [], falharam: [] };
    if (semFoto.length > 0 && semFoto.length === total - done) return { fim: 'refazer', refazer: semFoto, falharam: [] };
    return { fim: 'falhou', refazer: [], falharam: [] };
  }
  // `feitos` nasce vazio com `alvos` (generate-image); sem ele, só a contagem diz
  const feitos = Array.isArray(job.feitos) ? job.feitos : done >= total ? job.alvos : [];
  const faltaram = job.alvos.filter((i) => !feitos.includes(i));
  if (!faltaram.length) return { fim: 'pronto', refazer: [], falharam: [] };
  const refazer = faltaram.filter((i) => semFoto.includes(i));
  const trocas = faltaram.filter((i) => !semFoto.includes(i));
  if (trocas.length) return { fim: 'falhou', refazer: [], falharam: faltaram };
  return { fim: 'refazer', refazer, falharam: [] };
}

type Cliente = {
  rpc(nome: string, args: Record<string, unknown>): PromiseLike<{ data: unknown }>;
  from(tabela: string): {
    select(colunas: string): {
      eq(coluna: string, valor: string): {
        order(coluna: string, opcoes: { ascending: boolean }): {
          limit(n: number): { maybeSingle(): PromiseLike<{ data: unknown }> };
        };
      };
    };
  };
};

export async function pedirFotos(
  service: Cliente,
  pecaId: string,
  indices: number[],
  buscar: typeof fetch = fetch,
  /** peça de modelo sem slide de foto: pede só a arte de fundo */
  soFundo = false,
  /** a composição do lote (a retomada repete a do lote que parou) */
  composicao: 'inline' | 'background' = 'inline',
): Promise<{ ok: boolean; mensagem?: string }> {
  if (!indices.length && !soFundo) return { ok: true };
  const [{ data: segredo }, { data: admin }] = await Promise.all([
    service.rpc('get_vault_secret', { _name: 'VIDEO_CRON_SECRET' }),
    service.from('user_roles').select('user_id').eq('role', 'admin')
      .order('created_at', { ascending: true }).limit(1).maybeSingle(),
  ]);
  const usuario = (admin as { user_id?: string } | null)?.user_id;
  if (typeof segredo !== 'string' || !segredo || !usuario) {
    return { ok: false, mensagem: 'Conector interno sem configuração.' };
  }
  const chave = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const r = await buscar(`${Deno.env.get('SUPABASE_URL')}/functions/v1/generate-image`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json', authorization: `Bearer ${chave}`, apikey: chave,
      'x-cron-secret': segredo, [CONECTOR_USUARIO]: usuario,
    },
    body: JSON.stringify(
      indices.length
        ? { piece_id: pecaId, scope: 'slides', slide_indexes: indices, composition: composicao }
        : { piece_id: pecaId, scope: 'slides', background_only: true },
    ),
  });
  if (r.ok) {
    await r.body?.cancel();
    return { ok: true };
  }
  const corpo = await r.json().catch(() => ({})) as { error?: { message?: string } };
  return { ok: false, mensagem: corpo.error?.message ?? `generate-image ${r.status}` };
}

/**
 * Pede o desenho em camadas dos slides de uma peça de modelo (ação `camadas` do
 * edit-slide), pelo mesmo caminho interno das fotos. Sem `indices`, todos os slides com
 * planta. Falha aqui não derruba a peça: o slide fica desenhado pela planta.
 */
export async function pedirCamadas(
  service: Cliente,
  pecaId: string,
  indices?: number[],
  buscar: typeof fetch = fetch,
  /** mudança pedida pela pessoa na edição do slide: a IA ajusta o desenho atual */
  pedido?: string,
): Promise<{ ok: boolean; mensagem?: string }> {
  const [{ data: segredo }, { data: admin }] = await Promise.all([
    service.rpc('get_vault_secret', { _name: 'VIDEO_CRON_SECRET' }),
    service.from('user_roles').select('user_id').eq('role', 'admin')
      .order('created_at', { ascending: true }).limit(1).maybeSingle(),
  ]);
  const usuario = (admin as { user_id?: string } | null)?.user_id;
  if (typeof segredo !== 'string' || !segredo || !usuario) {
    return { ok: false, mensagem: 'Conector interno sem configuração.' };
  }
  const chave = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const r = await buscar(`${Deno.env.get('SUPABASE_URL')}/functions/v1/edit-slide`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json', authorization: `Bearer ${chave}`, apikey: chave,
      'x-cron-secret': segredo, [CONECTOR_USUARIO]: usuario,
    },
    body: JSON.stringify({ action: 'camadas', piece_id: pecaId, ...(indices ? { indices } : {}), ...(pedido ? { pedido } : {}) }),
  });
  if (r.ok) {
    await r.body?.cancel();
    return { ok: true };
  }
  const corpo = await r.json().catch(() => ({})) as { error?: { message?: string } };
  return { ok: false, mensagem: corpo.error?.message ?? `edit-slide camadas ${r.status}` };
}
