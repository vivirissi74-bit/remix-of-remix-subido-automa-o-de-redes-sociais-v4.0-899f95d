// _shared/reference-review.ts — revisão da planta de UM slide de modelo de
// referência: a IA vê o original e o original com a planta desenhada por cima
// (reference-overlay.ts), mais o que a conferência por pixels achou
// (reference-check.ts), e devolve o slide corrigido. A correção só fica se a
// nota de fidelidade não cair. Usado pela edge function `reference-review`.

import { visionJson, type ChatUsage } from './llm.ts';
import { svgParaPng } from './claude-arte.ts';
import { checkSlide, type SlideCheck } from './reference-check.ts';
import { toBase64, type PreparedSlide } from './reference-images.ts';
import { planOverlaySvg } from './reference-overlay.ts';
import {
  applyMeasuredColors,
  cleanChanges,
  fixContrast,
  improveInstructions,
  improveRequest,
  normalizeSlide,
  REVIEW_SCHEMA,
  reviewInstructions,
  reviewRequest,
  keepUnderlines,
  tidyPlan,
  type PlanSlide,
} from './reference-plan.ts';
import { INCLUSO_TEXTO } from './modelos-inclusos.ts';
import { improvedPlan } from './reference-slot.ts';
import { applyMeasuredType, calibrateUnmeasured } from './reference-type.ts';

// o nome vigente do que já atendia a leitura (ver _shared/modelos-inclusos.ts)
const VISION_MODEL = INCLUSO_TEXTO;
/** Largura do desenho da planta mandado à IA. */
const OVERLAY_WIDTH = 540;

type Raw = Record<string, unknown>;

/**
 * A planta de um slide como ficará (validada, arrumada, com cores medidas) e a
 * nota dela. `raw` é sempre resposta da IA: papel "imagem" e campo `imagem` que
 * vierem nela não valem (origem "ia" em normalizeSlide).
 */
export function evaluate(
  raw: Raw,
  slide: PreparedSlide,
  index: number,
  total: number,
  /** quanto a IA errou o tamanho da letra neste post (VisualModel.tipografia.fator) */
  fator = 1,
): { plan: PlanSlide; check: SlideCheck } | null {
  try {
    const colored = applyMeasuredColors(normalizeSlide(raw, index, total, [], { origem: 'ia' }), slide.pixels);
    // a tipografia é medida na imagem; o que não der para medir leva o fator do post
    // cor de letra que não se lê sobre o fundo é medida de novo na caixa acertada, ou sai
    const plan = fixContrast(calibrateUnmeasured(slide.fine ? applyMeasuredType(colored, slide.fine, slide.pixels).slide : colored, fator), slide.pixels);
    return { plan, check: checkSlide(tidyPlan(plan), slide.pixels) };
  } catch {
    return null;
  }
}

export interface Reviewed {
  raw: Raw;
  /** erros que a revisão apontou, em todas as voltas */
  problemas: string[];
  /** a correção foi aceita (a nota não caiu) */
  corrigido: boolean;
  /** a revisão não rodou (tempo, erro) */
  pulada: boolean;
  /** a planta final do slide (validada, com cores medidas) e a nota dela */
  plan?: PlanSlide;
  check?: SlideCheck;
}


/**
 * Revisão de um slide: a IA vê o original e o original com a planta desenhada
 * por cima, mais o que a conferência por pixels achou, e devolve o slide
 * corrigido. A correção só fica se a nota não cair. No máximo duas voltas.
 */
