// _shared/scene-edit.ts — editar uma cena de um vídeo pronto do Diretor.
// Contrato: docs/hub-motor-contratos.md §10. Aqui só decisões puras (o que
// cada cena permite, custo, validação, troca de clipe); a orquestração fica
// no director-advance (slot de edição) e as ações no video-remake.

import {
  DEFAULT_SCENE_RESOLUTION, estimateCostUsd, fitResolution, SCENE_RESOLUTIONS, sceneResolution, type VideoModelEntry,
} from './video-catalog.ts';

/**
 * Resolução em que as cenas do vídeo saíram: a do modelo de cena (config.resolution
 * ajustada a ele) ou, sem a linha do modelo, a configurada. Corrigir e Refazer uma
 * cena saem nela: cena em outra resolução não junta com as outras (16/11).
 */
export function resolucaoDoVideo(sceneEntry: VideoModelEntry | null, configured: unknown): string {
  const doModelo = sceneEntry ? sceneResolution(sceneEntry.limits, configured) : undefined;
  if (doModelo) return doModelo;
  return (SCENE_RESOLUTIONS as readonly string[]).includes(String(configured)) ? String(configured) : DEFAULT_SCENE_RESOLUTION;
}

/** Clipe da montagem (o mesmo formato de artifacts.videos[] do Diretor). */
export interface ClipArt {
  shot: number;
  path: string;
  dur_s: number;
  cta?: boolean;
  members?: number[];
}

export interface EditOption {
  available: boolean;
  usd: number | null;
  reason: string | null;
}

export interface SceneEditMode {
  edit: EditOption & { model_id: string | null };
  redo: EditOption;
  scope: number[];
}

export type EditKind = 'edit' | 'redo' | 'undo';

export interface SceneEditState {
  status: 'running' | 'done' | 'failed';
  kind: EditKind;
  prompt: string;
  error: string | null;
  can_undo: boolean;
  scope: number[];
  started_at: number;
  finished_at?: number;
}

export const EDIT_PROMPT_MIN = 3;
export const EDIT_PROMPT_MAX = 500;

/** Limites de duração de uma linha do catálogo (faixa ou teto). */
export function fitsDuration(entry: VideoModelEntry, dur: number): boolean {
  const l = entry.limits ?? {};
  const max = l.duration_max ?? l.max_duration_s;
  if (typeof l.duration_min === 'number' && dur < l.duration_min) return false;
  if (typeof max === 'number' && dur > max + 0.5) return false;
  return true;
}

function maxDuration(entries: VideoModelEntry[]): number | null {
  const maxes = entries.map((e) => e.limits?.duration_max ?? e.limits?.max_duration_s)
    .filter((n): n is number => typeof n === 'number');
  return maxes.length ? Math.max(...maxes) : null;
}

/**
 * Modelo de edição para um clipe: entre as linhas scene_v2v (já filtradas por
 * provedor/ativas), o primário se couber na duração; senão o mais barato que caiba.
 */
export function pickV2vModel(entries: VideoModelEntry[], dur: number, resolution = DEFAULT_SCENE_RESOLUTION): VideoModelEntry | null {
  const fitting = entries.filter((e) => e.capability === 'scene_v2v' && e.active && fitsDuration(e, dur));
  if (!fitting.length) return null;
  const primary = fitting.find((e) => e.is_primary);
  if (primary) return primary;
  const cost = (e: VideoModelEntry) => estimateCostUsd(e, { duration_s: dur, resolution: fitResolution(e.limits, resolution) });
  return [...fitting].sort((a, b) => cost(a) - cost(b))[0];
}

/**
 * Custo da remontagem no servidor depois de trocar uma cena: a cena nova com a faixa
 * (merge), juntar, a trilha (merge) e legenda/volume (cog-ffmpeg), pelos preços do
 * catálogo. Linha que falta no catálogo conta pelo preço do seed.
 */
export function custoDaRemontagem(ativos: VideoModelEntry[]): number {
  const porExecucao = (cap: string, padrao: number) => {
    const e = ativos.find((x) => x.capability === cap && x.is_primary) ?? ativos.find((x) => x.capability === cap);
    const usd = e?.cost?.unit === 'per_run' ? Number(e.cost.usd) : NaN;
    return Number.isFinite(usd) && usd >= 0 ? usd : padrao;
  };
  const captions = ativos.find((x) => x.capability === 'util_captions' && x.model_id === 'magpai-app/cog-ffmpeg');
  const legenda = captions?.cost?.unit === 'per_run' && Number.isFinite(Number(captions.cost.usd)) ? Number(captions.cost.usd) : 0.005;
  return 2 * porExecucao('util_audio_merge', 0.002) + porExecucao('util_concat', 0.002) + legenda;
}

