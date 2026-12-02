// _shared/director-core.ts — nucleo do planejamento do agente-diretor.
// Consumido por director-plan (chamada manual/worker) e director-advance (cron edge).
// Craft: docs/12-direcao-de-cena.md + docs/13-arquitetura-agentes-video.md (validado na PoC).

import { chat, LlmError } from './llm.ts';
import { faixaIdealDe, fichaDe } from './fichas-de-video.ts';
import { tetoDoTextoNoEnvio } from './prompt-de-cena.ts';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

// Regras que saíram do roteirista (17/11/2026, decisão 9 do plano do prompt por modelo: apagar
// regra, não somar contrarregra): pessoas ao fundo em todo shot (um figurante tomou o lugar do
// elenco no teste de 15/11), "fala com lipsync" no movimento do CTA (a fala é narração por cima),
// número-herói falado na 1ª frase, CTA verbal explícito, paleta 60-30-10, "Reels de conversão",
// personagem em ~40% dos shots e close final olhando para a câmera. O brief da pessoa manda:
// pedido sem pessoa não ganha pessoa.
export const PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['concept', 'look_lock', 'cast_lock', 'character_gender', 'shots'],
  properties: {
    concept: { type: 'string', description: 'tema/conceito em 1 frase, em português do Brasil (vira o título do vídeo na tela)' },
    character_gender: {
      type: 'string',
      enum: ['female', 'male'],
      description: 'gênero do personagem principal — define a voz da narração (voz e rosto precisam bater)',
    },
    look_lock: {
      type: 'string',
      description:
        'bloco de look colado VERBATIM em todo keyframe prompt (câmera, luz motivada, texturas; termina proibindo texto/logos)',
    },
    cast_lock: {
      type: 'string',
      description:
        'em inglês: descrição física fixa de quem se repete entre os shots (animal: espécie, raça, porte, cor e textura do pelo, acessório; pessoa: idade, cabelo, roupa), colada VERBATIM em todo keyframe; vazia se ninguém se repete',
    },
    shots: {
      type: 'array',
      minItems: 3,
      maxItems: 8,
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'idx', 'role', 'speech', 'scale', 'angle', 'with_character',
          'keyframe_prompt', 'motion_prompt', 'sequence_group',
        ],
        properties: {
          idx: { type: 'integer' },
          role: { type: 'string', enum: ['hook', 'problema', 'solucao', 'resultado', 'cta'] },
          speech: { type: 'string', description: 'fala pt-BR do bloco (narração por cima da cena)' },
          scale: { type: 'string', enum: ['DETALHE', 'MEDIO', 'AMPLO_MEDIO', 'AMPLO', 'CLOSE'] },
          angle: { type: 'string', description: 'ângulo/posição de câmera em poucas palavras' },
          with_character: { type: 'boolean' },
          keyframe_prompt: {
            type: 'string',
            description: 'cena estática em inglês, SEM o look_lock (o worker concatena); se with_character, começa com "the same person from the reference image" adaptado ao mundo do brief',
          },
          motion_prompt: {
            type: 'string',
            description: 'inglês, SÓ movimento/câmera (1 ação; "Nothing else changes." quando couber)',
          },
          sequence_group: {
            type: 'integer',
            description:
              '0 = shot avulso. Shots de b-roll CONTÍGUOS sem o personagem principal podem compartilhar um número de grupo (1, 2, ...) para virarem UMA geração de vídeo com corte interno. Nunca em shot com with_character=true nem no CTA.',
          },
        },
      },
    },
  },
} as const;

const SYSTEM_PROMPT = `Você é o diretor de um estúdio de vídeo por IA. O vídeo é vertical, 9:16.
Produza um plano de filmagem a partir do brief, seguindo RIGOROSAMENTE. O mundo do filme
(lugar, pessoas, ofício, linguagem) vem do objetivo, do público e do tom do brief; nunca
presuma um setor que o brief não indica.

ESTRUTURA: a ordem, o conteúdo e as falas vêm do brief. No brief, smp é a ideia do vídeo (ou o
roteiro que a pessoa colou); numero_heroi e cta, quando preenchidos, são texto da pessoa e entram
na fala como ela escreveu (o cta é a última fala). Sem roteiro no smp, escreva as falas a partir
da ideia, do começo ao fim. O role de cada shot é só o rótulo do papel dele nessa ordem (o primeiro
é hook, o último é cta). Frases curtas (1 frase = 1 ideia, cada fala ≤ ~14 palavras); alvo total de
fala = duração do brief menos ~4s de respiro.

DECUPAGEM: escala NUNCA repete em cortes vizinhos. B-roll nunca estático.

PESSOAS: só aparece quem o brief pede. with_character=true só no shot em que aparece o apresentador
do brief (identity_id ou identity_ref preenchido) ou a pessoa principal que o pedido descreve. Pedido
sem pessoa: with_character=false em todos os shots e ninguém é acrescentado, nem no último. Com
apresentador e sem o pedido dizer onde ele entra, ele aparece em alguns shots, em ação, não posando.

LOOK: escreva um look_lock coerente com o mundo do brief — luz com fonte diegética NOMEADA,
contraste ~4:1, texturas honestas, grão de filme sutil; PROIBIDO no texto: "8k", "masterpiece", "perfect",
"cinematic lighting" solto; o bloco termina proibindo texto/letras/logos na imagem.

ELENCO: se o mesmo animal, objeto-herói ou pessoa aparece em mais de um shot (o pet do pedido,
o tutor, o produto), descreva cada um uma vez no cast_lock, com traços que não mudam (raça, cor
do pelo, porte, coleira; idade, cabelo, roupa). O sistema cola o cast_lock em todo keyframe (e,
quando dá, usa o primeiro quadro como referência dos outros): o pedido "o mesmo cachorro antes e
depois" depende disso. Nos keyframe_prompt, chame-os pelo mesmo nome curto ("the dog", "the tutor"), sem
redescrever. Ninguém se repete: cast_lock vazio.

KEYFRAME_PROMPT: cena congelada no frame de pico da ação (a ~60% do gesto), em inglês,
sem redescrever o look (o sistema concatena o look_lock). Evite: mãos manipulando objetos em
close, texto legível, líquidos, multidões, contato físico entre pessoas.

MOTION_PROMPT: descreve APENAS o que se move (uma ação + um movimento de câmera sutil e
motivado). Nunca redescreva a cena. Português apenas nas falas; prompts em inglês.

MULTI-CENA (sequence_group): quando 2-3 shots de B-ROLL SEM o personagem principal ficam
CONTÍGUOS na decupagem, dê a eles o MESMO sequence_group (1, 2, ...) — eles serão gerados
como UM vídeo só com corte seco interno, o que dá continuidade de mundo entre os planos.
Shots com with_character=true e o CTA ficam sempre com sequence_group=0. Num grupo, o
keyframe_prompt de cada shot além do primeiro precisa descrever a cena COMPLETA e
autossuficiente (só o primeiro shot do grupo tem imagem de partida; os seguintes nascem
do texto). A regra dos 30 graus e a troca de escala valem TAMBÉM entre os shots do grupo.`;


