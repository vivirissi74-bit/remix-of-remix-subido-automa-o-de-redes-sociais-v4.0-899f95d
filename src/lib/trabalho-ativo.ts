/**
 * Há trabalho em andamento nesta instância? (lentidão L4, 21/11/2026,
 * docs/diagnostico-lentidao.md). O Realtime custa CPU no backend a cada
 * assinatura, e a máquina do Lovable Cloud é pequena: o app só escuta ao vivo
 * enquanto houver algo andando (peça sendo gerada, vídeo no motor, edição,
 * roteiro aberto, modelo sendo lido). Parado, nenhuma assinatura.
 *
 * Fontes, cada uma com a sua chave (qualquer uma ligada liga o todo):
 * - "motor": a resposta de `acionar_motores` (vídeo, edição, conferência);
 * - "caixa": as linhas que o sino já lê (peça, vídeo, roteiro, avatar, voz);
 * - telas que veem o próprio trabalho (lista de vídeos, modelos, a peça aberta);
 * - aviso local: a própria aba acabou de criar ou retomar algo (`avisarTrabalho`).
 *
 * Desligou: espera `CARENCIA_MS` antes de soltar, para o evento final (pronto,
 * falhou) ainda chegar pelo canal.
 */

export const CARENCIA_MS = 90_000;
/** Quanto vale um aviso local de trabalho novo, até uma fonte confirmar. */
export const AVISO_LOCAL_MS = 3 * 60_000;

type Ouvinte = () => void;

const fontes = new Map<string, boolean>();
let avisoLocalAte = 0;
let desligouEm: number | null = null;
let ligado = false;
let timer: ReturnType<typeof setTimeout> | null = null;
const ouvintes = new Set<Ouvinte>();

function algumaFonte(agora: number): boolean {
  if (agora < avisoLocalAte) return true;
  for (const v of fontes.values()) if (v) return true;
  return false;
}

/** Recalcula o estado; agenda o fim do aviso ou da carência. */
function recalcular(agora: number = Date.now()) {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  const fonte = algumaFonte(agora);
  let novo: boolean;
  if (fonte) {
    desligouEm = null;
    novo = true;
  } else if (!ligado) {
    novo = false;
  } else {
    desligouEm ??= agora;
    novo = agora - desligouEm < CARENCIA_MS;
  }
  const proximos: number[] = [];
  if (avisoLocalAte > agora) proximos.push(avisoLocalAte - agora);
  if (novo && !fonte && desligouEm !== null) proximos.push(desligouEm + CARENCIA_MS - agora);
  if (proximos.length) {
    timer = setTimeout(() => recalcular(), Math.max(50, Math.min(...proximos)));
  }
  if (novo !== ligado) {
    ligado = novo;
    for (const o of ouvintes) o();
  }
}

/** Uma fonte diz se tem trabalho (chave estável por fonte). */
export function definirFonte(chave: string, ativo: boolean, agora?: number): void {
  if ((fontes.get(chave) ?? false) === ativo) return;
  if (ativo) fontes.set(chave, true);
  else fontes.delete(chave);
  recalcular(agora);
}

/** A própria aba começou algo agora: liga já, sem esperar o motor ou o sino. */
export function avisarTrabalho(agora: number = Date.now()): void {
  avisoLocalAte = agora + AVISO_LOCAL_MS;
  recalcular(agora);
}

export function haTrabalho(): boolean {
  return ligado;
}

export function ouvirTrabalho(ouvinte: Ouvinte): () => void {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}

/** Só para testes: volta ao estado inicial. */
export function zerarTrabalho(): void {
  fontes.clear();
  avisoLocalAte = 0;
  desligouEm = null;
  ligado = false;
  if (timer) clearTimeout(timer);
  timer = null;
}

/** Estados de peça em que a saga do Criar está rodando (espelha PROCESSING_JOB_STATUSES). */
const PECA_ANDANDO = new Set([
  "created",
  "classifying",
  "retrieving",
  "researching",
  "generating",
  "linting",
  "grounding",
  "judging",
  "rewriting",
  "adapting",
]);
/** Estados de vídeo no motor (espelha ACTIVE_STATUSES de use-director-jobs). */
const VIDEO_ANDANDO = new Set([
  "queued",
  "planning",
  "plan_ready",
  "tts",
  "keyframes",
  "videos",
  "muxing",
  "concatenating",
  "bed",
  "assembling",
  "mastering",
  "publishing",
]);

/** As linhas que o sino leu mostram algo andando? */
export function caixaTemTrabalho(linhas: {
  pieces: { status: string }[];
  videos: { status: string }[];
  roteiros: { status: string }[];
}): boolean {
  return (
    linhas.pieces.some((p) => PECA_ANDANDO.has(p.status)) ||
    linhas.videos.some((v) => VIDEO_ANDANDO.has(v.status)) ||
    linhas.roteiros.some((r) => r.status === "aberto")
  );
}
