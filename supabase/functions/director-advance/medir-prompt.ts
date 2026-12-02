// director-advance/medir-prompt.ts — ação admin `medir_prompt`: manda UM input a um
// modelo de cena do catálogo (imagem → vídeo, Replicate) pela chave do cofre e
// devolve o vídeo. É como as medições do plano (docs/video-prompt-por-modelo-plano.md,
// "Medições") rodam sem ninguém digitar chave: prompt de hoje × prompt da ficha,
// referências citadas, cortes com tempo, reescrita automática do Wan 3.
//
// Contrato (POST director-advance, só admin ou o segredo de servidor):
//   pedir:     { acao: 'medir_prompt', model_id, prompt, segundos, imagem_path,
//                referencias_paths?, usar_ficha?, parametros?, so_mostrar? }
//   consultar: { acao: 'medir_prompt', prediction_id }
// Não cria job e não soma em `costs` de job nenhum: o registro fica em
// `renders/medicoes/<prediction_id>.json` (e o vídeo em `.mp4` ao lado).
//
// A parte pura (lerPedido, planejarMedicao, lerConsulta, resumoDoErro) vem primeiro
// e tem teste (medir-prompt_test.ts); a parte que chama rede é medirPrompt.

import { errorResponse, jsonResponse } from '../_shared/cors.ts';
import { fichaDe } from '../_shared/fichas-de-video.ts';
import { fundirParametros } from '../_shared/prompt-de-cena.ts';
import type { Service } from '../_shared/hf-mcp.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import {
  cancelPrediction, createOfficialPrediction, createVersionedPrediction, falhaDoModelo, firstOutputUrl, getPrediction,
  ReplicateError, streamToBucket, type CreateOpts,
} from '../_shared/replicate.ts';
import {
  CatalogError, estimateCostUsd, missingRequiredInputs, resolveDuration, resolveModel, sceneResolution, splitModelId,
  type ModelLimits, type VideoModelEntry,
} from '../_shared/video-catalog.ts';
import { acceptsSceneReferences, inputDaCena } from './input-da-cena.ts';

/** Teto de custo estimado por medição (US$). */
export const TETO_USD = 2;
/** O bucket dos quadros do motor (o mesmo `BUCKET` de index.ts). */
const BUCKET = 'renders';
/** Resolução da medição: a que o motor escolheria com 720p pedido (a mais barata útil). */
const RESOLUCAO_PEDIDA = '720p';
const PROMPT_MAX = 4000;
const MAX_REFERENCIAS = 4;
/** Única chave de `parametros` aceita, e só neste modelo. */
const PARAMETROS_ACEITOS: Record<string, { modelo: string; tipo: 'boolean' }> = {
  enable_prompt_expansion: { modelo: 'alibaba/wan-3', tipo: 'boolean' },
};
const ASSINATURA_S = 21600; // 6 h
const VIDEO_MAX_BYTES = 400 * 1024 * 1024;

// ── parte pura ───────────────────────────────────────────────────────────────

export interface PedidoDeMedicao {
  model_id: string;
  prompt: string;
  segundos: number;
  imagem_path: string;
  referencias_paths: string[];
  usar_ficha: boolean;
  parametros: Record<string, unknown>;
  so_mostrar: boolean;
}

export type Lido<T> = { ok: T } | { recusa: string };

/** Caminho no armazenamento do app: nunca URL, nunca `..`, nunca absoluto. */
export function caminhoValido(v: unknown): v is string {
  return typeof v === 'string' &&
    v.length > 0 && v.length <= 300 &&
    /^[A-Za-z0-9._/-]+$/.test(v) &&
    !v.startsWith('/') &&
    !v.includes('..') &&
    !/http/i.test(v);
}

const MODELO_RE = /^[a-z0-9][a-z0-9._-]{0,60}\/[a-z0-9][a-z0-9._-]{0,80}$/i;