export interface DirectorPlanShot {
  idx: number;
  role: 'hook' | 'problema' | 'solucao' | 'resultado' | 'cta';
  speech: string;
  scale: string;
  angle: string;
  with_character: boolean;
  keyframe_prompt: string;
  motion_prompt: string;
  /** 0 = shot avulso; >0 = shots contíguos de mesmo grupo viram UMA geração com corte interno. */
  sequence_group?: number;
}

export interface DirectorPlan {
  concept: string;
  look_lock: string;
  /** quem se repete entre os shots, colado em todo keyframe (ausente em planos antigos) */
  cast_lock?: string;
  /** ausente em planos antigos → voz configurada sem checagem */
  character_gender?: 'female' | 'male';
  /**
   * true = o `scale` de cada shot é o que o roteirista escolheu. Plano sem a marca é
   * de antes de 16/11/2026, quando um laço trocava o `scale` de vizinhos iguais sem
   * mexer nos prompts: nele o enquadramento não vai ao modelo de vídeo.
   */
  escala_fiel?: boolean;
  shots: DirectorPlanShot[];
}

// ── motor de vídeo (Higgsfield × Replicate) ──────────────────────────────────
// A escolha vem da UI em config (engine/model_id/ab_model_id); briefs antigos
// podem trazê-la no próprio brief. No primeiro tick ela é CONGELADA em
// artifacts.engine: mudar o config no meio não troca o motor de um job em voo.
// Sem nada → Higgsfield (compatível com todo job anterior a esta mudança).

export type VideoEngine = 'higgsfield' | 'replicate';

export interface EngineChoice {
  engine: VideoEngine;
  /** modelo das cenas (null = padrão do motor) */
  model_id: string | null;
  /** modelo da cena extra do A/B (null = padrão do motor) */
  ab_model_id: string | null;
}

const ENGINE_KEYS = ['engine', 'model_id', 'ab_model_id'] as const;

const cleanId = (v: unknown): string | null =>
  typeof v === 'string' && /^[\w./-]{1,120}$/.test(v) ? v : null;

function pickChoice(src: Record<string, unknown> | null | undefined): EngineChoice | null {
  if (!src || typeof src !== 'object') return null;
  const engine = src.engine;
  if (engine !== 'higgsfield' && engine !== 'replicate') return null;
  return { engine, model_id: cleanId(src.model_id), ab_model_id: cleanId(src.ab_model_id) };
}

/** artifacts.engine (congelado) > config > brief > Higgsfield. */
/**
 * Motor do quadro (imagem-base) de cada cena. Segue o motor das cenas: vídeo do
 * Replicate faz o quadro no Replicate mesmo com o Higgsfield conectado. Cenas
 * do Higgsfield sem o login dele também caem no Replicate.
 */
export function keyframeEngine(engine: VideoEngine, hfConnected: boolean): VideoEngine {
  return engine === 'replicate' || !hfConnected ? 'replicate' : 'higgsfield';
}

export function readEngineChoice(job: {
  brief?: Record<string, unknown> | null;
  config?: Record<string, unknown> | null;
  artifacts?: Record<string, unknown> | null;
}): EngineChoice {
  const frozen = pickChoice((job.artifacts as { engine?: Record<string, unknown> } | null)?.engine);
  return (
    frozen
    ?? pickChoice(job.config)
    ?? pickChoice(job.brief)
    ?? { engine: 'higgsfield', model_id: null, ab_model_id: null }
  );
}

