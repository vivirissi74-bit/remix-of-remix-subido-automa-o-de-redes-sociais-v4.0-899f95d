// ---------------------------------------------------------------------------
// Edição com o Claude da pessoa, no estado real (17/11/2026). Caso do remix
// (edição 2f01e943): o Claude abriu o vídeo, pegou o arquivo e travou no
// ambiente dele; a tela mostrava "O seu Claude está editando" com o símbolo
// girando por até 2 h (a reserva do arquivo). Agora a tela diz o que o banco
// sabe (quando ele abriu, quando pegou o arquivo, a última entrega recusada)
// e, sem notícia dele há 20 min, para de girar e oferece pedir de novo ou
// cancelar. Puro, sem rede (testado em video-edit-claude.test.ts).
// ---------------------------------------------------------------------------

/** Sem nenhuma chamada do Claude por este tempo, a tela para de girar e oferece pedir de novo. */
export const SEM_NOTICIA_MS = 20 * 60_000;

/** Entrega recusada pelo servidor (video-edit, external_deliver): a edição continua aberta. */
export interface RecusaDaEntrega {
  /** ISO */
  em: string;
  /** no_video: nada chegou ou não é MP4; bad_video: o vídeo chegou com defeito */
  codigo?: string;
  motivo: string;
}

/** O que a conta lê de uma edição (video_edits). */
export interface LinhaDoPedido {
  created_at: string;
  analysis: {
    /** pedido feito pela tela; sem ele, a pessoa colou o pedido no Claude */
    request?: string;
    /** reserva do Claude: `at` é a última vez que ele pegou o pedido ou o arquivo */
    claim?: { at: number; attempts: number; render_until?: number };
    conversa?: { de: "claude" | "pessoa"; texto: string; em: string }[];
    ultima_recusa?: RecusaDaEntrega;
  };
}

export interface AndamentoDoClaude {
  /** a pessoa colou o pedido no Claude (a linha nasceu no video_abrir) */
  colado: boolean;
  /** quando ele abriu o vídeo (só no pedido colado), em ms */
  abriuEm: number | null;
  /** quando ele pegou o arquivo (ou o pedido), em ms */
  pegouEm: number | null;
  /** pegou o arquivo para editar (reserva do arquivo), não só o pedido */
  pegouArquivo: boolean;
  /** a chamada mais recente dele que o banco guarda, em ms */
  ultimaChamada: number;
  /** minutos sem notícia dele; null nos primeiros 20 min depois da última chamada */
  semNoticiaMin: number | null;
  recusa: RecusaDaEntrega | null;
  /** a última mensagem dele na conversa (video_mensagem), em ms */
  ultimaFala: { texto: string; em: number } | null;
  /** a mensagem foi a última coisa que ele fez: falou e não pegou nem entregou nada depois */
  falouPorUltimo: boolean;
}

const emMs = (iso: string | null | undefined): number | null => {
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(t) ? t : null;
};

/**
 * Em que pé está o Claude que pegou esta edição. Toda chamada dele deixa
 * marca: abrir o vídeo cria a linha (pedido colado), pegar o arquivo grava
 * `claim.at`, a entrega recusada grava `ultima_recusa.em` e a mensagem dele
 * entra na conversa. Sem nenhuma por 20 min, é "sem notícia".
 */
export function andamentoDoClaude(edit: LinhaDoPedido, now: number): AndamentoDoClaude {
  const a = edit.analysis;
  const colado = !a.request;
  const criada = emMs(edit.created_at);
  const pegouEm = a.claim && Number.isFinite(a.claim.at) ? a.claim.at : null;
  const recusa =
    a.ultima_recusa && typeof a.ultima_recusa.motivo === "string" && a.ultima_recusa.motivo.trim()
      ? a.ultima_recusa
      : null;
  const falas = (a.conversa ?? [])
    .filter((m) => m.de === "claude" && typeof m.texto === "string" && m.texto.trim())
    .map((m) => ({ texto: m.texto.trim(), em: emMs(m.em) }))
    .filter((m): m is { texto: string; em: number } => m.em !== null)
    .sort((x, y) => x.em - y.em);
  const ultimaFala = falas.length ? falas[falas.length - 1] : null;
  // no pedido da tela, a linha nasce sem o Claude: criar não é chamada dele
  const outras = [colado ? criada : null, pegouEm, emMs(recusa?.em)].filter(
    (t): t is number => t !== null,
  );
  const chamadas = [...outras, ...falas.map((m) => m.em)];
  const ultimaChamada = chamadas.length ? Math.max(...chamadas) : (criada ?? now);
  const parado = now - ultimaChamada;
  return {
    colado,
    abriuEm: colado ? criada : null,
    pegouEm,
    pegouArquivo: Boolean(a.claim?.render_until),
    ultimaChamada,
    semNoticiaMin: parado >= SEM_NOTICIA_MS ? Math.floor(parado / 60_000) : null,
    recusa,
    ultimaFala,
    falouPorUltimo: ultimaFala !== null && outras.every((t) => t <= ultimaFala.em),
  };
}

