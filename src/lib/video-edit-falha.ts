import { formatCusto } from "@/lib/custo-em-real";

// ---------------------------------------------------------------------------
// "Editar com Claude": o que a faixa diz quando a edição falha, quando falta
// conectar um provedor e quanto cada botão gasta antes do clique. Puro, sem
// rede (testado em video-edit-falha.test.ts). O texto cru do provedor fica só
// em artifacts.last_error e nos logs; aqui sai uma frase e o próximo passo.
// ---------------------------------------------------------------------------

/** Provedores que a faixa sabe mandar conectar (ids de src/lib/integrations.ts). */
export type ConexaoDoEditor = "higgsfield" | "elevenlabs" | "render_worker";

export const NOME_DA_CONEXAO: Record<ConexaoDoEditor, string> = {
  higgsfield: "Higgsfield",
  elevenlabs: "ElevenLabs",
  render_worker: "render de vídeo",
};

/**
 * Etapas que o motor grava em artifacts.step (EditStep em
 * supabase/functions/_shared/video-edit-engine.ts; mesmas chaves na migration 0031).
 */
export const ETAPA_DA_EDICAO: Record<string, string> = {
  preparar: "preparar o vídeo",
  transcrever: "transcrever a fala",
  pesquisar: "pesquisar o assunto",
  planejar: "montar o plano",
  sugerir: "escolher as melhorias",
  editar: "editar o vídeo",
  motion: "aplicar os efeitos",
  conferir: "conferir o resultado",
};

/** Frases que o motor grava em `error` (EDIT_FAILED e QA_FAILED do motor). */
const EDIT_FAILED = "A edição não deu certo. O vídeo original continua igual.";
const QA_FAILED = "A edição não passou na conferência. O vídeo original continua igual.";
const DE_NOVO = "Tente de novo. O original não mudou.";

export interface FalhaDaEdicao {
  frase: string;
  /** vazio quando a frase já diz o que fazer */
  proximo: string;
  conectar?: ConexaoDoEditor;
}

export interface EdicaoComFalha {
  error: string | null;
  qa?: unknown;
  artifacts?: { last_error?: string; step?: { name?: string } | null } | null;
}

const naoConectado = (texto: string): ConexaoDoEditor | null => {
  const falta = /conect|not[_ ]?connected|unauthori[sz]ed|\b401\b|invalid[_ ]api[_ ]key/i.test(
    texto,
  );
  if (!falta) return null;
  if (/eleven|\bstt\b/i.test(texto)) return "elevenlabs";
  if (/higgsfield/i.test(texto)) return "higgsfield";
  if (/render de vídeo|render_not_connected|render-worker sem/i.test(texto)) return "render_worker";
  return null;
};

/** Quem ficou sem crédito, pelo rastro técnico; null = não foi crédito. */
const semCredito = (texto: string): string | null | false => {
  if (!/credit|crédito|saldo|balance|quota|insufficient|\b402\b|payment required/i.test(texto)) {
    return false;
  }
  // caminho antigo (a API saiu do produto): tentar de novo já usa o caminho novo
  if (/anthropic/i.test(texto)) return false;
  if (/eleven|\bstt\b/i.test(texto)) return "ElevenLabs";
  if (/higgsfield|sandbox/i.test(texto)) return "Higgsfield";
  if (/worker|modal/i.test(texto)) return "render de vídeo";
  return null;
};

/** O que a conferência mediu, em palavras simples. */
export function motivosDaConferencia(qa: unknown): string[] {
  const q = (qa ?? {}) as { checks?: unknown; notes?: unknown };
  const lista = [
    ...(Array.isArray(q.checks) ? q.checks : []),
    ...(Array.isArray(q.notes) ? q.notes : []),
  ].map(String);
  const motivos = new Set<string>();
  for (const item of lista) {
    if (/loudness|lufs|volume/i.test(item)) motivos.add("o volume da fala ficou fora do padrão");
    else if (/dura[cç][aã]o/i.test(item)) motivos.add("a duração saiu diferente do esperado");
    else if (/sem [áa]udio/i.test(item)) motivos.add("o vídeo saiu sem som");
    else if (item.trim()) motivos.add("a imagem final teve um defeito");
  }
  return [...motivos];
}

const juntar = (itens: string[]) =>
  itens.length <= 1 ? (itens[0] ?? "") : `${itens.slice(0, -1).join(", ")} e ${itens.at(-1)}`;