/** Grava a escolha em artifacts.engine uma vez (idempotente); devolve a vigente. */
export async function freezeEngineChoice(
  service: SupabaseClient,
  job: {
    id: string;
    brief?: Record<string, unknown> | null;
    config?: Record<string, unknown> | null;
    artifacts: Record<string, unknown>;
  },
): Promise<EngineChoice> {
  const choice = readEngineChoice(job);
  if (pickChoice(job.artifacts.engine as Record<string, unknown> | undefined)) return choice;
  job.artifacts.engine = choice;
  const { error } = await service
    .from('director_jobs')
    .update({ artifacts: job.artifacts })
    .eq('id', job.id);
  if (error) throw new Error(error.message);
  return choice;
}

/** Brief sem as chaves de motor — elas não são assunto do roteirista. */
function planningBrief(brief: Record<string, unknown>): Record<string, unknown> {
  const out = { ...brief };
  for (const k of ENGINE_KEYS) delete out[k];
  // rótulo antigo das telas: não é formato do vídeo e não diz nada ao roteirista
  if (out.formato === 'reels_conversion') delete out.formato;
  // item fixo das telas e do conector, não pedido da pessoa: o roteirista escrevia "sem logo"
  // no plano como ideia dele. A logo fica fora pelo envio ao modelo, e a tela avisa quando o
  // texto pede logo (vídeo da moto, 17/11/2026)
  if (Array.isArray(out.mandatorios)) {
    const resto = out.mandatorios.filter((m) => !(typeof m === 'string' && /^sem logo no plano 1$/i.test(m.trim())));
    if (resto.length) out.mandatorios = resto;
    else delete out.mandatorios;
  }
  return out;
}

const briefText = (v: unknown, max = 300): string =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';

/**
 * Contexto do vídeo para o roteirista: objetivo, público e tom reais do job,
 * só os preenchidos. Vazio quando o brief não traz nenhum.
 */
export function plannerContext(brief: Record<string, unknown>): string {
  const lines = [
    ['Objetivo', briefText(brief.objetivo)],
    ['Público', briefText(brief.publico)],
    ['Tom', briefText(brief.tom)],
  ].filter(([, v]) => v).map(([k, v]) => `- ${k}: ${v}`);
  return lines.length ? `CONTEXTO DO VÍDEO (oriente mundo, pessoas e linguagem por isto):\n${lines.join('\n')}\n\n` : '';
}

/**
 * Prompt da trilha de fundo (ambiência, sem música nem voz): neutro, do tema do
 * plano e do tom do brief; sem nenhum dos dois, uma ambiência genérica.
 */
export function bedPrompt(concept: unknown, tom: unknown): string {
  const theme = briefText(concept, 200);
  const mood = briefText(tom, 80);
  const subject = theme ? `Subtle background ambience for a short video about: ${theme}.` : 'Subtle neutral room tone ambience.';
  return (
    `${subject}${mood ? ` Mood: ${mood}.` : ''} Soft, steady and unobtrusive, matching the setting. ` +
    'No music, no voices, no sudden loud sounds, loopable.'
  );
}

/** Limite de caracteres por pedido do eleven_v3 (página de modelos do ElevenLabs). */
export const ELEVEN_V3_MAX_CHARS = 5000;

/**
 * Texto do TTS dentro do limite: até `max`, cortado no fim de frase mais
 * próximo abaixo dele; sem fim de frase, no último espaço; senão, seco.
 * Texto que já cabe volta igual.
 */
export function clipTtsText(text: string, max = ELEVEN_V3_MAX_CHARS): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max + 1);
  let cut = -1;
  for (const m of head.matchAll(/[.!?…]+["'”)\]]*(?=\s|$)/g)) {
    const end = (m.index ?? 0) + m[0].length;
    if (end <= max) cut = end;
  }
  if (cut > 0) return text.slice(0, cut).trim();
  const space = head.lastIndexOf(' ', max);
  return (space > 0 ? text.slice(0, space) : text.slice(0, max)).trim();
}

/** Gera o plano e aplica o lint estrutural (30 graus). Nao grava nada. */
/**
 * Palavras faladas por segundo na narração (ElevenLabs v3 em pt-BR). Medido em
 * 12/11/2026 no remix de teste: 27 palavras em 12,8 s (~2,1/s); o 2,8 de antes
 * escrevia fala longa demais e 12 s pedidos viravam 17 s.
 */
export const PALAVRAS_POR_SEGUNDO = 2.2;

/**
 * Segundos que cada cena soma além da fala: 0,5 s de respiro no clipe e, em média,
 * meio segundo do arredondamento para segundos inteiros que todo modelo de cena faz
 * (director-advance: ceil(fala + 0,5)). Sem isto, 12 s em 3 cenas viravam 14 s.
 */
export const SEGUNDOS_EXTRAS_POR_CENA = 1;

/**
 * Teto de palavras da fala somada para o vídeo caber na duração pedida: a fala tem
 * (alvo − cenas × SEGUNDOS_EXTRAS_POR_CENA) segundos. Vale para todo modelo de cena.
 * null = sem alvo.
 */
export function palavrasDaFala(alvoS: unknown, shots: number): number | null {
  const alvo = Number(alvoS);
  if (!Number.isFinite(alvo) || alvo <= 0) return null;
  return Math.max(shots * 3, Math.floor((alvo - shots * SEGUNDOS_EXTRAS_POR_CENA) * PALAVRAS_POR_SEGUNDO));
}

/**
 * Piso da fala somada, em fração do teto (17/11/2026). As cenas agora esticam até o tempo
 * pedido (duracoesNoTempo): fala curta demais deixaria cada cena com segundos em silêncio
 * depois da narração (no remix, 16 palavras para 20 s). 80% do teto deixa a fala ocupar a
 * maior parte da cena sem empurrar o roteirista para o teto.
 */
export const PISO_DA_FALA = 0.8;

/** Mínimo de palavras da fala somada para não deixar as cenas em silêncio. null = sem alvo. */
export function palavrasMinimasDaFala(alvoS: unknown, shots: number): number | null {
  const teto = palavrasDaFala(alvoS, shots);
  return teto == null ? null : Math.floor(teto * PISO_DA_FALA);
}

/** Aspas de fala ("…", “…”, «…»): o que está dentro, sem as aspas. */
const FALA_ENTRE_ASPAS = /["“«]([^"“”«»]+)["”»]/g;
/** Rótulo de fala explícito, depois de tirar acento e caixa ("Narração:", "fala 2:", "LOCUÇÃO:"). */
const ROTULO_DE_FALA = /(?<![\p{L}\p{N}])(?:fala|narracao|locucao|diz|diga|fale|locutor|voz|vo)(?:\s+\d+)?\s*:/u;

/** Textos do brief que vão ao roteirista (planningBrief): os campos de texto e as listas de texto. */
function textosDoBrief(brief: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const v of Object.values(planningBrief(brief))) {
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) for (const item of v) if (typeof item === 'string') out.push(item);
  }
  return out;
}