/** "14:05" no fuso de quem está na tela. */
export function horaLocal(ms: number): string {
  return new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

/** "52 min", "1 h", "1 h 15 min". */
export function duracaoEmMinutos(min: number): string {
  if (min < 60) return `${min} min`;
  const horas = Math.floor(min / 60);
  const resto = min % 60;
  return resto ? `${horas} h ${resto} min` : `${horas} h`;
}

export interface FrasesDoClaude {
  /** o símbolo gira: só nos primeiros 20 min depois da última chamada */
  trabalhando: boolean;
  titulo: string;
  detalhe: string;
}

/** O que a tela diz enquanto o Claude está com a edição (estado "montando"). */
export function frasesDoClaude(
  andamento: AndamentoDoClaude,
  hora: (ms: number) => string = horaLocal,
): FrasesDoClaude {
  const { colado, abriuEm, pegouEm, pegouArquivo, semNoticiaMin, falouPorUltimo } = andamento;
  const pegou =
    pegouEm === null ? "" : `Pegou ${pegouArquivo ? "o arquivo" : "o pedido"} às ${hora(pegouEm)}.`;
  const abriu =
    colado && abriuEm !== null
      ? `Seu Claude abriu este vídeo às ${hora(abriuEm)} e ainda não entregou.`
      : colado
        ? "Seu Claude abriu este vídeo e ainda não entregou."
        : "Seu Claude pegou este pedido e ainda não entregou.";
  if (semNoticiaMin === null && falouPorUltimo) {
    // ele mandou uma mensagem e não fez mais nada: pode ter parado numa falha. A fala aparece na tela
    const proximo = colado
      ? "Leia a mensagem dele abaixo. Se ele parou, copie o pedido de novo ou cancele esta edição."
      : "Leia a mensagem dele abaixo. Se ele parou, cancele o pedido e peça de novo.";
    return {
      trabalhando: false,
      titulo: "Seu Claude mandou uma mensagem e ainda não entregou.",
      detalhe: [pegou, proximo].filter(Boolean).join(" "),
    };
  }
  if (semNoticiaMin === null) {
    const travou = colado
      ? "Se ele travou, peça de novo ou cancele."
      : "Se ele travou, cancele o pedido.";
    return { trabalhando: true, titulo: abriu, detalhe: [pegou, travou].filter(Boolean).join(" ") };
  }
  const proximo = colado
    ? "Próximo: copie o pedido de novo e cole numa conversa nova do seu Claude, ou cancele esta edição."
    : "Próximo: abra o seu Claude e veja se ele travou, ou cancele este pedido.";
  return {
    trabalhando: false,
    titulo: `Sem notícia do seu Claude há ${duracaoEmMinutos(semNoticiaMin)}.`,
    detalhe: [abriu, pegou, proximo].filter(Boolean).join(" "),
  };
}

/** Onde a pessoa libera o endereço da instância para o Claude (passo 2 do "Conectar ao Claude"). */
export const ONDE_LIBERAR = {
  to: "/config",
  search: { aba: "integracoes" },
  hash: "conector-claude",
} as const;

/** A recusa foi de arquivo que não chegou: o próximo passo é liberar o endereço, não enviar de novo. */
export function recusaPedeLiberarEndereco(recusa: RecusaDaEntrega | null | undefined): boolean {
  return recusa?.codigo === "no_video";
}

/**
 * "A última entrega foi recusada: o vídeo veio sem áudio. Peça ao seu Claude para enviar de novo."
 * No `no_video` (o arquivo não chegou), o próximo passo é liberar o endereço.
 */
export function fraseDaRecusa(recusa: RecusaDaEntrega | null | undefined): string | null {
  if (!recusa || typeof recusa.motivo !== "string") return null;
  let motivo =
    recusa.codigo === "no_video"
      ? "o arquivo não chegou ou não é um vídeo MP4"
      : recusa.motivo.trim().replace(/[.\s]+$/, "");
  if (!motivo) return null;
  // "O vídeo veio sem áudio" → "o vídeo veio sem áudio"; sigla ("MP4…") fica como está
  if (/^[A-ZÀ-Ý](?![A-ZÀ-Ý0-9])/.test(motivo)) motivo = motivo[0].toLowerCase() + motivo.slice(1);
  const proximo = recusaPedeLiberarEndereco(recusa)
    ? "Próximo: libere o endereço da instância no passo 2 do “Conectar ao Claude”, em Ajustes › Integrações, e peça de novo."
    : "Peça ao seu Claude para enviar de novo.";
  return `A última entrega foi recusada: ${motivo}. ${proximo}`;
}

// ── o pedido copiado, para o "Copiar o pedido de novo" depois de recarregar ──
// O pedido colado no Claude não passa pelo servidor até a entrega: só esta aba
// sabe o texto. Fica no navegador de quem copiou, por vídeo, e só vale para a
// edição aberta logo depois da cópia.

const CHAVE_DO_PEDIDO = (jobId: string) => `content-engine:pedido-copiado:${jobId}`;
/** A cópia vale para a edição aberta até 6 h depois dela. */
const PEDIDO_VALE_MS = 6 * 3_600_000;

export function lembrarPedido(jobId: string, texto: string, agora = Date.now()): void {
  try {
    window.localStorage.setItem(CHAVE_DO_PEDIDO(jobId), JSON.stringify({ texto, em: agora }));
  } catch {
    // sem armazenamento (aba privada): o pedido vale só enquanto a tela está aberta
  }
}

/** O pedido copiado para este vídeo, se a cópia veio antes (até 6 h) ou depois da edição aberta em `abertaEm`. */
export function pedidoLembrado(jobId: string, abertaEm: number): string {
  try {
    const salvo = JSON.parse(window.localStorage.getItem(CHAVE_DO_PEDIDO(jobId)) ?? "null") as {
      texto?: unknown;
      em?: unknown;
    } | null;
    if (
      salvo &&
      typeof salvo.texto === "string" &&
      typeof salvo.em === "number" &&
      abertaEm - salvo.em < PEDIDO_VALE_MS
    ) {
      return salvo.texto;
    }
  } catch {
    // armazenamento ilegível: segue sem o pedido
  }
  return "";
}
