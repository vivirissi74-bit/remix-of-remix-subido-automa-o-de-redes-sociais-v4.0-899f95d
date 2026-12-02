// Corrigir uma cena: edição por prompt sobre o clipe pronto (v2v, scene_v2v do
// catálogo). Um caminho só para a edição de cena do vídeo de cenas (editVideo) e
// para a linha do tempo, que guarda o rp_id na versão nova da cena e confere com o
// replicateCheck dela. Quem chama remonta: aqui não entra remontagem.

import { chat } from '../_shared/llm.ts';
import { fichaDe } from '../_shared/fichas-de-video.ts';
import { promptDeEdicao } from '../_shared/prompt-de-cena.ts';
import { cenaTraduzida } from '../_shared/remake.ts';
import {
  createOfficialPrediction, createVersionedPrediction, modeloSaiu, MSG_MODELO_SAIU, type CreateOpts,
} from '../_shared/replicate.ts';
import {
  estimateCostUsd, fitResolution, listActiveModels, missingRequiredInputs, renderInputTemplate, splitModelId,
  type VideoModelEntry,
} from '../_shared/video-catalog.ts';
import type { Service } from '../_shared/hf-mcp.ts';

export interface PedidoDeCorrecao {
  /** clipe a corrigir, no bucket `renders` */
  clipPath: string;
  dur_s: number;
  /** o pedido da pessoa, em português */
  texto: string;
  /** resolução do vídeo (resolucaoDoVideo): a correção sai nela */
  resolucao: string;
  /** modelo pedido; ausente = o primário que cabe, senão o mais barato (pickV2vModel) */
  model_id?: string | null;
  /** tradução já feita (a edição de cena guarda a dela entre ticks) */
  texto_en?: string | null;
  /** chamado quando o fornecedor tirou o modelo do Replicate (o motor desliga no catálogo) */
  aoSairDoCatalogo?: (modelId: string) => Promise<void>;
}

// as contas puras da tela moram em _shared (o video-remake usa sem puxar chat nem Replicate)
export { custoDaCorrecao, modeloDaCorrecao } from '../_shared/correcao-opcoes.ts';
import { modeloDaCorrecao } from '../_shared/correcao-opcoes.ts';

const round = (n: number) => Number(n.toFixed(2));

/** Pedido em português → instrução de edição em inglês; na falha, null (segue cru). */
export async function correcaoEmIngles(pedido: string): Promise<string | null> {
  try {
    const r = await chat({
      role_hint: 'generator',
      // modelo que "pensa" gasta o orçamento antes de responder: com 200 tokens a
      // resposta saía cortada ("Replace the background." para um pedido inteiro
      // de Caribe, roupa e óculos, 07/11)
      max_tokens: 2000,
      messages: [
        {
          role: 'system',
          content:
            'Translate the user request into English as a direct edit instruction for a ' +
            'video-to-video model, in the imperative. Keep EVERY visual detail the user asked for ' +
            '(place, clothing, accessories, objects, colors, lighting, time of day) and describe ' +
            'them concretely. Do not summarize or drop details. Leave out anything about speech, ' +
            'voice or audio. Output only the instruction, no quotes.',
        },
        { role: 'user', content: pedido },
      ],
    });
    return cenaTraduzida(pedido, r.content);
  } catch {
    return null;
  }
}

/** O clipe passa do teto de bytes do modelo (Aleph: 16 MB)? Frase pronta, ou null. */
export async function grandeDemaisParaCorrigir(
  url: string, entry: { limits: { max_bytes?: number }; label?: string | null; model_id: string },
): Promise<string | null> {
  const teto = entry.limits.max_bytes;
  if (!teto) return null;
  try {
    const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10_000) });
    const tamanho = Number(res.headers.get('content-length') ?? '');
    if (!Number.isFinite(tamanho) || tamanho <= teto) return null;
    const mb = (n: number) => Math.round(n / (1024 * 1024));
    return `Esta cena tem ${mb(tamanho)} MB e o ${entry.label ?? entry.model_id} aceita até ${mb(teto)} MB. ` +
      'Use "refaz a cena" em vez de corrigir.';
  } catch {
    return null;
  }
}

/**
 * Envia a correção ao Replicate e devolve a predição, o modelo, o custo estimado e o
 * texto em inglês que foi ao modelo. Não grava nada no job: quem chama guarda o
 * rp_id, soma o custo e confere com o replicateCheck.
 */
export async function enviarCorrecao(
  service: Service, token: string, p: PedidoDeCorrecao,
): Promise<{ rp_id: string; model_id: string; usd: number | null; texto_en: string }> {
  const ativos = await listActiveModels(service);
  const { entry, motivo } = modeloDaCorrecao(ativos, p);
  if (!entry) throw new Error(motivo ?? 'Nenhum modelo de edição para esta cena.');
  const resolution = fitResolution(entry.limits, p.resolucao);
  const { data: signed, error } = await service.storage.from('renders').createSignedUrl(p.clipPath, 21600);
  if (error || !signed?.signedUrl) throw new Error(`O clipe da cena não foi encontrado (${error?.message ?? 'sem link'}).`);
  const grande = await grandeDemaisParaCorrigir(signed.signedUrl, entry);
  if (grande) throw new Error(grande);
  const texto_en = p.texto_en ?? (p.texto ? (await correcaoEmIngles(p.texto)) ?? p.texto : '');
  const input = renderInputTemplate(entry.input_template, {
    // no molde da ficha do modelo de edição (Aleph, Kling, Wan)
    prompt: promptDeEdicao(fichaDe(entry.model_id), texto_en),
    video_url: signed.signedUrl,
    duration_int: Math.ceil(p.dur_s),
    duration_ms: Math.ceil(p.dur_s) * 1000,
    resolution,
  });
  const missing = missingRequiredInputs(entry, input);
  if (missing.length) throw new Error(`O modelo ${entry.model_id} exige ${missing.join(', ')} e o catálogo não preenche.`);
  const { owner, name } = splitModelId(entry.model_id);
  const opts: CreateOpts = {
    input,
    webhookUrl: `${Deno.env.get('SUPABASE_URL') ?? ''}/functions/v1/director-advance?hook=replicate`,
    webhookEvents: ['completed'],
  };
  let id: string;
  try {
    const pred = entry.kind === 'official'
      ? await createOfficialPrediction(token, owner, name, opts)
      : await createVersionedPrediction(token, entry.version_hash as string, opts);
    id = pred.id;
  } catch (err) {
    if (modeloSaiu(err)) {
      await p.aoSairDoCatalogo?.(entry.model_id).catch(() => {});
      throw new Error(MSG_MODELO_SAIU);
    }
    throw err;
  }
  const usd = estimateCostUsd(entry, { duration_s: p.dur_s, resolution });
  return { rp_id: id, model_id: entry.model_id, usd: usd > 0 ? round(usd) : null, texto_en };
}