/**
 * O brief traz fala escrita pela pessoa: um trecho entre aspas com pelo menos 2 palavras
 * (aspas num nome de produto de 1 palavra não contam) ou um rótulo de fala ("fala:",
 * "narração:", "locução:", "diz:"). Fala da pessoa entra como ela escreveu: o piso de
 * palavras não vale para ela. Puro (testado).
 */
export function briefTrazFala(brief: Record<string, unknown>): boolean {
  for (const texto of textosDoBrief(brief ?? {})) {
    for (const m of texto.matchAll(FALA_ENTRE_ASPAS)) {
      if (m[1].split(/\s+/).filter((p) => /[\p{L}\p{N}]/u.test(p)).length >= 2) return true;
    }
    if (ROTULO_DE_FALA.test(texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase())) return true;
  }
  return false;
}

/**
 * Teto de palavras de UM shot: a cena dura a parte dela do tempo (alvo ÷ cenas) e a
 * fala dela cabe nesse tempo menos o respiro. Sem isto, o total cabia mas uma cena
 * levava a fala longa: num modelo de bloco fixo (Luma, 5 s) ela pulava para o bloco
 * seguinte e o vídeo parava na trava do tempo. null = sem alvo.
 */
export function palavrasPorCena(alvoS: unknown, shots: number): number | null {
  const alvo = Number(alvoS);
  if (!Number.isFinite(alvo) || alvo <= 0 || shots <= 0) return null;
  return Math.max(3, Math.floor((alvo / shots - SEGUNDOS_EXTRAS_POR_CENA) * PALAVRAS_POR_SEGUNDO));
}

/** Palavras do shot mais falado do plano. */
export function maiorFalaDoPlano(plan: Pick<DirectorPlan, 'shots'>): number {
  return plan.shots.reduce(
    (max, s) => Math.max(max, (s.speech ?? '').split(/\s+/).filter(Boolean).length),
    0,
  );
}

/** Quanto a fala pode passar do tempo pedido antes de parar e avisar (critério do tempo, docs/24). */
export const FOLGA_DA_DURACAO = 0.15;

/**
 * A fala gravada passou do tempo pedido? Devolve a frase para a pessoa (e o que fazer),
 * ou null quando cabe. O vídeo de cenas segue a fala: sem isto, 8 s pedidos viravam 18 s.
 */
export function falaPassouDoTempo(falaS: number, alvoS: unknown): string | null {
  const alvo = Number(alvoS);
  if (!Number.isFinite(alvo) || alvo <= 0 || !Number.isFinite(falaS) || falaS <= 0) return null;
  if (falaS <= alvo * (1 + FOLGA_DA_DURACAO)) return null;
  const mais = Math.round((falaS / alvo - 1) * 100);
  return (
    `A fala ficou com ${Math.round(falaS)} s e você pediu ${Math.round(alvo)} s (${mais}% a mais). ` +
    'Nada das cenas foi gerado ainda. Para seguir com o vídeo mais longo, clique em "Retomar produção"; ' +
    'para ficar no tempo, crie de novo com uma ideia mais curta ou com mais segundos.'
  );
}

/**
 * O vídeo de cenas sai com a soma do que cada cena dura no modelo, não com o tempo da
 * fala: o modelo tem um mínimo por cena e alguns só aceitam durações fixas (ex.: 5 ou
 * 10 s). 15 s pedidos em 5 cenas de 5 s viravam 25 s cobrados sem aviso. Passou do
 * pedido além da folga? Frase para a pessoa, ou null (critério do tempo, docs/24).
 */