/** O corpo do pedido → pedido validado (formato; o catálogo é conferido em planejarMedicao). */
export function lerPedido(corpo: Record<string, unknown>): Lido<PedidoDeMedicao> {
  const model_id = corpo.model_id;
  if (typeof model_id !== 'string' || !MODELO_RE.test(model_id)) {
    return { recusa: 'model_id: informe o modelo de cena do catálogo (ex.: kwaivgi/kling-v4.0).' };
  }
  const prompt = corpo.prompt;
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > PROMPT_MAX) {
    return { recusa: `prompt: um texto de 1 a ${PROMPT_MAX.toLocaleString('pt-BR')} caracteres.` };
  }
  const segundos = corpo.segundos;
  if (typeof segundos !== 'number' || !Number.isInteger(segundos) || segundos <= 0) {
    return { recusa: 'segundos: um número inteiro de segundos que o modelo aceita.' };
  }
  if (!caminhoValido(corpo.imagem_path)) {
    return {
      recusa: 'imagem_path: o caminho de um arquivo no armazenamento do app (ex.: director/<job>/kf_1.png), ' +
        'sem URL, sem ".." e sem barra no começo.',
    };
  }
  let referencias_paths: string[] = [];
  if (corpo.referencias_paths !== undefined && corpo.referencias_paths !== null) {
    const refs = corpo.referencias_paths;
    if (!Array.isArray(refs) || refs.length > MAX_REFERENCIAS || !refs.every(caminhoValido)) {
      return {
        recusa: `referencias_paths: até ${MAX_REFERENCIAS} caminhos de arquivo no armazenamento do app, ` +
          'sem URL, sem ".." e sem barra no começo.',
      };
    }
    referencias_paths = refs as string[];
  }
  if (corpo.usar_ficha !== undefined && typeof corpo.usar_ficha !== 'boolean') {
    return { recusa: 'usar_ficha: true ou false.' };
  }
  let parametros: Record<string, unknown> = {};
  if (corpo.parametros !== undefined && corpo.parametros !== null) {
    const p = corpo.parametros;
    if (typeof p !== 'object' || Array.isArray(p)) {
      return { recusa: 'parametros: um objeto; só enable_prompt_expansion (true ou false) é aceito.' };
    }
    for (const [chave, valor] of Object.entries(p as Record<string, unknown>)) {
      const regra = PARAMETROS_ACEITOS[chave];
      if (!regra || typeof valor !== regra.tipo) {
        return { recusa: `parametros: "${chave}" não é aceito; só enable_prompt_expansion (true ou false).` };
      }
      if (model_id !== regra.modelo) {
        return { recusa: `parametros: ${chave} só vale para o ${regra.modelo}.` };
      }
    }
    parametros = { ...(p as Record<string, unknown>) };
  }
  return {
    ok: {
      model_id,
      prompt,
      segundos,
      imagem_path: corpo.imagem_path as string,
      referencias_paths,
      usar_ficha: corpo.usar_ficha === true,
      parametros,
      so_mostrar: corpo.so_mostrar === true,
    },
  };
}

/** Durações que o modelo aceita, em português. */
export function duracoesAceitas(limits: ModelLimits): string {
  if (limits.duration_from === 'audio') return 'a duração sai do áudio, sem parâmetro';
  if (Array.isArray(limits.durations) && limits.durations.length) {
    const d = [...limits.durations].sort((a, b) => a - b);
    return d.length === 1 ? `${d[0]} s` : `${d.slice(0, -1).join(', ')} ou ${d[d.length - 1]} s`;
  }
  const min = limits.duration_min ?? 4;
  const max = limits.duration_max ?? limits.max_duration_s ?? 12;
  return `de ${min} a ${max} s (inteiros)`;
}

const usd = (v: number) => `US$ ${v.toFixed(2).replace('.', ',')}`;

export interface PlanoDaMedicao {
  modelo: string;
  segundos: number;
  resolucao: string | undefined;
  custo_usd: number;
  /** o input com os valores dados: caminhos para mostrar e gravar, URLs assinadas para enviar */
  montar(quadro: string, referencias: string[]): Record<string, unknown>;
}

/**
 * Pedido validado + entrada do catálogo (null = não é cena ativa do Replicate) → o
 * plano da medição, ou a recusa. Mesma duração, resolução, preço e input do motor.
 */
export function planejarMedicao(pedido: PedidoDeMedicao, entry: VideoModelEntry | null): Lido<PlanoDaMedicao> {
  if (
    !entry || !entry.active || entry.provider !== 'replicate' || entry.capability !== 'scene_i2v' ||
    entry.model_id !== pedido.model_id
  ) {
    return {
      recusa: `${pedido.model_id} não é um modelo de cena (imagem → vídeo) ativo do Replicate no catálogo.`,
    };
  }
  const nome = entry.label ?? entry.model_id;
  // a duração é parâmetro exato: o motor não pode arredondar o que a medição pediu
  if (resolveDuration(entry.limits, pedido.segundos) !== pedido.segundos) {
    return {
      recusa: `O ${nome} não aceita ${pedido.segundos} s exatos. Aceita: ${duracoesAceitas(entry.limits)}.`,
    };
  }
  if (pedido.referencias_paths.length && !acceptsSceneReferences(entry)) {
    return { recusa: `O ${nome} não recebe fotos de referência junto do quadro: tire referencias_paths.` };
  }
  const resolucao = sceneResolution(entry.limits, RESOLUCAO_PEDIDA);
  const custo = estimateCostUsd(entry, { duration_s: pedido.segundos, resolution: resolucao });
  if (!Number.isFinite(custo) || custo <= 0) {
    return { recusa: `O ${nome} está sem preço cadastrado no catálogo: a medição não roda sem estimativa.` };
  }
  const custo_usd = Number(custo.toFixed(4));
  if (custo_usd > TETO_USD) {
    return {
      recusa: `A medição custaria ${usd(custo_usd)} no ${nome} (${pedido.segundos} s, ${resolucao ?? 'padrão'}), ` +
        `acima do teto de ${usd(TETO_USD)} por medição. Peça menos segundos.`,
    };
  }
  // usar_ficha: o negativo e os parâmetros da ficha; sem ela, o envio de antes
  const ficha = pedido.usar_ficha ? fichaDe(entry.model_id, entry.limits) : null;
  const montar = (quadro: string, referencias: string[]) =>
    fundirParametros(
      inputDaCena(entry, {
        prompt: pedido.prompt,
        negativo: ficha?.negativo ?? null,
        quadro,
        duracao: pedido.segundos,
        resolucao,
        referencias,
        parametros: ficha?.parametros,
      }),
      // por cima de tudo: a lista fechada de lerPedido
      pedido.parametros,
    );
  const faltam = missingRequiredInputs(entry, montar(pedido.imagem_path, pedido.referencias_paths));
  if (faltam.length) {
    return { recusa: `O ${nome} exige ${faltam.join(', ')} e o catálogo não preenche.` };
  }
  return { ok: { modelo: entry.model_id, segundos: pedido.segundos, resolucao, custo_usd, montar } };
}