/** Clipe (âncora) que contém a cena e as cenas que ele cobre. */
export function clipOfShot(videos: ClipArt[], shot: number): ClipArt | null {
  return videos.find((v) => v.shot === shot || (v.members ?? []).includes(shot)) ?? null;
}

export const scopeOf = (clip: ClipArt): number[] => (clip.members?.length ? [...clip.members] : [clip.shot]);

const round = (n: number) => Number(n.toFixed(2));

export interface EditModesInput {
  /** config.mode do job: só o Diretor de cenas (sem mode) tem cenas */
  mode: string | null | undefined;
  videos: ClipArt[];
  /** linhas ativas scene_v2v do provedor Replicate */
  v2v: VideoModelEntry[];
  replicateConnected: boolean;
  hfConnected: boolean;
  /** motor das cenas do job */
  engine: 'higgsfield' | 'replicate';
  /** linha scene_i2v do job (motor Replicate) para o custo do refazer; null = sem linha */
  sceneEntry: VideoModelEntry | null;
  /** resolução das cenas (config.resolution resolvida) */
  sceneResolution?: string;
  /** modelo do quadro novo do Refazer (motor Replicate); entra no custo */
  keyframeEntry?: VideoModelEntry | null;
  /** remontagem depois da troca (montagem no servidor), somada a Corrigir e Refazer */
  remontagemUsd?: number;
}

const NO_SCENES = 'Este vídeo não tem cenas para editar: gere de novo pelo hub.';

/**
 * Desfazer só remonta: sem o login do Higgsfield nem o Replicate, não há onde remontar
 * (video-remake, scene_undo). Corrigir e Refazer já pedem a conexão que falta.
 */
export const REMONTAGEM_SEM_HIGGSFIELD =
  'Para desfazer, conecte o Replicate em Ajustes › Integrações: é ele que remonta o vídeo.';

/** O que cada cena permite (docs/hub-motor-contratos.md §10.2). Chave = shot. */
export function computeEditModes(input: EditModesInput): Record<string, SceneEditMode> {
  const out: Record<string, SceneEditMode> = {};
  if (input.mode) return out; // avatar, agente, remake: sem cenas
  const v2vMax = maxDuration(input.v2v);
  const videoRes = input.sceneResolution ?? DEFAULT_SCENE_RESOLUTION;
  const remontagem = input.remontagemUsd ?? 0;
  for (const clip of input.videos) {
    const scope = scopeOf(clip);
    let edit: SceneEditMode['edit'];
    if (!input.replicateConnected) {
      edit = { available: false, usd: null, reason: 'Editar com texto precisa do Replicate conectado.', model_id: null };
    } else {
      const model = pickV2vModel(input.v2v, clip.dur_s, videoRes);
      if (!model) {
        const reason = !input.v2v.length
          ? 'Nenhum modelo de edição de vídeo ativo no catálogo. Ative um em Ajustes › Integrações › Replicate.'
          : `A cena tem ${Math.round(clip.dur_s)} s; os modelos de edição aceitam até ${v2vMax ?? '?'} s.`;
        edit = { available: false, usd: null, reason, model_id: null };
      } else {
        // a correção sai na resolução do vídeo, não em 1080p (custo e junção certos)
        // modelo sem preço continua "Sem estimativa": a remontagem não vira o total
        const v2v = estimateCostUsd(model, { duration_s: clip.dur_s, resolution: fitResolution(model.limits, videoRes) });
        const usd = v2v > 0 ? v2v + remontagem : 0;
        edit = { available: true, usd: usd > 0 ? round(usd) : null, reason: null, model_id: model.model_id };
      }
    }
    let redo: EditOption;
    // vídeo do Replicate: quadro e clipe saem do Replicate, sem o Higgsfield
    if (input.engine !== 'replicate' && !input.hfConnected) {
      // sem botão de conectar: o login que fazia o quadro não tem mais tela (só a chave)
      redo = { available: false, usd: null, reason: 'Refazer uma cena ainda não funciona em vídeo feito no Higgsfield.' };
    } else if (input.engine === 'replicate' && !input.replicateConnected) {
      redo = { available: false, usd: null, reason: 'Refazer esta cena precisa do Replicate conectado.' };
    } else if (input.engine === 'replicate' && !input.sceneEntry) {
      redo = { available: false, usd: null, reason: 'O modelo de cena deste vídeo não está mais ativo no catálogo.' };
    } else if (input.engine === 'replicate' && input.sceneEntry) {
      // o Refazer gera o quadro novo e depois o clipe, e remonta: a tela mostra a soma (16/11:
      // V-F496 mostrou 0,47, só o clipe, e custou 0,54 antes da remontagem)
      const clipe = estimateCostUsd(input.sceneEntry, { duration_s: clip.dur_s, resolution: input.sceneResolution });
      // quadro sem preço ou sem modelo: sem estimativa, em vez de um total menor que o real
      // (undefined = quem chamou não informa o quadro)
      const quadro = input.keyframeEntry === undefined ? 0
        : input.keyframeEntry ? estimateCostUsd(input.keyframeEntry, {}) : -1;
      const usd = clipe > 0 && quadro >= 0 && !(input.keyframeEntry && quadro === 0) ? clipe + quadro + remontagem : 0;
      redo = { available: true, usd: usd > 0 ? round(usd) : null, reason: null };
    } else {
      redo = { available: true, usd: null, reason: null }; // créditos Higgsfield: sem preço em US$
    }
    // a remontagem depois da troca roda no sandbox do Higgsfield (com o login) ou no
    // servidor pelo Replicate (16/11): Corrigir e Refazer já exigem o Replicate sem o
    // login, então não há bloqueio a mais aqui
    for (const s of scope) out[String(s)] = { edit, redo, scope };
  }
  return out;
}