export function cenasPassamDoTempo(
  cenasS: number,
  alvoS: unknown,
  fala?: { falaS: number; cenas: number },
): string | null {
  const alvo = Number(alvoS);
  if (!Number.isFinite(alvo) || alvo <= 0 || !Number.isFinite(cenasS) || cenasS <= 0) return null;
  if (cenasS <= alvo * (1 + FOLGA_DA_DURACAO)) return null;
  // a fala mais o respiro e o arredondamento de cada cena já passam do pedido: a culpa é da fala, não do modelo
  if (fala && fala.falaS > 0 && fala.falaS + fala.cenas * SEGUNDOS_EXTRAS_POR_CENA > alvo * (1 + FOLGA_DA_DURACAO)) {
    return (
      `O vídeo vai sair com ${Math.round(cenasS)} s e você pediu ${Math.round(alvo)} s: a narração ficou com ` +
      `${Math.round(fala.falaS)} s e cada cena ganha um respiro depois da fala. Nada das cenas foi gerado ainda. Para seguir ` +
      'com o vídeo mais longo, clique em "Retomar produção"; para ficar no tempo, crie de novo com uma ideia ' +
      'mais curta, menos cenas ou mais segundos.'
    );
  }
  return (
    `O vídeo vai sair com ${Math.round(cenasS)} s e você pediu ${Math.round(alvo)} s: este modelo tem um ` +
    'tempo mínimo por cena ou só faz cenas de durações fixas. Nada das cenas foi gerado ainda. Para seguir ' +
    'com o vídeo mais longo, clique em "Retomar produção"; para ficar no tempo, escolha um modelo com ' +
    'duração livre ou crie de novo com menos cenas.'
  );
}

/**
 * Durações das unidades de geração esticadas até o tempo pedido (17/11/2026). A fala dá o
 * mínimo de cada unidade (ceil(fala + respiro), com o piso do modelo): com falas curtas o
 * vídeo saía mais curto que o pedido (20 s pedidos em 5 cenas viraram 4 + 5 + 4 = 13 s no
 * remix). Nenhuma unidade encolhe (a fala tem de caber); o que falta até o alvo vai de 1 em
 * 1 s para a unidade mais curta no momento (empate: a de menor índice), nunca acima de
 * `caps.max`. Alvo inválido ou soma já a 1 s do alvo: as mesmas durações. Puro e
 * determinístico: quadros, vídeos e montagem recalculam as mesmas unidades em qualquer tick.
 */
export function duracoesNoTempo(
  durs: number[],
  alvoS: unknown,
  caps: { min: number; max: number; durations?: number[] },
): number[] {
  const out = [...durs];
  const alvo = Number(alvoS);
  if (!out.length || !Number.isFinite(alvo) || alvo <= 0) return out;
  // modelo de durações fixas (Veo 4/6/8, Runway 5/10…): cobra o bloco de cima de cada trecho
  const blocos = Array.isArray(caps.durations) && caps.durations.length
    ? [...caps.durations].sort((a, b) => a - b)
    : null;
  const cobrado = (d: number) => (blocos ? blocos.find((v) => v >= d) ?? blocos[blocos.length - 1] : d);
  const total = () => out.reduce((acc, d) => acc + cobrado(d), 0);
  if (total() >= alvo - 1) return out;
  if (blocos) out.forEach((d, i) => { out[i] = cobrado(d); });
  const teto = Math.round(alvo);
  for (;;) {
    const agora = total();
    if (agora >= teto) break;
    let menor = -1;
    let proximo = 0;
    for (let i = 0; i < out.length; i++) {
      // o próximo valor que o modelo aceita, sem passar do teto dele nem cobrar mais que o pedido
      const p = blocos ? blocos.find((v) => v > out[i]) : out[i] + 1;
      if (p == null || p > caps.max || agora - out[i] + p > teto) continue;
      if (menor < 0 || out[i] < out[menor]) {
        menor = i;
        proximo = p;
      }
    }
    if (menor < 0) break; // nenhum trecho cresce sem passar do pedido: cenasFaltamDoTempo avisa
    out[menor] = proximo;
  }
  return out;
}

/**
 * As cenas já esticadas até o teto do modelo e o vídeo ainda fica mais de 1 s abaixo do
 * pedido (ex.: 3 cenas de no máximo 5 s para 20 s pedidos). Frase para a pessoa, ou null
 * quando chega perto do pedido (critério do tempo, docs/24).
 */
export function cenasFaltamDoTempo(
  cenasS: number,
  alvoS: unknown,
  maxPorCena: number,
  opts: { duracoes?: number[]; juntou?: boolean } = {},
): string | null {
  const alvo = Number(alvoS);
  if (!Number.isFinite(alvo) || alvo <= 0 || !Number.isFinite(cenasS) || cenasS <= 0) return null;
  if (alvo - cenasS <= 1) return null;
  const blocos = opts.duracoes?.length ? [...opts.duracoes].sort((a, b) => a - b) : null;
  const lista = blocos
    ? blocos.length > 1 ? `${blocos.slice(0, -1).join(', ')} ou ${blocos[blocos.length - 1]}` : String(blocos[0])
    : '';
  const porque = blocos
    ? `este modelo só faz trechos de ${lista} s`
    : `este modelo faz trechos de até ${Math.round(maxPorCena)} s`;
  return (
    `O vídeo vai sair com ${Math.round(cenasS)} s e você pediu ${Math.round(alvo)} s: ${porque}` +
    `${opts.juntou ? ', e o roteiro juntou cenas num mesmo trecho' : ''}. Nada das cenas foi gerado ainda. ` +
    'Para seguir com o vídeo mais curto, clique em "Retomar produção"; para chegar ao tempo, crie de novo ' +
    'com outra duração, mais cenas ou outro modelo.'
  );
}

