// Depois de uma falha ou de um cancelamento: dá para retomar de onde parou, ou
// o pedido precisa nascer de novo? E com o que a tela de criação já abre.

/** O que estas funções leem do vídeo (um recorte de DirectorJob, para ser testável). */
export interface VideoParado {
  error?: string | null;
  brief?: { smp?: string | null; identity_id?: string | null } | null;
  config?: { mode?: string | null } | null;
  artifacts?: object | null;
}

/**
 * O erro pede um pedido novo (fala que não cabe na cena, voz ou apresentador que
 * não existe mais): retomar repetiria a mesma falha. O motor escreve "crie o
 * vídeo de novo" nesses casos e marca `artifacts.nao_retomavel` (com o código).
 */
export function erroPedeVideoNovo(job: VideoParado): boolean {
  // o motor marca o erro que retomar não resolve (ex.: codigo 'fala_nao_cabe')
  if ((job.artifacts as { nao_retomavel?: unknown } | null | undefined)?.nao_retomavel) return true;
  return /crie o v[ií]deo de novo/i.test(job.error ?? "");
}

export interface BuscaDoNovoVideo {
  rota?: "scenes" | "presenter" | "avatar" | "agent";
  modo?: "melhorar";
  brief?: string;
}

/** A busca de /videos/novo que reabre o mesmo caminho, com a ideia já escrita. */
export function buscaParaGerarDeNovo(job: VideoParado): BuscaDoNovoVideo {
  const modo = job.config?.mode;
  if (modo === "remake") return { modo: "melhorar" };
  if (modo === "avatar_video") return { rota: "avatar" };
  if (modo === "video_agent") return { rota: "agent" };
  const ideia = (job.brief?.smp ?? "").trim().slice(0, 4000);
  return {
    rota: job.brief?.identity_id ? "presenter" : "scenes",
    ...(ideia ? { brief: ideia } : {}),
  };
}