/** `{ prediction_id }` → consulta; sem o campo, null (é um pedido). */
export function lerConsulta(corpo: Record<string, unknown>): Lido<string> | null {
  if (corpo.prediction_id === undefined) return null;
  const id = corpo.prediction_id;
  if (typeof id !== 'string' || !/^[a-z0-9]{10,40}$/.test(id)) {
    return { recusa: 'prediction_id: o id devolvido pela medição (letras minúsculas e números).' };
  }
  return { ok: id };
}

export const registroDe = (id: string) => `medicoes/${id}.json`;
export const videoDe = (id: string) => `medicoes/${id}.mp4`;

/**
 * O vídeo já guardado desta medição, ou null. Só vale o caminho da própria medição:
 * o registro é um arquivo, e outro caminho escrito nele nunca é assinado.
 */
export function videoGuardado(registro: Record<string, unknown>, id: string): string | null {
  return registro.status === 'succeeded' && registro.video_path === videoDe(id) ? videoDe(id) : null;
}

/** Erro cru do provedor → frase curta, sem token nem cabeçalho. */
export function resumoDoErro(raw: string | null | undefined): string {
  const limpo = String(raw ?? '')
    .replace(/(authorization|bearer|token)\s*[:=]?\s*\S+/gi, '$1 [oculto]')
    .replace(/\br8_[A-Za-z0-9]+/g, '[oculto]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
  return limpo ? `${falhaDoModelo(raw)} Provedor: "${limpo}"` : falhaDoModelo(raw);
}

// ── parte que chama rede ─────────────────────────────────────────────────────


async function gravarRegistro(service: Service, id: string, registro: Record<string, unknown>): Promise<void> {
  const bytes = new TextEncoder().encode(JSON.stringify(registro, null, 2));
  const { error } = await service.storage.from(BUCKET).upload(registroDe(id), bytes, {
    contentType: 'application/json',
    upsert: true,
  });
  if (error) throw new Error(`Não deu para gravar o registro da medição: ${error.message}`);
}

async function lerRegistro(service: Service, id: string): Promise<Record<string, unknown> | null> {
  const { data } = await service.storage.from(BUCKET).download(registroDe(id));
  if (!data) return null;
  try {
    const v = JSON.parse(await data.text());
    return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

async function assinar(service: Service, path: string): Promise<string | null> {
  const { data } = await service.storage.from(BUCKET).createSignedUrl(path, ASSINATURA_S);
  return data?.signedUrl ?? null;
}

/**
 * A ação inteira. `usuario` = quem pediu (null = segredo de servidor: sem cota);
 * `token` = o token do Replicate no cofre (nunca devolvido nem logado).
 */
export async function medirPrompt(
  service: Service,
  corpo: Record<string, unknown>,
  quem: { usuario: string | null; token: () => Promise<string> },
): Promise<Response> {
  const consulta = lerConsulta(corpo);
  if (consulta) {
    if ('recusa' in consulta) return errorResponse(400, 'invalid', consulta.recusa);
    return await consultar(service, consulta.ok, quem.token);
  }

  const lido = lerPedido(corpo);
  if ('recusa' in lido) return errorResponse(400, 'invalid', lido.recusa);
  const pedido = lido.ok;

  let entry: VideoModelEntry | null = null;
  try {
    entry = await resolveModel(service, 'scene_i2v', pedido.model_id);
  } catch (err) {
    if (!(err instanceof CatalogError)) throw err;
  }
  const plano = planejarMedicao(pedido, entry);
  if ('recusa' in plano) return errorResponse(400, 'invalid', plano.recusa);
  const { modelo, custo_usd, montar } = plano.ok;
  const mostrado = montar(pedido.imagem_path, pedido.referencias_paths);
  if (pedido.so_mostrar) return jsonResponse({ input: mostrado, custo_usd, modelo });

  if (quem.usuario) {
    const limitado = await enforceRateLimit(quem.usuario, 'video-scene');
    if (limitado) return limitado;
  }

  // só agora as URLs assinadas: o quadro e as fotos têm de existir no armazenamento
  const quadro = await assinar(service, pedido.imagem_path);
  if (!quadro) return errorResponse(400, 'invalid', `imagem_path: não há arquivo em ${pedido.imagem_path}.`);
  const referencias: string[] = [];
  for (const path of pedido.referencias_paths) {
    const url = await assinar(service, path);
    if (!url) return errorResponse(400, 'invalid', `referencias_paths: não há arquivo em ${path}.`);
    referencias.push(url);
  }

  const token = await quem.token();
  const opts: CreateOpts = {
    input: montar(quadro, referencias),
    // ack `?hook=` da função (o create exige webhook); o resultado é lido na consulta
    webhookUrl: `${Deno.env.get('SUPABASE_URL') ?? ''}/functions/v1/director-advance?hook=replicate`,
    webhookEvents: ['completed'],
  };
  let id: string;
  try {
    const { owner, name } = splitModelId(entry!.model_id);
    const p = entry!.kind === 'official'
      ? await createOfficialPrediction(token, owner, name, opts)
      : await createVersionedPrediction(token, entry!.version_hash as string, opts);
    id = p.id;
  } catch (err) {
    if (err instanceof ReplicateError) return errorResponse(502, 'provider', `Replicate: ${err.message}`);
    throw err;
  }

  try {
    await gravarRegistro(service, id, {
      prediction_id: id,
      model_id: modelo,
      prompt: pedido.prompt,
      segundos: pedido.segundos,
      resolucao: plano.ok.resolucao ?? null,
      usar_ficha: pedido.usar_ficha,
      input: mostrado,
      custo_usd,
      criado_em: new Date().toISOString(),
      pedido_por: quem.usuario ?? 'servidor',
      status: 'starting',
    });
  } catch (err) {
    // sem o registro a consulta não acharia a medição: cancela para não pagar no escuro
    await cancelPrediction(token, id).catch(() => {});
    return errorResponse(500, 'internal', `${err instanceof Error ? err.message : String(err)} A geração foi cancelada.`);
  }
  return jsonResponse({ prediction_id: id, custo_usd, input: mostrado });
}

async function consultar(service: Service, id: string, token: () => Promise<string>): Promise<Response> {
  const registro = await lerRegistro(service, id);
  if (!registro) {
    return errorResponse(404, 'not_found', 'Medição não encontrada: só se consulta o que foi pedido por medir_prompt.');
  }
  // o vídeo já foi guardado: não baixa de novo
  const guardado = videoGuardado(registro, id);
  if (guardado) {
    const video_url = await assinar(service, guardado);
    if (video_url) return jsonResponse({ status: 'succeeded', video_url, video_path: guardado });
  }
  let p;
  try {
    p = await getPrediction(await token(), id);
  } catch (err) {
    if (err instanceof ReplicateError) return errorResponse(502, 'provider', `Replicate: ${err.message}`);
    throw err;
  }
  if (p.status === 'succeeded') {
    const url = firstOutputUrl(p.output);
    if (!url) return jsonResponse({ status: 'failed', erro: 'O modelo terminou sem arquivo de vídeo.' });
    try {
      await streamToBucket(service, url, BUCKET, videoDe(id), 'video/mp4', VIDEO_MAX_BYTES);
    } catch (err) {
      if (err instanceof ReplicateError) return errorResponse(502, 'provider', err.message);
      throw err;
    }
    const predict_time = typeof p.metrics?.predict_time === 'number' ? p.metrics.predict_time : undefined;
    await gravarRegistro(service, id, {
      ...registro,
      status: 'succeeded',
      ...(predict_time !== undefined ? { predict_time } : {}),
      video_path: videoDe(id),
      concluido_em: new Date().toISOString(),
    });
    const video_url = await assinar(service, videoDe(id));
    return jsonResponse({ status: 'succeeded', video_url, video_path: videoDe(id) });
  }
  if (p.status === 'failed' || p.status === 'canceled' || p.status === 'aborted') {
    const erro = resumoDoErro(p.error ?? p.status);
    await gravarRegistro(service, id, { ...registro, status: p.status, erro }).catch(() => {});
    return jsonResponse({ status: p.status, erro });
  }
  return jsonResponse({ status: p.status });
}
