// ---------------------------------------------------------------------------
// O vídeo do fluxo de hoje aberto na página própria (plano da linha do tempo,
// seção 15): o mesmo JobCard do painel, com o palco em cima e as cenas numa
// fileira embaixo. Aqui só o que a fileira e o "Baixar" decidem, puro e com
// teste (video-na-pagina.test.ts). Nada aqui grava ou gera: abrir é só leitura.
// ---------------------------------------------------------------------------

import { editedIsCurrent } from "@/components/video/publish-version";
import { relogio } from "@/lib/linha-da-tela";

/** O "+" no fim da fileira de um vídeo pronto: aparece desabilitado, com este motivo. */
export const MOTIVO_SEM_CENA_NOVA =
  "Acrescentar cenas a um vídeo pronto ainda não está disponível.";

/**
 * Sob a fileira do vídeo que ainda está sendo feito (as cenas aparecem prontas, uma a uma).
 * Não promete mudar a cena: o que cada cena aceita só se sabe com o vídeo pronto (o
 * servidor pode não oferecer nenhuma troca, ex.: Higgsfield sem o Replicate); o pedido do
 * vídeo inteiro existe sempre.
 */
export const FRASE_CENAS_EM_PRODUCAO = "Dá para pedir mudanças quando o vídeo terminar.";

/** Montado, esperando a pessoa aprovar o som (o cartão mostra o "Aprovar"). */
export const FRASE_CENAS_AO_APROVAR = "Dá para pedir mudanças depois que você aprovar o som.";

/**
 * Vídeo pronto com alguma cena que aceita corrigir ou refazer: a cena escolhida abre
 * "O que mudar na cena N", com o custo.
 */
export const FRASE_MUDAR_CENA =
  "Para mudar uma cena, toque nela e escreva em “O que mudar na cena”, logo abaixo.";

/** Vídeo pronto sem troca de cena (nenhuma aceita agora, ou o servidor ainda não disse). */
export const FRASE_MUDAR_VIDEO =
  "Para mudar o vídeo, escreva em “O que mudar neste vídeo”, logo abaixo.";

/** Vídeo pronto com 2 cenas ou mais: o que ainda não existe neste tipo de vídeo. */
export const FRASE_ORDEM_FIXA = "Mudar a ordem ou apagar cenas ainda não é possível neste vídeo.";

/** Sob a fileira do vídeo sem cenas separadas (o bloco de edição fica logo abaixo). */
export const FRASE_SEM_CENAS =
  "Este vídeo veio pronto e não tem cenas separadas. Para mudar, use “O que mudar neste vídeo”, logo abaixo.";

type ArtifactsDoArquivo = {
  final?: string | null;
  edited?: { path?: string; source_final?: string; edit_id?: string } | null;
  final_rebuilding?: unknown;
};

/**
 * O arquivo que "Baixar" entrega: o que o palco toca. A versão editada, quando
 * ela vale para o final de agora (a mesma regra de publicar); senão o final.
 * null = ainda não há vídeo pronto.
 */
export function arquivoParaBaixar(artifacts: ArtifactsDoArquivo | null | undefined): string | null {
  const a = artifacts ?? {};
  const final = a.final || null;
  if (!final) return null;
  if (editedIsCurrent({ final, edited: a.edited ?? null, final_rebuilding: a.final_rebuilding })) {
    return a.edited?.path || final;
  }
  return final;
}

/** Segundos dos clipes guardados (cada clipe uma vez); null sem nenhum com duração. */
export function segundosDosClipes(
  videos: readonly { dur_s?: number | null }[] | null | undefined,
): number | null {
  const durs = (videos ?? [])
    .map((v) => v?.dur_s)
    .filter((d): d is number => typeof d === "number" && Number.isFinite(d) && d > 0);
  if (!durs.length) return null;
  return durs.reduce((t, d) => t + d, 0);
}

/**
 * O resumo ao lado de "Linha do tempo": "3 cenas · 0:15", "1 cena", ou
 * "vídeo pronto" no vídeo sem cenas separadas. null = nada a resumir.
 */
export function resumoDaFileira(input: {
  cenas: number;
  segundos: number | null;
  temFinal: boolean;
}): string | null {
  const { cenas, segundos, temFinal } = input;
  if (cenas > 0) {
    const n = `${cenas} ${cenas === 1 ? "cena" : "cenas"}`;
    return segundos != null && segundos > 0 ? `${n} · ${relogio(segundos)}` : n;
  }
  return temFinal ? "vídeo pronto" : null;
}