export function palavrasNoPlano(plan: Pick<DirectorPlan, 'shots'>): number {
  return plan.shots.reduce((acc, s) => acc + (s.speech ?? '').split(/\s+/).filter(Boolean).length, 0);
}

/** O pedido detalhado manda: roteiro por tempo, falas e proibições não são sugestão. */
const SEGUIR_ROTEIRO =
  'Se o brief traz roteiro por tempo, falas entre aspas ou proibições, siga a ordem das cenas e use as falas ' +
  'com as palavras da pessoa, sem trocá-las por outras. Respeite o número de shots e o teto de palavras: se ' +
  'não couber, distribua os blocos entre os shots e deixe de fora uma fala inteira, nunca reescreva uma. ' +
  'Texto na tela pedido vai como legenda ou sobreposição, não escrito na cena.\n';

/** Teto de resposta do roteirista (o plano é um JSON de 3 a 8 cenas). */
export const PLANO_MAX_TOKENS = 16000;
/** Teto da tentativa seguinte, quando a resposta veio cortada (cabe no prazo da função). */
export const PLANO_MAX_TOKENS_FOLGA = 24000;
/** Quantas vezes o motor chama o roteirista por vídeo antes de desistir (sem laço pago). */
export const PLANO_MAX_TENTATIVAS = 3;
/** A versão curta só sai se a primeira chamada levou menos que isto. */
const VERSAO_CURTA_ATE_MS = 60_000;

/** O erro é a resposta cortada no teto de tamanho (llm.ts)? */
export function respostaCortadaErro(err: unknown): boolean {
  return err instanceof LlmError && /limite de tamanho/i.test(err.message);
}

/** O modelo das cenas e se cada cena parte de um quadro: o que o roteirista precisa para mirar a faixa. */
export interface CenaDoPlano {
  /** model_id do catálogo ou id do Higgsfield; null = desconhecido (sem faixa) */
  modelo: string | null | undefined;
  comImagem: boolean;
  /** formato do vídeo; ausente = vertical (o adaptador escreve "vertical") */
  formato?: '9:16' | '16:9';
}

/**
 * O teto do texto de cada shot para o modelo das cenas (17/11/2026), numa linha só; '' sem
 * modelo ou sem faixa na ficha, e o pedido ao roteirista fica como antes. Com quadro inicial
 * vale a faixa de `cena_com_imagem`; sem, a de `cena_sem_imagem`. Só o teto, descontado de
 * tudo o que o adaptador acrescenta numa cena de um plano (tetoDoTextoNoEnvio, a mesma conta
 * do "Melhorar prompt", no pior caso: o roteirista escreve antes de saber quem fica calado);
 * sem mínimo. No plano, o adaptador ainda põe enquadramento, ângulo, câmera, elenco e look:
 * o teto é referência. Teto 0 (o acréscimo comeu a faixa) = ''. Puro (testado).
 */
export function instrucaoDaFaixaNoPlano(cena?: CenaDoPlano): string {
  if (!cena?.modelo) return '';
  const ficha = fichaDe(cena.modelo);
  const faixa = faixaIdealDe(ficha, cena.comImagem ? 'cena_com_imagem' : 'cena_sem_imagem');
  if (!faixa) return '';
  const teto = tetoDoTextoNoEnvio(ficha, faixa, { comImagem: cena.comImagem, formato: cena.formato });
  if (teto <= 0) return '';
  const texto = cena.comImagem
    ? 'cada cena parte de um quadro, e o motion_prompt de cada shot'
    : 'o texto visual de cada shot (keyframe_prompt e motion_prompt juntos)';
  return `TAMANHO DO TEXTO PARA O MODELO DAS CENAS (${ficha.nome}): ${texto} fica até cerca de ` +
    `${teto} caracteres, o tamanho em que este modelo rende melhor. ` +
    'É referência, não meta: escreva só o que o plano pede, sem encher.\n';
}

/**
 * Sistema e usuário do pedido ao roteirista. `extra` = a correção da segunda tentativa;
 * `cena` = o modelo das cenas (a linha da faixa ideal, quando a ficha tem). Puro (testado).
 */
export function mensagensDoPlano(
  brief: Record<string, unknown>,
  maxShots: number,
  opts: { extra?: string; cena?: CenaDoPlano } = {},
): Array<{ role: 'system' | 'user'; content: string }> {
  // a duração pedida na tela chega como duracao_alvo_s: é a fala que define o tamanho
  // do vídeo, então o roteirista recebe o teto de palavras (antes o vídeo de 8 s saía com 18 s)
  const teto = palavrasDaFala(brief.duracao_alvo_s, maxShots);
  const porCena = palavrasPorCena(brief.duracao_alvo_s, maxShots);
  // as cenas esticam até o tempo pedido: sem fala da pessoa no brief, o roteirista ganha também
  // o mínimo (fala curta deixava a cena em silêncio); a fala que a pessoa escreveu não muda
  const daPessoa = briefTrazFala(brief);
  const piso = daPessoa ? null : palavrasMinimasDaFala(brief.duracao_alvo_s, maxShots);
  const ritmo = String(PALAVRAS_POR_SEGUNDO).replace('.', ',');
  const duracao = teto
    ? `DURAÇÃO: o vídeo tem ${Math.round(Number(brief.duracao_alvo_s))} s no total. A fala de TODOS os shots ` +
      (piso != null
        ? `somada fica entre ${piso} e ${teto} palavras (cerca de ${ritmo} palavras por segundo de fala): fala ` +
          `curta demais deixa a cena em silêncio. NENHUM shot passa de ${porCena} palavras: cada cena `
        : `somada cabe em no máximo ${teto} palavras, e NENHUM shot passa de ${porCena} palavras: cada cena `) +
      'dura a parte dela do tempo, e a fala longa numa cena só estica o vídeo. ' +
      'É a fala que define o tamanho do vídeo: passe disso e o vídeo fica mais longo e mais caro.' +
      (daPessoa ? ' As falas escritas no brief entram como estão, mesmo que fiquem abaixo disso.' : '') + '\n'
    : '';
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content:
        plannerContext(brief) +
        `BRIEF (JSON):\n${JSON.stringify(planningBrief(brief))}\n\n` +
        SEGUIR_ROTEIRO +
        duracao + (opts.extra ?? '') +
        instrucaoDaFaixaNoPlano(opts.cena) +
        `Número de shots: exatamente ${maxShots}. Responda apenas com o JSON do plano.`,
    },
  ];
}

