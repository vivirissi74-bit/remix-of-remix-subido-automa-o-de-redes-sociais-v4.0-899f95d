// Quanto tempo um vídeo em produção já está rodando. Nos testes de 10/11/2026 os
// vídeos levaram de 8 a 15 min, e o OmniHuman passou de 20 min parado em "Gerando"
// sem dizer nada: quem olha o card precisa saber que está andando e se pode sair.

/** A partir daqui a produção está mais lenta que o normal (os testes ficaram em até 15 min). */
export const DEMORA_MIN = 25;

/** Frase do tempo rodando, ou null no primeiro minuto. */
export function tempoRodando(desdeIso: string, agoraMs: number): string | null {
  const desde = new Date(desdeIso).getTime();
  if (!Number.isFinite(desde)) return null;
  const min = Math.floor((agoraMs - desde) / 60_000);
  if (min < 1) return null;
  const quanto = min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
  if (min < DEMORA_MIN)
    return `Em produção há ${quanto}. Pode sair desta tela: o vídeo continua sendo feito.`;
  return (
    `Em produção há ${quanto}, mais que o normal. O provedor ainda está gerando; ` +
    "se passar de 1 hora, cancele e peça de novo."
  );
}

/** Frase quando não dá para saber de quando contar (vídeo que parou e voltou). */
export const EM_PRODUCAO_SEM_TEMPO =
  "Em produção. Pode sair desta tela: o vídeo continua sendo feito.";

/** O que a contagem lê do vídeo (um recorte de DirectorJob, para ser testável). */
export interface VideoEmProducao {
  status: string;
  created_at: string;
  updated_at?: string | null;
  claimed_at?: string | null;
  config?: { auto_approve_keyframes?: boolean; auto_approve_audio?: boolean } | null;
  artifacts?: object | null;
}

const paraMs = (valor: unknown): number | null => {
  if (typeof valor === "number" && Number.isFinite(valor)) return valor;
  if (typeof valor === "string") {
    const ms = Date.parse(valor);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
};

/** O envio mais recente ao provedor entre as pendências do vídeo (`pending_*[].submitted_at`). */
function ultimoEnvio(artifacts: Record<string, unknown>): number | null {
  let ultimo: number | null = null;
  for (const [chave, lista] of Object.entries(artifacts)) {
    if (!chave.startsWith("pending_") || !Array.isArray(lista)) continue;
    for (const item of lista) {
      const ms = paraMs((item as { submitted_at?: unknown } | null)?.submitted_at);
      if (ms != null && (ultimo == null || ms > ultimo)) ultimo = ms;
    }
  }
  return ultimo;
}

/** Etapas que só existem depois de cada parada para aprovação. */
const DEPOIS_DOS_QUADROS = ["videos", "muxing", "concatenating", "bed", "assembling", "mastering"];
const DEPOIS_DO_SOM = ["mastering"];

/**
 * De quando contar o "Em produção há…". O vídeo que esperou a aprovação dos
 * quadros de um dia para o outro, ou foi retomado depois de falhar, não está
 * "há 14 h" em produção: conta da última retomada.
 *  1. `artifacts.retomado_em` (o motor grava ao retomar ou aprovar), quando existe;
 *  2. senão, o envio mais recente ao provedor (é o que está rodando agora);
 *  3. senão, a criação, mas só se o vídeo não parou no caminho.
 * null = parou e voltou e não há como saber quando: a tela não mostra tempo.
 */
export function inicioDaContagem(job: VideoEmProducao): string | null {
  const criado = paraMs(job.created_at);
  if (criado == null) return null;
  const arts = (job.artifacts ?? {}) as Record<string, unknown>;
  const retomado = paraMs(arts.retomado_em) ?? paraMs(arts.resumed_at);
  if (retomado != null && retomado >= criado) return new Date(retomado).toISOString();
  const envio = ultimoEnvio(arts);
  if (envio != null && envio >= criado) return new Date(envio).toISOString();
  const parouNosQuadros =
    job.config?.auto_approve_keyframes === false && DEPOIS_DOS_QUADROS.includes(job.status);
  const parouNoSom = job.config?.auto_approve_audio === false && DEPOIS_DO_SOM.includes(job.status);
  if (parouNosQuadros || parouNoSom) return null;
  return job.created_at;
}

/** Na fila, o motor pega em até 1 min; nas outras etapas, cada passada dele renova o sinal. */
export const FILA_PARADA_MS = 2 * 60_000;
export const MOTOR_PARADO_MS = 6 * 60_000;

/**
 * Quando o motor deu o último sinal neste vídeo: a última passada dele
 * (`claimed_at`) ou a última gravação na linha, o que for mais novo.
 */
export function ultimoSinalDoMotor(job: VideoEmProducao): number | null {
  const sinais = [paraMs(job.claimed_at), paraMs(job.updated_at), paraMs(job.created_at)].filter(
    (ms): ms is number => ms != null,
  );
  return sinais.length ? Math.max(...sinais) : null;
}

/** O motor avança um vídeo por passada, uma passada por minuto, em rodízio. */
export const PASSADA_DO_MOTOR_MS = 60_000;

/**
 * Prazo sem sinal até contar como "motor parado". Com muitos vídeos ativos a vez
 * de cada um demora a voltar (um por passada): com 7 ou mais, 6 min sem sinal é
 * só a fila andando. O prazo cobre uma volta inteira do rodízio mais uma passada.
 */
export function prazoDoMotorParado(status: string, ativos = 1): number {
  const base = status === "queued" ? FILA_PARADA_MS : MOTOR_PARADO_MS;
  const volta = (Math.max(1, Math.floor(ativos)) + 1) * PASSADA_DO_MOTOR_MS;
  return Math.max(base, volta);
}

/**
 * Milissegundos até o vídeo contar como "motor parado" (<= 0: já está). O motor
 * passa por um vídeo ativo a cada minuto; sem sinal por mais que uma volta do
 * rodízio, em qualquer etapa ativa, quem parou foi o motor, não o provedor.
 * `ativos` = quantos vídeos estão em produção agora.
 */
export function faltaParaMotorParado(job: VideoEmProducao, agoraMs: number, ativos = 1): number {
  const sinal = ultimoSinalDoMotor(job);
  if (sinal == null) return Infinity;
  return sinal + prazoDoMotorParado(job.status, ativos) - agoraMs;
}