/** Uma frase e o próximo passo para uma edição que falhou. */
export function falhaDaEdicao(edit: EdicaoComFalha): FalhaDaEdicao {
  const erro = edit.error?.trim() ?? "";
  const tecnico = edit.artifacts?.last_error ?? "";
  const rastro = `${erro} ${tecnico}`;

  // sem crédito vem antes: o 401 de cota estourada não é falta de conexão
  const credito = semCredito(tecnico);
  if (credito !== false) {
    return {
      frase: `${credito ? `O ${credito}` : "O provedor"} ficou sem crédito no meio da edição.`,
      proximo: "Recarregue os créditos na conta dele e tente de novo. O original não mudou.",
    };
  }

  const conectar = naoConectado(rastro);
  if (conectar) {
    const nome = NOME_DA_CONEXAO[conectar];
    return {
      frase: `A edição parou porque o ${nome} não está conectado.`,
      proximo: `Conecte o ${nome} e tente de novo. O original não mudou.`,
      conectar,
    };
  }

  const qa = (edit.qa ?? null) as { ok?: unknown } | null;
  if (erro === QA_FAILED || (qa && qa.ok === false && (!erro || erro === EDIT_FAILED))) {
    const motivos = motivosDaConferencia(edit.qa);
    return {
      frase: motivos.length
        ? `A versão nova não passou na conferência: ${juntar(motivos)}.`
        : "A versão nova não passou na conferência.",
      proximo: DE_NOVO,
    };
  }

  if (/upload[:\s]*\d{3}|\bupload\b.*(falh|fail|error|erro)|signUpload/i.test(tecnico)) {
    return { frase: "Não deu para salvar o vídeo editado.", proximo: DE_NOVO };
  }

  // frase que o motor já escreveu para a pessoa (vigia, prazo do Claude, motivo do render)
  if (erro && erro !== EDIT_FAILED && erro !== QA_FAILED) {
    return { frase: erro, proximo: /de novo/i.test(erro) ? "" : DE_NOVO };
  }

  const etapa = ETAPA_DA_EDICAO[edit.artifacts?.step?.name ?? ""];
  return {
    frase: etapa ? `A edição não deu certo ao ${etapa}.` : "A edição não deu certo.",
    proximo: DE_NOVO,
  };
}

export interface BloqueioDoEditor {
  frase: string;
  conectar: ConexaoDoEditor;
}

/** Erro de uma ação do editor que pede conectar um provedor: vira linha fixa na faixa. */
export function bloqueioDoEditor(
  code: string | null | undefined,
  message?: string | null,
): BloqueioDoEditor | null {
  const conexao: ConexaoDoEditor | null =
    code === "higgsfield_not_connected"
      ? "higgsfield"
      : code === "elevenlabs_not_connected"
        ? "elevenlabs"
        : code === "render_not_connected"
          ? "render_worker"
          : code === "not_connected"
            ? naoConectado(`not_connected ${message ?? ""}`)
            : null;
  if (!conexao) return null;
  const frase: Record<ConexaoDoEditor, string> = {
    higgsfield: "Falta conectar o Higgsfield: é nele que o vídeo é editado.",
    elevenlabs: "Falta conectar o ElevenLabs: é ele que transcreve a fala do vídeo.",
    render_worker: "Falta conectar o render de vídeo para aplicar os efeitos de motion.",
  };
  return { frase: frase[conexao], conectar: conexao };
}

// ── custo antes do clique ────────────────────────────────────────────────────

/** Scribe v2 da ElevenLabs, preço do catálogo: US$ 0,0000611 por segundo. */
export const SCRIBE_USD_POR_S = 0.0000611;

/** Abrir o editor: transcrição (ElevenLabs) + quadros no sandbox (créditos do Higgsfield). */
export function custoDeAbrir(duracaoS?: number | null): string {
  const scribe =
    duracaoS && duracaoS > 0
      ? `cerca de ${formatCusto(duracaoS * SCRIBE_USD_POR_S)}`
      : `menos de ${formatCusto(0.01)} por minuto`;
  return `ElevenLabs Scribe · ${scribe} + créditos do Higgsfield`;
}

/** Pedir ao Claude: a assinatura da pessoa; sem transcrição, ela entra antes. */
export function custoDoPedido(semTranscricao: boolean): string {
  return semTranscricao
    ? "Gemini 3.8 Flash incluso · usa os créditos de IA do Lovable + transcrição no ElevenLabs (centavos)"
    : "Gemini 3.8 Flash incluso · usa os créditos de IA do Lovable";
}

/**
 * Aplicar: a edição roda no sandbox do Higgsfield (créditos, sem preço em dólar);
 * efeitos de motion somam a estimativa do render. Sem número, "Sem estimativa".
 */
export function custoDoAplicar(usd: number | null | undefined): string {
  return typeof usd === "number" && Number.isFinite(usd) && usd > 0
    ? `Higgsfield (créditos) + até ${formatCusto(usd)}`
    : "Higgsfield (créditos) · Sem estimativa";
}

// ── espera ───────────────────────────────────────────────────────────────────

/** Quanto costuma levar cada fase, para a linha de espera. */
export function tempoEsperado(status: string, comMotion = false): string {
  if (status === "analyzing") return "Leva cerca de 30 s a 2 min.";
  if (status === "queued" || status === "rendering") {
    return comMotion ? "Com efeitos de motion, leva de 3 a 10 min." : "Leva cerca de 1 a 3 min.";
  }
  if (status === "checking") return "Leva alguns segundos.";
  return "";
}

/** "1,4 MB", "180 MB": tamanho do arquivo na linha de envio. */
export function tamanhoDoArquivo(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1).replace(".", ",") : Math.round(mb)} MB`;
}
