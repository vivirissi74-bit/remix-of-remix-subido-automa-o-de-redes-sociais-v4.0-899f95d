// ---------------------------------------------------------------------------
// Publicar e agendar o vídeo de cenas pelo Zernio (zernio-proxy publish-director).
// Lógica pura da página do vídeo: as redes, as contas de cada uma, a versão que
// vai ao ar (a que está na tela), o motivo de não dar, o horário do agendamento
// e o estado de cada rede depois do envio. O estado mora em
// director_jobs.artifacts.<rede> e chega pelo Realtime.
// ---------------------------------------------------------------------------

import {
  fraseDoDestino,
  rotuloDoDestino,
  type DestinoInstagram,
  type EstadoDoDestino,
} from "@/lib/destino-instagram";

export type RedeDoVideo = "instagram" | "tiktok" | "linkedin";

export const REDES_DO_VIDEO: readonly RedeDoVideo[] = ["instagram", "tiktok", "linkedin"];

export const NOME_DA_REDE: Record<RedeDoVideo, string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  linkedin: "LinkedIn",
};

/** Como o vídeo sai em cada rede (o Reel só existe aqui, na publicação no Instagram). */
export const COMO_SAI: Record<RedeDoVideo, string> = {
  instagram: "Sai como Reel, marcado como feito com IA.",
  tiktok:
    "Sai público (ou na privacidade que a conta permitir), com comentários, duetos e stitch liberados onde a conta deixa, e marcado como feito com IA.",
  linkedin: "Sai como vídeo no feed da conta.",
};

/** O servidor corta a legenda neste tamanho. */
export const LIMITE_DA_LEGENDA = 2200;

/** Antecedência mínima do agendamento (a mesma do servidor: directorScheduleFrom). */
export const AGENDAR_MIN_MS = 10 * 60_000;
/** Até quando dá para agendar (a mesma do servidor). */
export const AGENDAR_MAX_MS = 180 * 24 * 60 * 60_000;

/** O que a tela lê de uma conta do Zernio (useZernioAccounts). */
export interface ContaDaRede {
  accountId: string;
  platform: string;
  name: string;
  username: string | null;
  status?: "ok" | "reconnect" | "over_limit";
}

/** Os formatos marcados por conta em Contas (`app_settings.zernio_account_formats`). */
export type FormatosPorConta = Record<string, { formats?: unknown } | undefined>;

/** A conta tem o Reel marcado em Contas? (só o Instagram tem Reel) */
export function publicaReel(
  conta: Pick<ContaDaRede, "accountId">,
  formatos?: FormatosPorConta | null,
): boolean {
  const marcados = formatos?.[conta.accountId]?.formats;
  return Array.isArray(marcados) && marcados.includes("instagram_reel");
}

/**
 * As contas que publicam nesta rede agora (conectadas e sem reconexão pendente).
 * F10 (docs/plano-multicontas.md 2.12): todas as contas da rede, uma escolhida por vez;
 * no Instagram, as marcadas para Reel em Contas vêm primeiro (o filtro do Reel virou ordem).
 */
export function contasDaRede<C extends ContaDaRede>(
  contas: readonly C[],
  rede: RedeDoVideo,
  formatos?: FormatosPorConta | null,
): C[] {
  const daRede = contas.filter((c) => c.platform === rede && (c.status ?? "ok") === "ok");
  if (rede !== "instagram" || !formatos) return daRede;
  return [...daRede].sort(
    (a, b) => Number(publicaReel(b, formatos)) - Number(publicaReel(a, formatos)),
  );
}

/** A conta em que o vídeo saiu (ou vai sair) nesta rede: `artifacts.<rede>.account_id`. */
export function contaDoEnvio(artifacts: unknown, rede: RedeDoVideo): string | null {
  const a =
    artifacts && typeof artifacts === "object" ? (artifacts as Record<string, unknown>) : {};
  const s = a[rede] && typeof a[rede] === "object" ? (a[rede] as Record<string, unknown>) : null;
  return s && typeof s.account_id === "string" && s.account_id ? s.account_id : null;
}

/** "@marca" · o nome · "a conta escolhida". */
export function nomeDaConta(conta: ContaDaRede | null | undefined): string {
  if (!conta) return "a conta escolhida";
  if (conta.username) return `@${conta.username.replace(/^@/, "")}`;
  return conta.name || "a conta escolhida";
}

/** A versão do vídeo inteiro que está na tela (versaoNaTela, linha-da-tela.ts). */
export type VersaoDaTela = "editado" | "original" | "edicao_antiga";
export type EstadoDaEdicao = "sem_edicao" | "fora_de_dia" | "em_dia" | "desatualizada";