export async function reviewSlide(
  raw: Raw,
  slide: PreparedSlide,
  index: number,
  total: number,
  usage: ChatUsage,
): Promise<Reviewed> {
  const result: Reviewed = { raw, problemas: [], corrigido: false, pulada: false };
  let current = evaluate(raw, slide, index, total);
  if (!current) return { ...result, pulada: true };
  result.plan = current.plan;
  result.check = current.check;
  // uma volta só: cada volta desenha a planta e chama a IA, e o processamento é limitado
  for (let round = 1; round <= 1; round++) {
    try {
      const overlay = planOverlaySvg(current.plan, slide.width, slide.height, toBase64(slide.jpeg));
      const findings = current.check.achados.map((a) =>
        a.area ? `${a.mensagem} (área x ${a.area.x}%, y ${a.area.y}%, ${a.area.l}% × ${a.area.a}%)` : `${a.mensagem} (${a.bloco})`,
      );
      const answer = await visionJson({
        model: VISION_MODEL,
        system: reviewInstructions(),
        parts: [
          { type: 'text', text: reviewRequest(current.plan, overlay.legenda, findings) },
          { type: 'image', media_type: 'image/jpeg', data: toBase64(slide.jpeg) },
          { type: 'image', media_type: 'image/png', data: toBase64(await svgParaPng(overlay.svg, OVERLAY_WIDTH)) },
        ],
        schema: REVIEW_SCHEMA as unknown as Record<string, unknown>,
      });
      usage.input_tokens += answer.usage.input_tokens;
      usage.output_tokens += answer.usage.output_tokens;
      const parsed = JSON.parse(answer.text) as { problemas?: unknown; slide?: unknown };
      const problemas = (Array.isArray(parsed.problemas) ? parsed.problemas : [])
        .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        .map((p) => p.trim().slice(0, 200))
        .slice(0, 8);
      if (!problemas.length) break;
      result.problemas.push(...problemas);
      const fixedRaw = parsed.slide && typeof parsed.slide === 'object' ? (parsed.slide as Raw) : null;
      const fixed = fixedRaw ? evaluate(fixedRaw, slide, index, total) : null;
      if (!fixed || fixed.check.nota < current.check.nota) {
        console.info(`[reference-review] slide ${index + 1}: correção recusada (nota ${fixed?.check.nota ?? '—'} < ${current.check.nota})`);
        break;
      }
      fixed.plan = keepUnderlines(current.plan, fixed.plan);
      result.raw = fixedRaw!;
      result.corrigido = true;
      current = fixed;
      result.plan = fixed.plan;
      result.check = fixed.check;
    } catch (err) {
      console.warn(`[reference-review] revisão do slide ${index + 1} falhou:`, err instanceof Error ? err.message : err);
      if (round === 1) result.pulada = true;
      break;
    }
  }
  return result;
}


export interface Improved {
  /** a planta nova do slide (validada, com cores medidas e os lugares de imagem de antes) */
  plan: PlanSlide;
  check: SlideCheck;
  /** o que a IA disse que mudou, em frases curtas */
  mudancas: string[];
}

/**
 * "Melhorar este slide": a pessoa escreve o que ajustar e a IA inclusa devolve a
 * planta do slide corrigida, olhando o original e a planta atual desenhada por
 * cima. O pedido vai como dado (improveRequest) e só alcança a planta deste
 * slide. Diferente da revisão automática, a nota de fidelidade não barra a
 * mudança: quem pediu foi a pessoa ("tira essa seta" baixa a nota e está certo).
 * As imagens que ela já pôs nos lugares de imagem ficam onde o lugar continua;
 * lugar que a IA tirou a pedido sai com a imagem (o desfazer traz de volta).
 * null = a IA não mudou nada ou devolveu um slide que não serve. Não grava nada.
 */
export async function improveSlide(
  current: PlanSlide,
  slide: PreparedSlide,
  index: number,
  total: number,
  pedido: string,
  usage: ChatUsage,
): Promise<Improved | null> {
  const overlay = planOverlaySvg(current, slide.width, slide.height, toBase64(slide.jpeg));
  const answer = await visionJson({
    model: VISION_MODEL,
    system: improveInstructions(),
    parts: [
      { type: 'text', text: improveRequest(current, overlay.legenda, pedido) },
      { type: 'image', media_type: 'image/jpeg', data: toBase64(slide.jpeg) },
      { type: 'image', media_type: 'image/png', data: toBase64(await svgParaPng(overlay.svg, OVERLAY_WIDTH)) },
    ],
    schema: REVIEW_SCHEMA as unknown as Record<string, unknown>,
  });
  usage.input_tokens += answer.usage.input_tokens;
  usage.output_tokens += answer.usage.output_tokens;
  const parsed = JSON.parse(answer.text) as { problemas?: unknown; slide?: unknown };
  // vai para a tela: só frases curtas, sem marcação
  const mudancas = cleanChanges(parsed.problemas);
  const raw = parsed.slide && typeof parsed.slide === 'object' ? (parsed.slide as Raw) : null;
  // Sem o fator do post: a IA parte da planta guardada, que já está corrigida;
  // aplicar de novo aumentava o texto sobre foto a cada melhoria.
  const fixed = raw ? evaluate(raw, slide, index, total) : null;
  if (!fixed || !mudancas.length) return null;
  const plan = improvedPlan(current, fixed.plan);
  if (!plan) return null;
  return { plan, check: checkSlide(tidyPlan(plan), slide.pixels), mudancas };
}