/** O que a fileira mostra além dos cards de cena. */
export function extrasDaFileira(input: { cenas: number; temFinal: boolean; status: string }): {
  /** card "Vídeo inteiro" (com cenas) ou "Vídeo original" (sem cenas) */
  cartaoDoVideo: "inteiro" | "original" | null;
  /** o "+" desabilitado, com o motivo, no fim da fileira de um vídeo pronto */
  maisDesabilitado: boolean;
  /** a frase do vídeo sem cenas separadas (só quando o bloco de edição aparece) */
  semCenas: boolean;
} {
  const { cenas, temFinal, status } = input;
  const pronto = status === "done" && temFinal;
  return {
    cartaoDoVideo: temFinal ? (cenas > 0 ? "inteiro" : "original") : null,
    maisDesabilitado: pronto,
    semCenas: pronto && cenas === 0,
  };
}

/** Estados em que a fileira não diz nada: o cartão já mostra o motivo e o próximo passo. */
const SEM_FRASE = new Set(["failed", "canceled", "publishing"]);

/**
 * A frase sob a fileira do vídeo do fluxo de hoje (o Diretor: "Vídeo comigo nas cenas",
 * com as cenas no Replicate ou no Higgsfield), com o que dá para fazer nas cenas agora.
 * Esse vídeo não é de linha do tempo: a ordem e o apagar ainda não existem nele (plano da
 * linha do tempo, seção 15, lote 3); mudar uma cena é o "O que mudar na cena" do vídeo
 * pronto. Acrescentar é o "Adicionar cena" do fim da fileira, que já diz o que faz. null =
 * nada a dizer (sem cenas, parado, cancelado ou publicando).
 */
export function fraseDaFileira(input: {
  cenas: number;
  status: string;
  temFinal: boolean;
  /** alguma cena aceita corrigir ou refazer agora (o que o servidor disse de cada cena) */
  cenaEditavel: boolean;
  /**
   * o botão da fileira: "criar" = "Editar na linha do tempo" (vídeo novo editável cena a
   * cena); "abrir" = a cópia editável já existe. null = sem botão (não dá, ou não é a pessoa)
   */
  linhaDoTempo?: "criar" | "abrir" | null;
  /** por que este vídeo não abre na linha do tempo (montagem antiga, limites); null = não diz */
  semLinha?: string | null;
}): string | null {
  const { cenas, status, temFinal, cenaEditavel, linhaDoTempo = null, semLinha = null } = input;
  if (cenas < 1 || SEM_FRASE.has(status)) return null;
  if (status === "awaiting_audio_approval") return FRASE_CENAS_AO_APROVAR;
  if (status !== "done") return FRASE_CENAS_EM_PRODUCAO;
  if (!temFinal) return null;
  if (linhaDoTempo === "abrir") return FRASE_JA_NA_LINHA;
  if (linhaDoTempo === "criar") return FRASE_EDITAR_NA_LINHA;
  const mudar = cenaEditavel ? FRASE_MUDAR_CENA : FRASE_MUDAR_VIDEO;
  const depois = semLinha ?? (cenas >= 2 ? FRASE_ORDEM_FIXA : null);
  return depois ? `${mudar} ${depois}` : mudar;
}

// ── "Editar na linha do tempo" (decisão do Samuel, 24/11/2026) ───────────────
// O vídeo do Diretor pronto vira um vídeo NOVO de linha do tempo, uma cena por clipe
// (`linha_do_classico` no video-remake). O original fica como está; a trilha não vai junto.
// Aqui: se dá (a mesma regra do servidor, que confere de novo), o custo e o tempo que a
// confirmação mostra antes do clique.

/** Vídeo pronto com o botão: o que ele faz. */
export const FRASE_EDITAR_NA_LINHA =
  "Para mover, apagar, gerar de novo ou mudar um detalhe de cada cena, use “Editar na linha do tempo”: ele cria um vídeo novo editável cena a cena, e este fica como está.";

/** A cópia editável já existe: o botão abre ela. */
export const FRASE_JA_NA_LINHA =
  "Este vídeo já tem uma cópia editável cena a cena na linha do tempo.";