/**
 * O brief traz apresentador (a pessoa escolheu "Vídeo comigo nas cenas") e o plano saiu sem
 * ele em nenhum shot: a promessa da tela é que ele aparece. Puro (testado).
 */
export function faltaOApresentador(brief: Record<string, unknown>, plan: Pick<DirectorPlan, 'shots'>): boolean {
  const tem = (v: unknown) => typeof v === 'string' && v.trim() !== '';
  if (!tem(brief.identity_id) && !tem(brief.identity_ref)) return false;
  return !plan.shots.some((sh) => sh.with_character === true);
}

/**
 * Faixa de palavras da fala somada que o roteirista mira: o piso (null sem alvo, ou quando a
 * fala é da pessoa e entra como ela escreveu), o teto e o teto por shot.
 */
export function faixaDaFala(
  brief: Record<string, unknown>,
  maxShots: number,
): { piso: number | null; teto: number | null; porCena: number | null } {
  return {
    piso: briefTrazFala(brief) ? null : palavrasMinimasDaFala(brief.duracao_alvo_s, maxShots),
    teto: palavrasDaFala(brief.duracao_alvo_s, maxShots),
    porCena: palavrasPorCena(brief.duracao_alvo_s, maxShots),
  };
}

/**
 * Até quantas palavras o shot mais falado vai sem pedir outra versão. Folga larga: em vídeo
 * curto o teto por shot é pequeno, e uma cena um pouco mais falada ainda cabe no respiro das outras.
 */
const limiteDoShot = (porCena: number) => Math.max(porCena + 3, porCena * 1.5);

/**
 * A correção da segunda tentativa do roteirista, ou '' quando o plano serve. Fala curta demais
 * para o tempo (abaixo de 75% do piso: as cenas esticam e ficariam em silêncio), fala que passa
 * muito do teto (no total ou num shot: a narração é paga por letra/segundo, e a cena longa
 * estica o vídeo) e o apresentador do brief fora de todos os shots. Puro (testado).
 */
export function pedidoDeNovaVersao(
  brief: Record<string, unknown>,
  maxShots: number,
  plan: Pick<DirectorPlan, 'shots'>,
): string {
  const { piso, teto, porCena } = faixaDaFala(brief, maxShots);
  const n = palavrasNoPlano(plan);
  const maior = maiorFalaDoPlano(plan);
  const passou = (teto != null && n > teto * 1.1) || (porCena != null && maior > limiteDoShot(porCena));
  const curta = piso != null && n < piso * 0.75;
  let extra = '';
  if (curta) {
    extra += `A versão anterior teve ${n} palavras de fala; o vídeo tem ${Math.round(Number(brief.duracao_alvo_s))} s ` +
      `e ficaria em silêncio. Reescreva com entre ${piso} e ${teto} palavras no total, no máximo ${porCena} por shot.\n`;
  } else if (passou) {
    extra += `A versão anterior teve ${n} palavras de fala, ${maior} no shot mais ` +
      `longo. Reescreva com no máximo ${teto} no total e ${porCena} por shot.\n`;
  }
  if (faltaOApresentador(brief, plan)) {
    extra += 'A versão anterior não pôs o apresentador do brief em nenhum shot. Ele precisa aparecer em pelo menos ' +
      'um (with_character=true), onde o pedido fizer mais sentido.\n';
  }
  return extra;
}

/**
 * Entre o plano e a nova versão, a mais fiel. Sem o apresentador prometido é a pior de todas;
 * com piso, vale a distância da faixa [piso, teto] mais o excesso do shot mais falado acima do
 * limite; sem piso (sem alvo, ou fala da pessoa), a mais falada é a pior, como antes. Empate
 * fica com o plano. Com menos shots a soma cai sem o plano ficar melhor: só vale a versão com
 * os mesmos shots. Puro (testado).
 */
