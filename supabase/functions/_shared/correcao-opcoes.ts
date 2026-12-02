// Corrigir uma cena: as contas puras da tela (qual modelo e quanto custa), sem
// chat nem Replicate, para o video-remake (linha do tempo) e o director-advance
// (correcao.ts, que reexporta) usarem as mesmas.

import { fitsDuration, pickV2vModel } from './scene-edit.ts';
import { estimateCostUsd, fitResolution, type VideoModelEntry } from './video-catalog.ts';

const round = (n: number) => Number(n.toFixed(2));
/** "2", "2,6": a duração da cena com uma casa, sem arredondar para o limite do modelo. */
const segundos = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');

/** O modelo que corrige esta cena, ou o motivo de não haver. */
export function modeloDaCorrecao(
  entries: VideoModelEntry[], p: { dur_s: number; resolucao: string; model_id?: string | null },
): { entry: VideoModelEntry | null; motivo?: string } {
  const v2v = entries.filter((e) => e.capability === 'scene_v2v' && e.active);
  if (p.model_id) {
    const entry = v2v.find((e) => e.model_id === p.model_id);
    if (!entry) return { entry: null, motivo: `O modelo ${p.model_id} não está ativo no catálogo de edição.` };
    if (!fitsDuration(entry, p.dur_s)) {
      // a frase diz o limite que barra: o mínimo quando a cena é curta, o máximo quando é longa
      const min = entry.limits?.duration_min;
      const max = entry.limits?.duration_max ?? entry.limits?.max_duration_s;
      const limite = typeof min === 'number' && p.dur_s < min ? `a partir de ${min}` : `até ${max ?? '?'}`;
      return { entry: null, motivo: `A cena tem ${segundos(p.dur_s)} s; o ${entry.label ?? entry.model_id} aceita ${limite} s.` };
    }
    return { entry };
  }
  if (!v2v.length) {
    return { entry: null, motivo: 'Nenhum modelo de edição de vídeo ativo no catálogo. Ative um em Ajustes › Integrações › Replicate.' };
  }
  const entry = pickV2vModel(v2v, p.dur_s, p.resolucao);
  return entry ? { entry } : { entry: null, motivo: `A cena tem ${Math.round(p.dur_s)} s; nenhum modelo de edição aceita essa duração.` };
}

/** Custo da correção para a tela, sem remontagem. Sem preço: usd null ("Sem estimativa"). */
export function custoDaCorrecao(
  entries: VideoModelEntry[], p: { dur_s: number; resolucao: string; model_id?: string | null },
): { usd: number | null; model_id: string | null; motivo?: string } {
  const { entry, motivo } = modeloDaCorrecao(entries, p);
  if (!entry) return { usd: null, model_id: null, motivo };
  const usd = estimateCostUsd(entry, { duration_s: p.dur_s, resolution: fitResolution(entry.limits, p.resolucao) });
  return { usd: usd > 0 ? round(usd) : null, model_id: entry.model_id };
}