export { NO_SCENES };

/** "Estimativa: até US$ X" (como o GenerationGate) ou o aviso sem preço — nunca bloqueia. */
export function estimateLabel(usd: number | null | undefined): string {
  if (typeof usd !== 'number' || !(usd > 0)) return 'Preço a confirmar';
  return `Estimativa: até US$ ${usd.toFixed(2).replace('.', ',')}`;
}

/** Valida o pedido; devolve a frase de erro ou null. */
export function validateSceneEditRequest(kind: unknown, prompt: unknown): string | null {
  if (kind !== 'edit' && kind !== 'redo') return "kind deve ser 'edit' ou 'redo'.";
  const p = typeof prompt === 'string' ? prompt.trim() : '';
  if (p.length > EDIT_PROMPT_MAX) return `Descreva a mudança em até ${EDIT_PROMPT_MAX} caracteres.`;
  if (kind === 'edit' && p.length < EDIT_PROMPT_MIN) return 'Diga o que mudar na cena.';
  return null;
}

/**
 * Lista de clipes da montagem com o da âncora trocado (o clipe novo só entra
 * em artifacts.videos quando o final novo fica pronto).
 */
export function withClip(videos: ClipArt[], clip: ClipArt): ClipArt[] {
  return videos.map((v) => (v.shot === clip.shot ? clip : v));
}

/**
 * Aplica o resultado de uma edição pronta: troca o clipe em videos e mexe na
 * pilha de versões (edit/redo empilha o anterior; undo desempilha).
 */
export function applyClipSwap(
  videos: ClipArt[], versions: Record<string, ClipArt[]>, clip: ClipArt, kind: EditKind,
): { videos: ClipArt[]; versions: Record<string, ClipArt[]> } {
  const key = String(clip.shot);
  const stack = [...(versions[key] ?? [])];
  const current = videos.find((v) => v.shot === clip.shot);
  if (kind === 'undo') stack.pop();
  else if (current) stack.push(current);
  return { videos: withClip(videos, clip), versions: { ...versions, [key]: stack } };
}

/** Linha do prompt de movimento com o ajuste do refazer (cena k dentro do grupo). */
export function redoAdjustment(scope: number[], shot: number, prompt: string): string {
  const p = prompt.trim();
  if (!p) return '';
  const k = scope.indexOf(shot);
  return scope.length > 1 && k >= 0 ? `Adjustment for scene ${k + 1}: ${p}` : `Adjustment: ${p}`;
}