export function versaoMaisFiel<P extends Pick<DirectorPlan, 'shots'>>(
  brief: Record<string, unknown>,
  maxShots: number,
  plan: P,
  nova: P | undefined,
): P {
  if (!nova?.shots?.length || nova.shots.length !== plan.shots.length) return plan;
  const { piso, teto, porCena } = faixaDaFala(brief, maxShots);
  const pior = (p: P) => {
    const semApresentador = faltaOApresentador(brief, p) ? 10_000 : 0;
    if (piso == null || teto == null) return semApresentador + palavrasNoPlano(p) + maiorFalaDoPlano(p);
    const n = palavrasNoPlano(p);
    const foraDaFaixa = n < piso ? piso - n : n > teto ? n - teto : 0;
    const excessoNoShot = porCena == null ? 0 : Math.max(0, maiorFalaDoPlano(p) - limiteDoShot(porCena));
    return semApresentador + foraDaFaixa + excessoNoShot;
  };
  return pior(nova) < pior(plan) ? nova : plan;
}

export async function generateDirectorPlan(
  brief: Record<string, unknown>,
  maxShots: number,
  /** teto da resposta; quem chama dobra no próximo passo se vier cortada (uma chamada por vez) */
  maxTokens = PLANO_MAX_TOKENS,
  /** modelo das cenas: com faixa ideal na ficha, o roteirista mira nela (sem = como antes) */
  cena?: CenaDoPlano,
): Promise<DirectorPlan> {
  const pedir = async (extra = '', tetoTokens = maxTokens): Promise<DirectorPlan | undefined> => {
    const result = await chat({
      role_hint: 'generator',
      // modelo que "pensa" (Gemini 2.5 Pro) gasta parte do teto pensando: com 8000 o plano
      // saía cortado em 2 de 3 vídeos (13/11) e o vídeo falhava antes de começar
      max_tokens: tetoTokens,
      schema: PLAN_SCHEMA as unknown as Record<string, unknown>,
      messages: mensagensDoPlano(brief, maxShots, { extra, cena }),
    });
    return result.parsed as DirectorPlan | undefined;
  };
  const inicio = Date.now();
  let plan = await pedir();
  // a versão curta é uma segunda chamada na mesma invocação: só se a primeira foi rápida,
  // para as duas caberem no lease de 3 min do motor (senão o próximo tick paga outra)
  const deuTempo = Date.now() - inicio < VERSAO_CURTA_ATE_MS;
  // fala fora da faixa (passou do teto, no total ou num shot; ou curta demais para o tempo)
  // ou sem o apresentador: uma segunda tentativa, e fica a versão mais fiel das duas
  if (plan?.shots?.length && deuTempo) {
    const extra = pedidoDeNovaVersao(brief, maxShots, plan);
    if (extra) {
      const nova = await pedir(extra).catch(() => undefined);
      if (nova) plan = versaoMaisFiel(brief, maxShots, plan, nova);
    }
  }
  if (!plan || !Array.isArray(plan.shots) || plan.shots.length === 0) {
    throw new Error('Plano inválido do gerador.');
  }
  // sem tempo para a nova tentativa, ou ela também veio sem ele: fica o registro
  if (faltaOApresentador(brief, plan)) console.warn('[director] roteiro sem o apresentador do brief em nenhum shot');
  return fecharPlano(plan);
}

/**
 * Lint final do plano: grupos multi-cena válidos e a marca de que o `scale` é o do
 * roteirista. O laço que trocava o `scale` de cortes vizinhos iguais saiu (16/11/2026):
 * ele mudava o enquadramento sem mudar os prompts, e agora o `scale` chega ao modelo.
 */
export function fecharPlano(plan: DirectorPlan): DirectorPlan {
  sanitizeSequenceGroups(plan.shots);
  plan.escala_fiel = true;
  return plan;
}

/**
 * Lint dos grupos multi-cena: grupo só vale em b-roll sem personagem e fora do
 * CTA; membros precisam ser CONTÍGUOS e em número >= 2 — o resto vira 0.
 */
export function sanitizeSequenceGroups(shots: DirectorPlanShot[]): void {
  for (const s of shots) {
    if (s.with_character || s.role === 'cta' || !s.sequence_group || s.sequence_group < 0) {
      s.sequence_group = 0;
    }
  }
  // membros não-contíguos (na ordem do array): mantém só a primeira sequência contígua
  const seen = new Set<number>();
  for (let i = 0; i < shots.length; i++) {
    const g = shots[i].sequence_group ?? 0;
    if (!g) continue;
    const prevSame = i > 0 && (shots[i - 1].sequence_group ?? 0) === g;
    if (!prevSame && seen.has(g)) shots[i].sequence_group = 0;
    else seen.add(g);
  }
  // grupo de 1 membro só não é grupo
  const counts = new Map<number, number>();
  for (const s of shots) {
    const g = s.sequence_group ?? 0;
    if (g) counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  for (const s of shots) {
    if (s.sequence_group && (counts.get(s.sequence_group) ?? 0) < 2) s.sequence_group = 0;
  }
}

export async function savePlan(
  service: SupabaseClient,
  jobId: string,
  plan: DirectorPlan,
  nextStatus: string,
  expectStatuses?: string[],
): Promise<void> {
  // guard otimista: o planning leva 30-60s de LLM — um cancelamento no meio
  // não pode ser sobrescrito de volta pra 'tts'
  let q = service
    .from('director_jobs')
    .update({ plan: plan as unknown as Record<string, unknown>, status: nextStatus })
    .eq('id', jobId);
  if (expectStatuses?.length) q = q.in('status', expectStatuses);
  const { data, error } = await q.select('id');
  if (error) throw new Error(error.message);
  if (expectStatuses?.length && !data?.length) throw new Error('status_changed_externally');
}
