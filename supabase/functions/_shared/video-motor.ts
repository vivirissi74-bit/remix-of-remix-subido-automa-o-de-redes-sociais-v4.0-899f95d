// _shared/video-motor.ts: decisões puras do motor de vídeo (director-advance).
// Sem rede e sem banco: é o que os testes conferem.

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});

/**
 * Há geração paga deste vídeo rodando no provedor? Quadros, cenas e cena extra
 * ficam em listas (pending_kf, pending_vid, pending_ab); remake, avatar e agente
 * guardam uma pendência só (`pending`). Com algo no ar o motor não falha o vídeo
 * por causa do teto: recolhe o que já foi pago e só deixa de enviar o resto.
 */
export function geracaoPagaNoAr(artifacts: unknown): boolean {
  const a = obj(artifacts);
  for (const k of ['pending_kf', 'pending_vid', 'pending_ab']) {
    if (Array.isArray(a[k]) && (a[k] as unknown[]).length > 0) return true;
  }
  for (const k of ['remake', 'avatar', 'agent']) {
    if (obj(a[k]).pending) return true;
  }
  return false;
}

/** Sem tick há mais tempo que isto, o vídeo estava parado (falha, aprovação ou fila). */
export const PAUSA_DO_MOTOR_MS = 10 * 60_000;
/** O motor avança um vídeo por passada, uma passada por minuto, em rodízio. */
export const PASSADA_DO_MOTOR_MS = 60_000;

/**
 * Quanto tempo sem tick conta como pausa. Com muitos vídeos ativos o rodízio
 * demora a voltar ao mesmo vídeo (um por passada): com mais de 10 ativos, 10 min
 * sem tick é só a fila andando, não uma pausa. O limite dobra a volta do rodízio.
 */
export function pausaDoMotorMs(ativos = 1): number {
  const volta = Math.max(1, Math.floor(ativos)) * PASSADA_DO_MOTOR_MS;
  return Math.max(PAUSA_DO_MOTOR_MS, 2 * volta);
}

/**
 * O motor está pegando este vídeo depois de uma pausa? `claimed_at` é o último
 * tick. Nunca tocado (null) ou tocado há mais que a pausa (que cresce com o
 * número de vídeos ativos): começou agora, foi retomado depois de falhar ou saiu
 * da espera de aprovação. É quando `artifacts.retomado_em` é gravado. Sem a
 * escala por ativos, o carimbo era regravado a cada volta do rodízio e a tela
 * zerava o "Em produção há…".
 */
export function voltouDePausa(claimedAt: string | null | undefined, agoraMs: number, ativos = 1): boolean {
  if (!claimedAt) return true;
  const ultimo = Date.parse(claimedAt);
  return !Number.isFinite(ultimo) || agoraMs - ultimo > pausaDoMotorMs(ativos);
}

/** Códigos estáveis de falha que "Retomar produção" não resolve (artifacts.nao_retomavel.codigo). */
export const NAO_RETOMAVEL = { falaNaoCabe: 'fala_nao_cabe' } as const;

/**
 * Ids das predições do Replicate que um job deixou rodando: todo `rp_id` dos
 * artefatos (quadros, cenas, A/B, montagem, legenda, STT, edição de cena) e a
 * etapa paga do remake (`pending.id` com stage visual/person).
 */
export function prediccoesDoJob(artifacts: unknown): string[] {
  const ids = new Set<string>();
  const visitar = (v: unknown, profundidade: number) => {
    if (!v || typeof v !== 'object' || profundidade > 6) return;
    if (Array.isArray(v)) { for (const x of v) visitar(x, profundidade + 1); return; }
    const o = v as Record<string, unknown>;
    if (typeof o.rp_id === 'string' && o.rp_id) ids.add(o.rp_id);
    if ((o.stage === 'visual' || o.stage === 'person') && typeof o.id === 'string' && o.id) ids.add(o.id);
    for (const x of Object.values(o)) visitar(x, profundidade + 1);
  };
  visitar(artifacts, 0);
  return [...ids];
}