/**
 * A versão que vai ao ar: a que está na tela. A edição antiga (de antes de o vídeo
 * mudar) não vai: o servidor recusa, e a tela diz como voltar ao vídeo de agora.
 */
export function versaoParaPublicar(
  edicao: EstadoDaEdicao,
  versao: VersaoDaTela,
): { version: "edited" | "original"; frase: string } | { bloqueio: string } {
  if (versao === "edicao_antiga") {
    return {
      bloqueio:
        "A edição antiga é de antes de o vídeo mudar e não vai ao ar. Clique em “Ver o vídeo de agora” para publicar o vídeo de agora.",
    };
  }
  if (edicao === "em_dia" && versao === "editado") {
    return { version: "edited", frase: "Vai a versão em uso: a edição do seu Claude." };
  }
  return {
    version: "original",
    frase:
      edicao === "em_dia"
        ? "Vai o original (a versão em uso)."
        : "Vai a versão em uso do vídeo inteiro.",
  };
}

/** Por que não dá para publicar agora; null = dá. */
export function motivoParaNaoPublicar(input: {
  isAdmin: boolean;
  /** director_jobs.status */
  status: string;
  /** o arquivo do vídeo inteiro está em dia (arquivoDoVideo: "em_dia") */
  arquivoEmDia: boolean;
}): string | null {
  if (!input.isAdmin) {
    return "Só quem administra a conta publica e agenda. Peça a um administrador.";
  }
  if (!input.arquivoEmDia || input.status !== "done") {
    return "Publica quando o vídeo inteiro estiver pronto: espere as cenas terminarem e se juntarem.";
  }
  return null;
}

/** A legenda que já vem escrita: as falas das cenas, na ordem do vídeo. */
export function legendaInicial(falas: readonly (string | null | undefined)[]): string {
  return falas
    .map((f) => (f ?? "").trim())
    .filter(Boolean)
    .join(" ")
    .slice(0, LIMITE_DA_LEGENDA);
}

// ---------------------------------------------------------------------------
// Legenda sugerida (Instagram, 20/11/2026; docs/legenda-sugerida-publicar.md): a mesma
// regra do servidor (_shared/legenda-do-video.ts) para as linhas sob o campo, que
// recalculam enquanto a pessoa edita.
// ---------------------------------------------------------------------------

/** Só a primeira linha aparece no feed antes do "mais" (cerca de 125 caracteres). */
export const GANCHO_MAX = 125;

export interface LinhaDoGancho {
  texto: string;
  /** em caracteres visíveis (emoji conta 1) */
  tamanho: number;
  limite: number;
  cabe: boolean;
}

/** A primeira linha não vazia da legenda. */
export function linhaDoGancho(legenda: string): LinhaDoGancho {
  const linha =
    legenda
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean) ?? "";
  const tamanho = Array.from(linha).length;
  return { texto: linha, tamanho, limite: GANCHO_MAX, cabe: tamanho <= GANCHO_MAX };
}

