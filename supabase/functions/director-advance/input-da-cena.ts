// director-advance/input-da-cena.ts — o input de UMA cena imagem → vídeo no Replicate,
// montado do template do catálogo. Um lugar só para o motor (submitReplicateClip e a
// linha do tempo) e para a medição (medir-prompt.ts): a medição manda exatamente o
// que o motor mandaria.
//
// Puro: sem rede e sem banco.

import { fundirParametros } from '../_shared/prompt-de-cena.ts';
import type { Formato } from '../_shared/linha-do-tempo.ts';
import { renderInputTemplate, type VideoModelEntry } from '../_shared/video-catalog.ts';

/** Negativo de quando a ficha do modelo não traz o dela (só vai se o template tiver o campo). */
export const NEGATIVO_FIXO = 'text, letters, logos, watermark, subtitles, deformed hands, extra fingers';

/** O modelo de cena recebe o quadro e as fotos do apresentador juntos (`reference_images`). */
export function acceptsSceneReferences(entry: Pick<VideoModelEntry, 'input_template'>): boolean {
  return JSON.stringify(entry.input_template ?? {}).includes('"reference_images":"{{reference_urls}}"');
}

export interface InputDaCena {
  prompt: string;
  /** da ficha do modelo; null/ausente = o negativo fixo */
  negativo?: string | null;
  /**
   * URL assinada do quadro (na medição mostrada, o caminho no armazenamento).
   * Ausente = cena só do texto: o campo de imagem do template some (nunca vai `''`).
   */
  quadro?: string;
  /** segundos já no valor que o modelo aceita (resolveDuration); null = o campo não vai */
  duracao: number | null;
  resolucao?: string;
  /** fotos do apresentador: só vão nos modelos que aceitam o quadro e as fotos juntos */
  referencias?: string[];
  /** da ficha do modelo, por cima do template (hoje nenhuma ficha traz parâmetro) */
  parametros?: Record<string, unknown>;
  /**
   * Formato do vídeo. Vai em `aspect_ratio` quando o template já tem o campo (o valor
   * fixo do catálogo é trocado) ou quando não há quadro (sem imagem, o padrão dos
   * modelos é horizontal). Com quadro e sem o campo no template, a cena segue a imagem.
   * Ausente = o template como está (o vídeo de cenas de hoje).
   */
  formato?: Formato;
}

/** Template do LTX 2.3 Pro: a tarefa vem fixa no catálogo e só serve com imagem. */
const TAREFA_COM_IMAGEM = 'image_to_video';
const TAREFA_SO_TEXTO = 'text_to_video';

/** Template do catálogo + valores da cena + parâmetros da ficha (sem tocar no que o motor preenche). */
export function inputDaCena(
  entry: Pick<VideoModelEntry, 'input_template'>,
  e: InputDaCena,
): Record<string, unknown> {
  const template = entry.input_template ?? {};
  const quadro = e.quadro || undefined;
  const input = fundirParametros(
    renderInputTemplate(template, {
      prompt: e.prompt,
      negative_prompt: e.negativo ?? NEGATIVO_FIXO,
      keyframe_url: quadro,
      duration_int: e.duracao ?? undefined,
      duration_ms: e.duracao != null ? e.duracao * 1000 : undefined,
      resolution: e.resolucao,
      // só nos modelos que aceitam o quadro E as fotos juntos (Kling 4.0); em quem
      // troca de modo com referência (ex.: HappyHorse vira r2v em 16:9), nunca
      reference_urls: e.referencias?.length && acceptsSceneReferences(entry) ? e.referencias : undefined,
    }),
    e.parametros,
  );
  // depois dos parâmetros da ficha: formato e tarefa são do motor (CAMPOS_DO_MOTOR)
  if (e.formato && (Object.hasOwn(template, 'aspect_ratio') || !quadro)) input.aspect_ratio = e.formato;
  if (!quadro && input.task === TAREFA_COM_IMAGEM) input.task = TAREFA_SO_TEXTO;
  return input;
}