/** As mesmas frases de recusa do servidor (video-remake/linha.ts). */
export const MSG_MONTAGEM_ANTIGA =
  "Este vídeo foi montado de um jeito antigo, sem guardar cada cena com a fala: as cenas não se separam na linha do tempo.";

/** Teto da linha do tempo (o mesmo LIMITES_DA_LINHA do servidor). */
const LIMITE_DE_CENAS = 10;
const LIMITE_DE_SEGUNDOS = 90;

/**
 * Preços do acabamento de cada cena e da junção, os do catálogo do motor: o cog-ffmpeg
 * (legenda, volume e tamanho, US$ 0,005 por execução), a transcrição da fala (Scribe v2,
 * US$ 0,0000611 por segundo) e o util_concat da junção (US$ 0,002).
 */
export const USD_ACABAMENTO_POR_CENA = 0.005;
export const USD_TRANSCRICAO_POR_SEGUNDO = 0.0000611;
export const USD_JUNCAO = 0.002;
/**
 * Tempo de cada cena com o app aberto: transcrição, legenda e conclusão, um passo por
 * batida do motor (~1 min cada); a junção leva mais ~2 min.
 */
export const MINUTOS_POR_CENA = 4;
export const MINUTOS_DA_JUNCAO = 2;

type ClipeDoDiretor = { shot: number; path: string; dur_s: number; members?: number[] };
type MontadoDoDiretor = { shot: number; path: string; src?: string };

export type EdicaoNaLinha =
  | {
      pode: true;
      /** segundos de cada cena (uma por clipe, na ordem) */
      cenas: number[];
      /** quantas têm fala com legenda (a transcrição é paga por segundo) */
      segundosComLegenda: number;
      /** as cenas foram feitas no Higgsfield: refazer e mudar usam os modelos do Replicate */
      higgsfield: boolean;
      /** o original tem trilha: ela não vai junto */
      trilha: boolean;
      /** o original tem edição do Claude da pessoa: ela não vai junto (a cópia parte das cenas) */
      editado: boolean;
    }
  | { pode: false; motivo: string | null };

const objeto = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};
const listaDe = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/**
 * Este vídeo do Diretor abre na linha do tempo? A regra do servidor (planoDaLinhaDoClassico):
 * pronto, sem modo (vídeo de cenas do Diretor), uma cena por clipe de âncora, cada uma com o
 * clipe montado com a fala, até 10 cenas e 1:30. `motivo` null = não se aplica (em produção,
 * outro tipo de vídeo): a fileira diz o de sempre.
 */
export function edicaoNaLinha(job: {
  status: string;
  config?: unknown;
  artifacts?: unknown;
  brief?: unknown;
  plan?: unknown;
}): EdicaoNaLinha {
  const config = objeto(job.config);
  const a = objeto(job.artifacts);
  if (job.status !== "done" || !a.final || config.mode || config.excluido_em) {
    return { pode: false, motivo: null };
  }
  const validos = listaDe<ClipeDoDiretor>(a.videos).filter(
    (v) => v && Number.isInteger(v.shot) && typeof v.path === "string" && Number(v.dur_s) > 0,
  );
  const deOutro = new Set(validos.flatMap((v) => (v.members ?? []).filter((m) => m !== v.shot)));
  const porCena = new Map<number, ClipeDoDiretor>();
  for (const v of validos) if (!deOutro.has(v.shot)) porCena.set(v.shot, v);
  const clipes = [...porCena.values()].sort((x, y) => x.shot - y.shot);
  if (!clipes.length) return { pode: false, motivo: null };
  if (clipes.length > LIMITE_DE_CENAS) {
    return {
      pode: false,
      motivo: `Este vídeo tem ${clipes.length} cenas; a linha do tempo aceita até ${LIMITE_DE_CENAS}.`,
    };
  }
  const total = clipes.reduce((t, v) => t + Number(v.dur_s), 0);
  if (total > LIMITE_DE_SEGUNDOS) {
    return { pode: false, motivo: "Este vídeo passa de 1:30, o tamanho máximo da linha do tempo." };
  }
  // o clipe montado com a fala de cada cena (a mesma regra de clipesReaproveitaveis)
  const montados = [
    ...listaDe<MontadoDoDiretor>(a.clipes_montados),
    ...listaDe<MontadoDoDiretor>(objeto(a.srv).clips),
  ];
  const versoes = objeto(a.video_versions);
  const temMontado = (v: ClipeDoDiretor) =>
    montados.some(
      (m) =>
        m?.shot === v.shot &&
        (m.src === v.path || (!m.src && !listaDe(versoes[String(v.shot)]).length)),
    );
  if (!clipes.every(temMontado)) return { pode: false, motivo: MSG_MONTAGEM_ANTIGA };
  const motor = [objeto(a.engine), config, objeto(job.brief)].find(
    (o) => o.engine === "higgsfield" || o.engine === "replicate",
  );
  const shots = listaDe<{ idx: number; speech?: string }>(objeto(job.plan).shots);
  const comFala = (v: ClipeDoDiretor) =>
    (v.members?.length ? v.members : [v.shot]).some((idx) =>
      Boolean(shots.find((s) => s.idx === idx)?.speech?.trim()),
    );
  const legenda = config.captions !== false;
  return {
    pode: true,
    cenas: clipes.map((v) => Math.round(Number(v.dur_s) * 10) / 10),
    segundosComLegenda: legenda
      ? clipes.filter(comFala).reduce((t, v) => t + Number(v.dur_s), 0)
      : 0,
    higgsfield: motor?.engine !== "replicate",
    trilha: Boolean(a.bed),
    editado: Boolean(objeto(a.edited).path),
  };
}

