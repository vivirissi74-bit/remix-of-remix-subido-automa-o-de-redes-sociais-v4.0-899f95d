// ---------------------------------------------------------------------------
// "Melhorar um vídeo" em andamento: a frase de status do cartão (regra
// "Carregamento e confirmação": trabalho longo mostra a etapa no próprio item).
// Lê o que o motor grava em artifacts.remake (director-advance, stepRemake).
// ---------------------------------------------------------------------------

type RemakeState = {
  done?: string[];
  pending?: { stage?: string } | null;
  normalizando?: unknown;
  tts?: { path?: string } | null;
};

const ETAPA: Record<string, string> = {
  person: "Trocando a pessoa do vídeo",
  visual: "Editando a cena",
  speech: "Gravando a fala nova",
  translate: "Traduzindo a fala",
};

/** Frase da etapa atual, ou null quando não é um remake ativo. */
export function remakeProgress(job: {
  status: string;
  config?: { mode?: string } | null;
  artifacts?: unknown;
}): string | null {
  if (job.config?.mode !== "remake") return null;
  if (["done", "failed", "canceled", "publishing"].includes(job.status)) return null;
  const state = ((job.artifacts ?? {}) as { remake?: RemakeState }).remake;
  const feitas = state?.done?.length ?? 0;
  const prontas =
    feitas > 0 ? ` ${feitas} ${feitas === 1 ? "etapa pronta" : "etapas prontas"}.` : "";
  const tempo = " Leva alguns minutos; pode sair da tela.";
  if (job.status === "muxing") return `Juntando o som e a legenda.${prontas}`;
  if (job.status === "queued") return "Na fila para começar.";
  if (state?.normalizando)
    return `Preparando o vídeo enviado (acertando a rotação do celular).${tempo}`;
  const etapa = state?.pending?.stage ? ETAPA[state.pending.stage] : null;
  if (etapa) return `${etapa}.${prontas}${tempo}`;
  if (state?.tts && !state.tts.path) return `Gravando a fala nova.${prontas}${tempo}`;
  return `Enviando para a próxima etapa.${prontas}`;
}