/** Quantas hashtags o texto tem (# com pelo menos uma letra, fora de palavra: "#1" e "C#" não contam). */
export function contagemDasHashtags(texto: string): number {
  return [...texto.matchAll(/(?:^|[^\p{L}\p{N}_&])(#[\p{L}\p{N}_]+)/gu)].filter((m) =>
    /\p{L}/u.test(m[1]),
  ).length;
}

/** "Primeira linha: 98 de 125 · aparece inteira no feed" (passou de 125: aviso, não erro). */
export function fraseDoGancho(g: LinhaDoGancho): string {
  return `Primeira linha: ${g.tamanho} de ${g.limite} · ${
    g.cabe ? "aparece inteira no feed" : "o feed corta no “mais”"
  }`;
}

/** Números de um texto como o servidor conta (numerosNovosNaLegenda): "1.500", "3,5", "30". */
const numerosDoTexto = (texto: string) =>
  (texto.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/[.,]$/, ""));

/**
 * As pendências ("Confira: …") que ainda estão no texto, comparando o número inteiro: "3"
 * não aparece em "30" nem em "3,5".
 */
export function pendenciasNoTexto(pendencias: readonly string[], texto: string): string[] {
  const noTexto = new Set(numerosDoTexto(texto));
  return pendencias.filter((n) => noTexto.has(n));
}

/**
 * A marca do conteúdo do vídeo: cada cena no vídeo, na ordem, como `id|fala|pedido`, uma por
 * linha. Mudou a ordem, uma fala ou um pedido, a legenda guardada pode ter ficado velha.
 */
export function assinaturaDoVideo(
  cenas: readonly { id: string; fala?: string | null; pedido?: string | null }[],
): string {
  return cenas.map((c) => `${c.id}|${c.fala ?? ""}|${c.pedido ?? ""}`).join("\n");
}

/** O que a tela guarda da legenda do Instagram (o mínimo que oQueFazerAoAbrir lê). */
export interface LegendaGuardadaMinima {
  /** o texto do campo agora */
  texto: string;
  /** o texto que a tela pôs no campo: a sugestão ou, sem ela, as falas */
  inicial: string;
  /** assinaturaDoVideo quando a legenda foi pedida */
  assinatura: string;
  /** a última falha foi por falta de IA conectada */
  connect?: string | null;
}

/**
 * Ao abrir o modal no Instagram: pedir a legenda, avisar que o vídeo mudou ou nada. Campo
 * editado = o texto não é mais o que a tela pôs nele; o texto da pessoa nunca é trocado.
 * - nada guardado: pedir;
 * - a última falha foi por falta de IA conectada (a pessoa pode ter conectado): pedir se o
 *   campo não foi editado; editado, nada (a tela mostra o botão de conectar);
 * - o vídeo mudou e o campo não foi editado: pedir de novo;
 * - o vídeo mudou e a pessoa editou o campo: avisar;
 * - o resto: nada.
 */
export function oQueFazerAoAbrir(
  guardada: LegendaGuardadaMinima | null | undefined,
  assinatura: string,
): "pedir" | "avisar" | "nada" {
  if (!guardada) return "pedir";
  const naoEditado = guardada.texto === guardada.inicial;
  if (guardada.connect) return naoEditado ? "pedir" : "nada";
  if (guardada.assinatura === assinatura) return "nada";
  return naoEditado ? "pedir" : "avisar";
}

/** "2026-11-17T15:30" (o valor do campo datetime-local) no fuso do navegador. */
export function paraCampoDeHora(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** O horário sugerido ao abrir o Agendar: amanhã às 9h. */
export function horaSugerida(agora: number): string {
  const d = new Date(agora);
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return paraCampoDeHora(d.getTime());
}

/** O horário escolhido no campo, conferido: ISO para o servidor ou o que corrigir. */
export function horaDoAgendamento(
  campo: string,
  agora: number,
): { iso: string; ms: number } | { erro: string } {
  if (!campo) return { erro: "Escolha o dia e a hora." };
  const ms = new Date(campo).getTime();
  if (!Number.isFinite(ms)) return { erro: "Escolha o dia e a hora." };
  if (ms < agora + AGENDAR_MIN_MS) {
    return { erro: "Escolha um horário a pelo menos 10 minutos de agora." };
  }
  if (ms > agora + AGENDAR_MAX_MS) return { erro: "Escolha um horário nos próximos 180 dias." };
  return { iso: new Date(ms).toISOString(), ms };
}

/** "18/11 às 09:00". */
export function dataEHora(iso: string | number | null | undefined): string {
  if (iso == null) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} às ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Mesmo prazo do servidor (IG_PENDING_STALE_MS): reserva sem post depois disso parou no meio. */
const ENVIO_PARADO_MS = 15 * 60_000;

/**
 * Folga depois da hora marcada (a mesma do servidor: DIRECTOR_SCHEDULE_GRACE_MS). Passou
 * disso sem o Zernio confirmar, o "Agendado" deixa de travar a rede.
 */
export const FOLGA_DO_AGENDADO_MS = 15 * 60_000;

/** O estado de uma rede para o vídeo (director_jobs.artifacts.<rede>). */
export type EstadoDaRede =
  | { tipo: "livre" }
  | { tipo: "enviando" }
  | { tipo: "agendado"; quando: string | null }
  /** o agendamento foi cancelado ou apagado no Zernio: a rede está livre */
  | { tipo: "cancelado" }
  /** passou da hora (com folga) e o Zernio não confirmou: a rede está livre */
  | { tipo: "passou"; quando: string | null }
  | { tipo: "publicado"; url: string | null }
  /** Reel e Story no mesmo envio: um saiu e o outro não (a rede não aceita outro envio) */
  | { tipo: "em_parte"; url: string | null }
  | { tipo: "falhou"; erro: string | null }
  | { tipo: "parou" };

export function estadoDaRede(
  artifacts: unknown,
  rede: RedeDoVideo,
  jobUpdatedAt: string,
  agora: number,
): EstadoDaRede {
  const a =
    artifacts && typeof artifacts === "object" ? (artifacts as Record<string, unknown>) : {};
  const s = a[rede] && typeof a[rede] === "object" ? (a[rede] as Record<string, unknown>) : null;
  if (!s) return { tipo: "livre" };
  const texto = (v: unknown) => (typeof v === "string" && v ? v : null);
  switch (s.status) {
    case "published":
      return { tipo: "publicado", url: texto(s.url) };
    case "partial":
      return { tipo: "em_parte", url: texto(s.url) };
    case "scheduled": {
      const quando = texto(s.scheduled_for);
      const ms = quando ? Date.parse(quando) : NaN;
      return Number.isFinite(ms) && agora > ms + FOLGA_DO_AGENDADO_MS
        ? { tipo: "passou", quando }
        : { tipo: "agendado", quando };
    }
    case "expired":
      return { tipo: "passou", quando: texto(s.scheduled_for) };
    case "cancelled":
      return { tipo: "cancelado" };
    case "publishing":
      return { tipo: "enviando" };
    case "failed":
      return { tipo: "falhou", erro: texto(s.error) };
    case "pending": {
      if (s.zernio_post_id) return { tipo: "enviando" };
      const desde =
        typeof s.started_at === "number" ? s.started_at : Date.parse(jobUpdatedAt || "");
      return Number.isFinite(desde) && agora - desde > ENVIO_PARADO_MS
        ? { tipo: "parou" }
        : { tipo: "enviando" };
    }
    default:
      return { tipo: "livre" };
  }
}

/** A rede aceita um envio novo (nada saindo, agendado ou publicado)? */
export function redeLivre(estado: EstadoDaRede): boolean {
  return (
    estado.tipo === "livre" ||
    estado.tipo === "falhou" ||
    estado.tipo === "parou" ||
    estado.tipo === "cancelado" ||
    estado.tipo === "passou"
  );
}

/** A tela confere esta rede no Zernio ao abrir (e mostra "Atualizar")? */
export function precisaConferir(estado: EstadoDaRede): boolean {
  return estado.tipo === "agendado" || estado.tipo === "enviando" || estado.tipo === "passou";
}

/** A frase de uma rede que voltou a ficar livre depois de um agendamento. */
export function fraseDoAgendamentoLiberado(estado: EstadoDaRede, rede: RedeDoVideo): string | null {
  if (estado.tipo === "cancelado") {
    return `O agendamento do ${NOME_DA_REDE[rede]} foi cancelado no Zernio.`;
  }
  if (estado.tipo === "passou") {
    return "Passou da hora e o Zernio não confirmou: confira e envie de novo.";
  }
  return null;
}

/** O título da confirmação: verbo e objeto. */
export function tituloDaConfirmacao(modo: "agora" | "agendar", rede: RedeDoVideo): string {
  return modo === "agora"
    ? `Publicar este vídeo no ${NOME_DA_REDE[rede]}?`
    : `Agendar este vídeo no ${NOME_DA_REDE[rede]}?`;
}

/**
 * Onde o vídeo sai ou saiu no Instagram (Reel, Story ou os dois) e o estado de cada
 * destino, de artifacts.instagram. Sem o campo, Reel.
 */
export function destinoDoVideo(artifacts: unknown): {
  destino: DestinoInstagram;
  destinos: EstadoDoDestino[];
} {
  const a =
    artifacts && typeof artifacts === "object" ? (artifacts as Record<string, unknown>) : {};
  const ig =
    a.instagram && typeof a.instagram === "object" ? (a.instagram as Record<string, unknown>) : {};
  const destino =
    ig.destino === "story" || ig.destino === "ambos"
      ? (ig.destino as DestinoInstagram)
      : "principal";
  const destinos = Array.isArray(ig.destinos) ? (ig.destinos as EstadoDoDestino[]) : [];
  return { destino, destinos };
}

/** Como o vídeo sai no Instagram, na confirmação: o Reel de sempre, o Story ou os dois. */
export function comoSaiNoInstagram(destino: DestinoInstagram): string {
  return destino === "principal" ? COMO_SAI.instagram : fraseDoDestino(destino, "video", 1);
}

/** O efeito de conclusão depois do envio: o que aconteceu e o próximo passo. */
export function conclusaoDoEnvio(
  modo: "agora" | "agendar",
  rede: RedeDoVideo,
  quando: string | null,
  destino: DestinoInstagram = "principal",
): { titulo: string; detalhe: string } {
  const nome =
    rede === "instagram" && destino !== "principal"
      ? `${NOME_DA_REDE[rede]} (${rotuloDoDestino(destino, "video")})`
      : NOME_DA_REDE[rede];
  if (modo === "agendar") {
    return {
      titulo: `Agendado no ${nome}${quando ? ` para ${dataEHora(quando)}` : ""}`,
      detalhe: `O Zernio publica sozinho na hora marcada, mesmo com o app fechado. Próximo: publique ou agende em outra rede, ou acompanhe em Desempenho depois que sair.`,
    };
  }
  return {
    titulo: `Enviado ao ${nome}`,
    detalhe: `O ${NOME_DA_REDE[rede]} leva alguns minutos para confirmar; o link aparece aqui quando sair. Próximo: publique em outra rede ou acompanhe em Desempenho.`,
  };
}
