import {
  JOB_STATUSES,
  JOB_STATUS_LABELS,
  type GenerationJob,
  type JobStatus,
} from "@/hooks/use-generation-jobs";

// ---------------------------------------------------------------------------
// Leitura do estado de uma geração em quatro etapas — Planejar → Escrever →
// Avaliar → Pronto (a última se chama "Finalizar" enquanto a peça é adaptada
// aos canais) — e na fração percorrida da esteira. Sem JSX: alimenta o
// anel e os segmentos de job-progress.tsx (separado por causa do Fast Refresh).
// ---------------------------------------------------------------------------

export const STAGES = ["plan", "write", "judge", "ready"] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABELS: Record<Stage, string> = {
  plan: "Planejar",
  write: "Escrever",
  judge: "Avaliar",
  ready: "Pronto",
};

const STAGE_OF_STATUS: Record<JobStatus, Stage> = {
  created: "plan",
  classifying: "plan",
  awaiting_angle: "plan",
  retrieving: "plan",
  researching: "plan",
  generating: "write",
  rewriting: "write",
  linting: "judge",
  grounding: "judge",
  judging: "judge",
  // a avaliação já passou: adaptar aos canais e pedir as imagens é o fecho.
  // Ficava em "judge", e a tela dizia "Avaliando" sobre "adaptando aos canais".
  adapting: "ready",
  awaiting_review: "ready",
  done: "ready",
  failed: "plan",
  cancelled: "plan",
};

/**
 * Rótulo do segmento na tela. A última etapa só é "Pronto" quando a peça está
 * pronta; enquanto ela roda (status `adapting`), é "Finalizar".
 */
export function stageLabel({ stage, state }: StageView): string {
  return stage === "ready" && state === "running" ? "Finalizar" : STAGE_LABELS[stage];
}

export type StageState = "pending" | "running" | "waiting" | "done" | "failed" | "stopped";

export interface StageView {
  stage: Stage;
  state: StageState;
}

const LACO_DE_REVISAO: JobStatus[] = ["generating", "rewriting", "linting", "grounding", "judging"];

/**
 * A revisão já avaliou uma vez e pediu ajuste: a geração volta a escrever, mas a
 * barra não pode andar para trás (relato do Samuel, 12/11/2026: 89% → 45% sem
 * aviso). Nesse laço a etapa mostrada fica em "Avaliar" e o detalhe diz o porquê.
 */
export function emAjuste(job: GenerationJob): boolean {
  return Boolean(job.timings?.judging) && LACO_DE_REVISAO.includes(job.status);
}

/** Etapa onde uma geração parada (falha/cancelada) estava, pela telemetria. */
function stoppedStage(job: GenerationJob): Stage {
  const t = job.timings ?? {};
  if (t.adapting) return "ready";
  if (t.generating) return "judge";
  if (t.retrieving || t.classifying) return "write";
  return "plan";
}

/** Etapa atual e estado de cada uma das quatro. */
export function stageViews(job: GenerationJob): StageView[] {
  const terminal = job.status === "failed" || job.status === "cancelled";
  const current = terminal
    ? stoppedStage(job)
    : emAjuste(job)
      ? "judge"
      : STAGE_OF_STATUS[job.status];
  const currentIndex = STAGES.indexOf(current);
  const currentState: StageState =
    job.status === "done"
      ? "done"
      : job.status === "failed"
        ? "failed"
        : job.status === "cancelled"
          ? "stopped"
          : job.status === "awaiting_angle" || job.status === "awaiting_review"
            ? "waiting"
            : "running";
  return STAGES.map((stage, index) => ({
    stage,
    state: index < currentIndex ? "done" : index === currentIndex ? currentState : "pending",
  }));
}

/** Fração percorrida da esteira (0–1), pela posição do status na sequência. */
export function pipelineFraction(job: GenerationJob): number {
  if (job.status === "done") return 1;
  if (job.status === "failed" || job.status === "cancelled") {
    const views = stageViews(job);
    const doneCount = views.filter((v) => v.state === "done").length;
    return doneCount / STAGES.length;
  }
  const last = JOB_STATUSES.indexOf("awaiting_review");
  let index = JOB_STATUSES.indexOf(job.status);
  // no ajuste pedido pela revisão a barra para onde estava (não volta para
  // "escrever"). O piso é `rewriting`, o status mais adiantado do laço: com o
  // piso em `judging` a barra recuava de 82% (reescrevendo) para 73% (gerando).
  if (emAjuste(job)) index = Math.max(index, JOB_STATUSES.indexOf("rewriting"));
  return Math.max(0, Math.min(1, index / last));
}

/** Título curto do momento da geração (o que está acontecendo agora). */
/** Pedido feito ao Claude da assinatura, pelo conector personalizado (Criar). */
export function withClaude(job: GenerationJob): boolean {
  const t = job.timings as { pedido_claude?: { origem?: string } } | null;
  return (
    t?.pedido_claude?.origem === "criar" &&
    (job.status === "created" || job.status === "generating")
  );
}

/** Título de cada etapa em andamento: o mesmo passo que o detalhe descreve. */
const TITLE_OF_STAGE: Record<Stage, string> = {
  plan: "Planejando",
  write: "Escrevendo",
  judge: "Avaliando",
  ready: "Finalizando",
};

export function stageTitle(job: GenerationJob): string {
  if (withClaude(job)) return "Com o seu Claude";
  switch (job.status) {
    case "done":
      return "Pronta";
    case "failed":
      return "A criação parou";
    case "cancelled":
      return "Geração cancelada";
    case "awaiting_angle":
      return "Escolha o ângulo";
    case "awaiting_review":
      return "Em revisão";
    default: {
      if (emAjuste(job)) return "Ajustando";
      const stage = STAGE_OF_STATUS[job.status];
      return TITLE_OF_STAGE[stage];
    }
  }
}

/** Detalhe de uma linha sob o título: o passo fino em andamento. */
export function stageDetail(job: GenerationJob): string | null {
  if (withClaude(job))
    return "Abra o Claude com o pedido pronto. Ele escreve pelo conector personalizado e a peça aparece aqui.";
  if (emAjuste(job)) {
    const ajuste = Math.min(Math.max(job.attempt, 1), 2);
    return job.status === "judging"
      ? `avaliando de novo depois do ajuste ${ajuste} de 2`
      : `a revisão pediu ajustes no texto · ajuste ${ajuste} de 2`;
  }
  if (job.status === "done" || job.status === "failed" || job.status === "cancelled") return null;
  if (job.status === "awaiting_angle") return "a geração continua depois da sua escolha";
  if (job.status === "awaiting_review") return "revise a peça na Biblioteca";
  return JOB_STATUS_LABELS[job.status];
}

/**
 * Estado em que a geração não anda mais sozinha: a tela para de perguntar ao
 * servidor a cada poucos segundos (o Realtime segue avisando mudanças).
 */
export function paraDeAcompanhar(status: GenerationJob["status"] | undefined): boolean {
  return (
    status === "awaiting_review" ||
    status === "done" ||
    status === "failed" ||
    status === "cancelled"
  );
}