/** O custo estimado da conversão: o acabamento de cada cena, a transcrição das falas e a junção. */
export function custoDeEditarNaLinha(e: { cenas: number[]; segundosComLegenda: number }): number {
  if (!e.cenas.length) return 0;
  return (
    e.cenas.length * USD_ACABAMENTO_POR_CENA +
    e.segundosComLegenda * USD_TRANSCRICAO_POR_SEGUNDO +
    (e.cenas.length > 1 ? USD_JUNCAO : 0)
  );
}

/** Minutos até o vídeo novo ficar pronto, com o app aberto (as cenas, uma a uma, e a junção). */
export function minutosDeEditarNaLinha(cenas: number): number {
  return cenas * MINUTOS_POR_CENA + (cenas > 1 ? MINUTOS_DA_JUNCAO : 0);
}

/**
 * A cena do vídeo novo que veio do original e ainda tem o clipe e a faixa de lá (a mesma
 * regra do servidor, `veioDoClassico`): falhou no acabamento, "Tentar de novo" refaz só ele.
 */
export function cenaDaConversao(
  cena:
    | {
        veio_de?: { job_id: string; cena: number } | null;
        clipe?: string;
        com_fala?: string;
        correcao?: unknown;
        tentativa?: number;
      }
    | null
    | undefined,
): boolean {
  return Boolean(
    cena?.veio_de && cena.clipe && cena.com_fala && !cena.correcao && (cena.tentativa ?? 1) <= 1,
  );
}

/**
 * O vídeo foi excluído (a exclusão marca `config.excluido_em` e guarda a linha
 * para o centro de custos): a página diz isso em vez de mostrar o vídeo sem arquivos.
 */
export function videoExcluido(job: { config?: unknown } | null | undefined): boolean {
  const config = job?.config;
  return Boolean(
    config && typeof config === "object" && (config as { excluido_em?: unknown }).excluido_em,
  );
}

/**
 * O selo da cena na fileira: "Refeita" quando ela tem versão anterior guardada
 * (`artifacts.video_versions[<número da cena>]`, lista não vazia: a cena foi
 * corrigida ou refeita); senão "Original".
 */
export function seloDaCenaNaFileira(
  artifacts: object | null | undefined,
  numero: number,
): "Refeita" | "Original" {
  const versoes = ((artifacts as { video_versions?: unknown } | null | undefined)?.video_versions ??
    null) as Record<string, unknown> | null;
  const daCena = versoes && typeof versoes === "object" ? versoes[String(numero)] : null;
  return Array.isArray(daCena) && daCena.length > 0 ? "Refeita" : "Original";
}

/**
 * Custo de preparar o vídeo original num vídeo novo de linha do tempo: uma execução do
 * utilitário de vídeo no Replicate (US$ 0,005 no motor, `director-advance`). Dito antes do
 * clique e no detalhe da cena original.
 */
export const CUSTO_DO_PREPARO = "menos de US$ 0,01";
